"""Lo que hace el escáner: buscar por código, sumar unidades y dar de alta productos.

Ninguna función de este módulo hace commit: las llama un endpoint que confirma una
sola vez al final, así que una entrada con diez productos se guarda entera o no se
guarda. Es la razón para no reusar `alta_rapida`, que confirma por su cuenta y, si la
variante ya existía, devolvía sin registrar las unidades.

**Idempotencia.** Cada confirmación trae una `clave` (UUID) que genera el navegador
y conserva mientras reintenta. La primera vez se procesa; si llega otra vez con el
mismo contenido se devuelve el resultado guardado, sin sumar de nuevo; con otro
contenido, es un error (409). La fila del lote se inserta con `ON CONFLICT DO
NOTHING`: dos reenvíos simultáneos se ordenan en el índice único y el segundo ve el
resultado del primero.

**Bloqueos.** Los productos se bloquean `FOR UPDATE` en orden de id antes de escribir,
y el `saldo_despues` de cada movimiento se calcula con el stock bloqueado. El trigger
`fn_recalcular_stock` sigue siendo la fuente del stock.
"""

from __future__ import annotations

import hashlib
import json
from collections import defaultdict
from dataclasses import dataclass
from decimal import Decimal
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.errors import Conflicto, ErrorNegocio, NoEncontrado
from app.services import atributos as atributos_svc
from app.services.codigos import Codigo

#: Tope por lote: una caja de mercancía cabe de sobra, un error de bucle no.
MAX_PRODUCTOS_POR_LOTE = 200
MAX_UNIDADES_POR_LINEA = 10_000


def _huella(contenido: dict) -> str:
    serial = json.dumps(contenido, sort_keys=True, ensure_ascii=False, default=str)
    return hashlib.sha256(serial.encode()).hexdigest()


def _abrir_lote(
    sesion: Session, *, clave: UUID, tipo: str, usuario_id: int, huella: str, nota: str | None
) -> tuple[int | None, dict | None]:
    """(id del lote nuevo, None) o (None, resultado de la vez anterior)."""
    nuevo = sesion.execute(
        text(
            "INSERT INTO lotes_escaneo (clave, tipo, usuario_id, huella, nota) "
            "VALUES (:c, :t, :u, :h, :n) ON CONFLICT (clave) DO NOTHING RETURNING id"
        ),
        {"c": clave, "t": tipo, "u": usuario_id, "h": huella, "n": nota},
    ).scalar()
    if nuevo is not None:
        return nuevo, None

    previo = sesion.execute(
        text("SELECT tipo, usuario_id, huella, resultado FROM lotes_escaneo WHERE clave = :c"),
        {"c": clave},
    ).one()
    if previo.tipo != tipo or previo.usuario_id != usuario_id or previo.huella != huella:
        raise Conflicto(
            "LOTE_DISTINTO",
            "Este envío ya se usó con otro contenido.",
            sugerencia="Recarga la pantalla y vuelve a confirmar.",
        )
    if previo.resultado is None:  # pragma: no cover - el resultado se guarda en la misma tx
        raise Conflicto("LOTE_EN_CURSO", "Este envío todavía se está procesando.")
    return None, {**previo.resultado, "repetido": True}


def _cerrar_lote(sesion: Session, lote_id: int, resultado: dict) -> dict:
    sesion.execute(
        text("UPDATE lotes_escaneo SET resultado = CAST(:r AS jsonb) WHERE id = :i"),
        {"r": json.dumps(resultado, ensure_ascii=False, default=str), "i": lote_id},
    )
    return {**resultado, "repetido": False}


def _movimiento(
    sesion: Session,
    *,
    producto_id: int,
    tipo: str,
    cantidad: int,
    saldo_despues: int,
    lote_id: int,
    usuario_id: int,
    notas: str,
) -> None:
    sesion.execute(
        text(
            "INSERT INTO movimientos_stock (producto_id, tipo, cantidad, saldo_despues, "
            "referencia_tabla, referencia_id, usuario_id, notas) "
            "VALUES (:p, :t, :c, :s, 'lotes_escaneo', :l, :u, :n)"
        ),
        {
            "p": producto_id,
            "t": tipo,
            "c": cantidad,
            "s": saldo_despues,
            "l": lote_id,
            "u": usuario_id,
            "n": notas,
        },
    )


# ---------------------------------------------------------------------- búsqueda
def buscar(sesion: Session, codigo: Codigo, *, con_costo: bool) -> dict | None:
    fila = sesion.execute(
        text(
            "SELECT p.producto_id, p.nombre, p.linea, p.estado::text AS estado, p.stock, "
            "p.stock_minimo, p.costo_usd, p.precio_divisa_usd, p.precio_bcv_usd, "
            "p.sin_base_de_precio, c.id AS codigo_id, c.codigo_leido, c.simbologia "
            "FROM productos_codigos c JOIN v_precio_vigente p ON p.producto_id = c.producto_id "
            "WHERE c.codigo_canonico = :c"
        ),
        {"c": codigo.canonico},
    ).one_or_none()
    if fila is None:
        return None
    datos = dict(fila._mapping)
    if not con_costo:
        datos.pop("costo_usd", None)
    return datos


def codigos_de(sesion: Session, producto_id: int) -> list[dict]:
    filas = sesion.execute(
        text(
            "SELECT id, codigo_leido, codigo_canonico, simbologia, created_at "
            "FROM productos_codigos WHERE producto_id = :p ORDER BY id"
        ),
        {"p": producto_id},
    ).all()
    return [dict(f._mapping) for f in filas]


# ---------------------------------------------------------------------- entradas
@dataclass(frozen=True)
class LineaEntrada:
    producto_id: int
    cantidad: int


def registrar_entradas(
    sesion: Session,
    *,
    usuario_id: int,
    clave: UUID,
    lineas: list[LineaEntrada],
    nota: str | None,
) -> dict:
    """Suma unidades a varios productos en un solo movimiento de inventario."""
    agrupadas: dict[int, int] = defaultdict(int)
    for linea in lineas:
        if linea.cantidad <= 0:
            raise ErrorNegocio("CANTIDAD_INVALIDA", "Cada cantidad tiene que ser mayor que cero.")
        agrupadas[linea.producto_id] += linea.cantidad
    if not agrupadas:
        raise ErrorNegocio("LOTE_VACIO", "No hay nada que sumar: escanea al menos un producto.")
    if len(agrupadas) > MAX_PRODUCTOS_POR_LOTE:
        raise ErrorNegocio(
            "LOTE_DEMASIADO_GRANDE",
            f"Un envío admite hasta {MAX_PRODUCTOS_POR_LOTE} productos distintos.",
            sugerencia="Confirma lo escaneado hasta ahora y sigue en otro envío.",
        )
    if any(c > MAX_UNIDADES_POR_LINEA for c in agrupadas.values()):
        raise ErrorNegocio(
            "CANTIDAD_INVALIDA",
            f"Una línea no puede sumar más de {MAX_UNIDADES_POR_LINEA} unidades.",
        )

    nota = (nota or "").strip() or None
    orden = sorted(agrupadas.items())
    lote_id, previo = _abrir_lote(
        sesion,
        clave=clave,
        tipo="entrada",
        usuario_id=usuario_id,
        huella=_huella({"tipo": "entrada", "lineas": orden, "nota": nota}),
        nota=nota,
    )
    if previo is not None:
        return previo

    productos = sesion.execute(
        text(
            "SELECT id, nombre, stock FROM productos "
            "WHERE id = ANY(:ids) AND estado <> 'fusionado' ORDER BY id FOR UPDATE"
        ),
        {"ids": [p for p, _ in orden]},
    ).all()
    por_id = {p.id: p for p in productos}
    faltan = [p for p, _ in orden if p not in por_id]
    if faltan:
        raise NoEncontrado(f"el producto {faltan[0]}")

    detalle = []
    for producto_id, cantidad in orden:
        p = por_id[producto_id]
        nuevo = p.stock + cantidad
        _movimiento(
            sesion,
            producto_id=producto_id,
            tipo="ajuste",
            cantidad=cantidad,
            saldo_despues=nuevo,
            lote_id=lote_id,
            usuario_id=usuario_id,
            notas=nota or "Entrada por escáner",
        )
        detalle.append(
            {"producto_id": producto_id, "nombre": p.nombre, "cantidad": cantidad,
             "stock_nuevo": nuevo}
        )
    return _cerrar_lote(
        sesion,
        lote_id,
        {
            "lote_id": lote_id,
            "unidades": sum(c for _, c in orden),
            "productos": detalle,
        },
    )


# -------------------------------------------------------------------------- altas
def _exigir_codigo_libre(sesion: Session, codigo: Codigo, *, salvo_producto: int | None = None):
    otro = sesion.execute(
        text(
            "SELECT c.producto_id, p.nombre FROM productos_codigos c "
            "JOIN productos p ON p.id = c.producto_id WHERE c.codigo_canonico = :c"
        ),
        {"c": codigo.canonico},
    ).one_or_none()
    if otro is not None and otro.producto_id != salvo_producto:
        raise Conflicto(
            "CODIGO_EXISTE",
            f"Ese código ya es de «{otro.nombre}».",
            detalles={"producto_id": otro.producto_id, "nombre": otro.nombre},
            sugerencia="Escanéalo de nuevo para sumarle unidades a ese producto.",
        )
    return otro


def _insertar_codigo(
    sesion: Session, *, producto_id: int, codigo: Codigo, simbologia: str | None, usuario_id: int
) -> int:
    try:
        with sesion.begin_nested():
            return sesion.execute(
                text(
                    "INSERT INTO productos_codigos (producto_id, codigo_leido, codigo_canonico, "
                    "simbologia, creado_por_usuario_id) VALUES (:p, :l, :c, :s, :u) RETURNING id"
                ),
                {
                    "p": producto_id,
                    "l": codigo.leido,
                    "c": codigo.canonico,
                    "s": (simbologia or None),
                    "u": usuario_id,
                },
            ).scalar_one()
    except IntegrityError as exc:
        # Otra persona guardó el mismo código entre la comprobación y el insert.
        raise Conflicto(
            "CODIGO_EXISTE",
            "Ese código se acaba de asignar a otro producto.",
            sugerencia="Escanéalo de nuevo para ver a cuál.",
        ) from exc


@dataclass(frozen=True)
class AltaConCodigo:
    nombre: str
    codigo: Codigo
    simbologia: str | None
    costo_usd: Decimal | None
    linea: str | None
    atributos: dict[str, str] | None
    unidades: int
    stock_minimo: int | None


def crear_con_codigo(
    sesion: Session, *, usuario_id: int, clave: UUID, datos: AltaConCodigo
) -> dict:
    """Producto nuevo, su código y sus unidades iniciales: todo o nada."""
    lote_id, previo = _abrir_lote(
        sesion,
        clave=clave,
        tipo="alta",
        usuario_id=usuario_id,
        huella=_huella(
            {
                "tipo": "alta",
                "nombre": datos.nombre.strip(),
                "codigo": datos.codigo.canonico,
                "costo": datos.costo_usd,
                "linea": datos.linea,
                "atributos": datos.atributos,
                "unidades": datos.unidades,
                "stock_minimo": datos.stock_minimo,
            }
        ),
        nota=None,
    )
    if previo is not None:
        return previo

    _exigir_codigo_libre(sesion, datos.codigo)
    atributos = atributos_svc.normalizar(sesion, datos.atributos)
    nombre = atributos_svc.componer_nombre(datos.nombre, atributos)
    existente = atributos_svc.buscar_variante(sesion, datos.nombre, atributos)
    if existente is not None:
        raise Conflicto(
            "VARIANTE_EXISTE",
            f"Ya tienes «{existente.nombre}» registrado.",
            detalles={"producto_id": existente.id, "nombre": existente.nombre},
            sugerencia="Asígnale este código a ese producto en vez de crear otro.",
        )
    atributos_svc.exigir_nombre_libre(sesion, nombre)

    estado = "activo" if datos.costo_usd is not None else "borrador_por_revisar"
    producto_id = sesion.execute(
        text(
            "INSERT INTO productos (nombre, nombre_base, atributos, linea, costo_usd, "
            "stock_minimo, estado, origen_alta, creado_por_usuario_id, notas, costo, "
            "precio_divisa, precio_bcv, stock, precio_unitario, precio_original, "
            "precio_team, precio_revendedor) "
            "VALUES (:n, :base, CAST(:attrs AS jsonb), :linea, :c, :minimo, :e, 'escaner', "
            ":u, :notas, 0,0,0,0,0,0,0,0) RETURNING id"
        ),
        {
            "n": nombre,
            "base": atributos_svc.componer_nombre(datos.nombre, {}),
            "attrs": json.dumps(atributos, ensure_ascii=False),
            "linea": (datos.linea or "").strip() or None,
            "c": datos.costo_usd,
            "minimo": datos.stock_minimo or 0,
            "e": estado,
            "u": usuario_id,
            "notas": None
            if datos.costo_usd is not None
            else "Creado con el escáner, sin costo. Cárgalo para que salga de revisión.",
        },
    ).scalar_one()
    _insertar_codigo(
        sesion,
        producto_id=producto_id,
        codigo=datos.codigo,
        simbologia=datos.simbologia,
        usuario_id=usuario_id,
    )
    if datos.unidades:
        _movimiento(
            sesion,
            producto_id=producto_id,
            tipo="carga_inicial",
            cantidad=datos.unidades,
            saldo_despues=datos.unidades,
            lote_id=lote_id,
            usuario_id=usuario_id,
            notas="Unidades al crear el producto con el escáner",
        )
    return _cerrar_lote(
        sesion,
        lote_id,
        {
            "lote_id": lote_id,
            "producto_id": producto_id,
            "nombre": nombre,
            "estado": estado,
            "stock": datos.unidades,
        },
    )


def asociar_codigo(
    sesion: Session,
    *,
    producto_id: int,
    codigo: Codigo,
    simbologia: str | None,
    usuario_id: int,
) -> dict:
    """Agrega un código a un producto que ya existe. Repetirlo no duplica nada."""
    producto = sesion.execute(
        text("SELECT id, nombre FROM productos WHERE id = :i AND estado <> 'fusionado'"),
        {"i": producto_id},
    ).one_or_none()
    if producto is None:
        raise NoEncontrado("ese producto")
    if _exigir_codigo_libre(sesion, codigo, salvo_producto=producto_id) is not None:
        return {"producto_id": producto_id, "nombre": producto.nombre, "ya_estaba": True}
    codigo_id = _insertar_codigo(
        sesion,
        producto_id=producto_id,
        codigo=codigo,
        simbologia=simbologia,
        usuario_id=usuario_id,
    )
    return {
        "producto_id": producto_id,
        "nombre": producto.nombre,
        "codigo_id": codigo_id,
        "ya_estaba": False,
    }


def quitar_codigo(sesion: Session, codigo_id: int) -> None:
    borrado = sesion.execute(
        text("DELETE FROM productos_codigos WHERE id = :i RETURNING id"), {"i": codigo_id}
    ).scalar()
    if borrado is None:
        raise NoEncontrado("ese código")
