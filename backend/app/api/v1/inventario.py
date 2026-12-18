"""El escáner: buscar por código QR o de barras, sumar unidades y crear productos.

El código viaja como parámetro de consulta (`?codigo=`), no en la ruta: un QR puede
traer `/`, `?` o `#`, y en la ruta se partiría. La interfaz nunca navega a lo que lee:
un QR con una URL es solo un código más.

Leer es para quien vende (sin costos si no le corresponde verlos). Escribir en el
inventario es del administrador, como el conteo físico de `productos.ajustar_stock`.
"""

from __future__ import annotations

from decimal import Decimal
from uuid import UUID

from fastapi import APIRouter, Query
from pydantic import BaseModel, Field
from sqlalchemy import text

from app.api.deps import AdminOVendedor, PuedeEscribir, SesionDb, SoloAdmin
from app.api.errors import ErrorNegocio
from app.config import obtener_settings
from app.services import codigos as codigos_svc
from app.services import inventario as svc

router = APIRouter(prefix="/inventario", tags=["inventario"])


def _codigo(texto: str, simbologia: str | None) -> codigos_svc.Codigo:
    try:
        return codigos_svc.canonizar(texto, simbologia)
    except ValueError as exc:
        raise ErrorNegocio("CODIGO_INVALIDO", str(exc), campo="codigo") from exc


@router.get("/por-codigo")
def por_codigo(
    db: SesionDb,
    actual: AdminOVendedor,
    codigo: str = Query(min_length=1, max_length=512),
    simbologia: str | None = Query(default=None, max_length=24),
):
    """El producto de ese código, o cómo seguir si no existe."""
    leido = _codigo(codigo, simbologia)
    producto = svc.buscar(db, leido, con_costo=actual.ve_costos)
    return {
        "codigo": leido.leido,
        "canonico": leido.canonico,
        "es_gtin": leido.es_gtin,
        "encontrado": producto is not None,
        "producto": producto,
        # Lo que la pantalla ofrece si no existe: crearlo, o asignarlo a uno existente.
        "puede_crear": producto is None
        and actual.es_admin
        and not obtener_settings().solo_lectura,
    }


class LineaEntrada(BaseModel):
    producto_id: int
    cantidad: int = Field(ge=1, le=svc.MAX_UNIDADES_POR_LINEA)


class EntradaInventario(BaseModel):
    #: La genera el navegador y la conserva en cada reintento del mismo envío.
    clave: UUID
    lineas: list[LineaEntrada] = Field(min_length=1, max_length=svc.MAX_PRODUCTOS_POR_LOTE)
    nota: str | None = Field(default=None, max_length=300)


@router.post("/entradas", status_code=201)
def registrar_entradas(
    datos: EntradaInventario, db: SesionDb, actual: SoloAdmin, _: PuedeEscribir
):
    """Suma lo escaneado al inventario en un solo envío. Reenviarlo no suma dos veces."""
    resultado = svc.registrar_entradas(
        db,
        usuario_id=actual.id,
        clave=datos.clave,
        lineas=[svc.LineaEntrada(x.producto_id, x.cantidad) for x in datos.lineas],
        nota=datos.nota,
    )
    db.commit()
    return resultado


class AltaConCodigoEntrada(BaseModel):
    clave: UUID
    codigo: str = Field(min_length=1, max_length=512)
    simbologia: str | None = Field(default=None, max_length=24)
    nombre: str = Field(min_length=2, max_length=160)
    costo_usd: Decimal | None = Field(default=None, ge=0, max_digits=12, decimal_places=2)
    linea: str | None = Field(default=None, max_length=80)
    atributos: dict[str, str] | None = None
    unidades: int = Field(default=0, ge=0, le=svc.MAX_UNIDADES_POR_LINEA)
    stock_minimo: int | None = Field(default=None, ge=0, le=100_000)


@router.post("/productos", status_code=201)
def crear_producto(
    datos: AltaConCodigoEntrada, db: SesionDb, actual: SoloAdmin, _: PuedeEscribir
):
    """Producto nuevo desde un código que no estaba: ficha, código y unidades juntos."""
    resultado = svc.crear_con_codigo(
        db,
        usuario_id=actual.id,
        clave=datos.clave,
        datos=svc.AltaConCodigo(
            nombre=datos.nombre,
            codigo=_codigo(datos.codigo, datos.simbologia),
            simbologia=datos.simbologia,
            costo_usd=datos.costo_usd,
            linea=datos.linea,
            atributos=datos.atributos,
            unidades=datos.unidades,
            stock_minimo=datos.stock_minimo,
        ),
    )
    db.commit()
    return resultado


class AsociarCodigoEntrada(BaseModel):
    producto_id: int
    codigo: str = Field(min_length=1, max_length=512)
    simbologia: str | None = Field(default=None, max_length=24)


@router.post("/codigos", status_code=201)
def asociar_codigo(
    datos: AsociarCodigoEntrada, db: SesionDb, actual: SoloAdmin, _: PuedeEscribir
):
    """Le asigna a un producto que ya existe un código nuevo (otro EAN, su QR...)."""
    resultado = svc.asociar_codigo(
        db,
        producto_id=datos.producto_id,
        codigo=_codigo(datos.codigo, datos.simbologia),
        simbologia=datos.simbologia,
        usuario_id=actual.id,
    )
    db.commit()
    return resultado


@router.delete("/codigos/{codigo_id}", status_code=204)
def quitar_codigo(codigo_id: int, db: SesionDb, actual: SoloAdmin, _: PuedeEscribir):
    del actual
    svc.quitar_codigo(db, codigo_id)
    db.commit()


@router.get("/productos/{producto_id}/codigos")
def codigos_de_producto(producto_id: int, db: SesionDb, actual: AdminOVendedor):
    del actual
    return svc.codigos_de(db, producto_id)


@router.get("/etiquetas")
def etiquetas(
    db: SesionDb,
    actual: AdminOVendedor,
    q: str | None = None,
    solo_con_codigo: bool = False,
    limite: int = Query(default=60, le=300),
):
    """Productos con su código principal, para imprimir etiquetas o la hoja de prueba.

    Un producto sin código sale igual: la pantalla de etiquetas le asigna un QR
    interno (`HS-<id>`) con `POST /inventario/codigos` antes de imprimirlo, así
    cualquier cosa del depósito se puede escanear.
    """
    del actual
    condiciones = ["p.estado NOT IN ('fusionado', 'descatalogado')"]
    params: dict[str, object] = {"limite": limite}
    if q:
        condiciones.append("p.nombre ILIKE :q")
        params["q"] = f"%{q.strip()}%"
    if solo_con_codigo:
        condiciones.append("c.codigo_leido IS NOT NULL")
    filas = db.execute(
        text(
            "SELECT p.id AS producto_id, p.nombre, p.linea, p.stock, v.precio_divisa_usd, "
            "c.codigo_leido AS codigo, c.simbologia "
            "FROM productos p JOIN v_precio_vigente v ON v.producto_id = p.id "
            "LEFT JOIN LATERAL (SELECT codigo_leido, simbologia FROM productos_codigos "
            "  WHERE producto_id = p.id ORDER BY id LIMIT 1) c ON TRUE "
            f"WHERE {' AND '.join(condiciones)} ORDER BY p.linea NULLS LAST, p.nombre "
            "LIMIT :limite"
        ),
        params,
    ).all()
    return [dict(f._mapping) for f in filas]


@router.get("/lotes")
def lotes_recientes(db: SesionDb, actual: SoloAdmin, limite: int = Query(default=15, le=100)):
    """Lo último que entró por el escáner, para revisar o deshacer a mano."""
    del actual
    filas = db.execute(
        text(
            "SELECT l.id, l.tipo, l.created_at, l.nota, u.nombre AS usuario, "
            "COALESCE((l.resultado->>'unidades')::int, (l.resultado->>'stock')::int, 0) "
            "  AS unidades, "
            "COALESCE(jsonb_array_length(l.resultado->'productos'), 1) AS productos, "
            "l.resultado->>'nombre' AS producto_creado "
            "FROM lotes_escaneo l JOIN usuarios u ON u.id = l.usuario_id "
            "WHERE l.resultado IS NOT NULL ORDER BY l.id DESC LIMIT :l"
        ),
        {"l": limite},
    ).all()
    return [dict(f._mapping) for f in filas]
