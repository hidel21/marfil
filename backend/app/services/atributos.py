"""Atributos de producto (talla, color, ...) y el nombre de cada variante.

Una variante es un producto: «Vestido Lino · M · Verde esmeralda». Este módulo es el
único lugar que arma ese nombre, para que la misma combinación tecleada de dos formas
(«verde esmeralda», «Verde  Esmeralda») sea siempre el mismo producto y no dos.
"""

from __future__ import annotations

import re
import unicodedata

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api.errors import Conflicto, ErrorNegocio, NoEncontrado
from app.core.normalizacion import clave_nombre

SEPARADOR = " · "
#: El largo de `productos.nombre`. Un nombre compuesto más largo se rechaza con un 422
#: claro en vez de un error de base de datos.
LARGO_NOMBRE = 200


def _limpio(valor: str) -> str:
    return re.sub(r"\s+", " ", valor).strip()


def _comparable(valor: str) -> str:
    """Para reconocer un valor sugerido: sin mayúsculas, tildes ni espacios extra.

    A diferencia de `clave_nombre`, **conserva los signos**: «M+» no es «M».
    """
    sin_tildes = unicodedata.normalize("NFKD", valor).encode("ascii", "ignore").decode()
    return _limpio(sin_tildes).casefold()


def clave_desde_nombre(nombre: str) -> str:
    """«Largo de manga» → `largo_de_manga`. La clave no cambia aunque cambie el nombre."""
    sin_tildes = unicodedata.normalize("NFKD", nombre).encode("ascii", "ignore").decode()
    clave = re.sub(r"[^a-z0-9]+", "_", sin_tildes.lower()).strip("_")
    if not clave or not clave[0].isalpha():
        raise ErrorNegocio(
            "NOMBRE_ATRIBUTO_INVALIDO",
            "El nombre del atributo tiene que empezar con una letra.",
            campo="nombre",
        )
    return clave[:40]


def catalogo(sesion: Session, *, solo_activos: bool = True) -> list[dict]:
    filas = sesion.execute(
        text(
            "SELECT id, clave, nombre, valores, orden, activo FROM atributos_producto "
            f"{'WHERE activo' if solo_activos else ''} ORDER BY orden, clave"
        )
    ).mappings()
    return [dict(f) for f in filas]


def normalizar(sesion: Session, atributos: dict[str, str] | None) -> dict[str, str]:
    """Valida contra el catálogo y devuelve los atributos en su orden, sin vacíos.

    Si el valor coincide con uno sugerido (sin importar mayúsculas, tildes ni espacios)
    se usa la grafía del catálogo; si no, se acepta tal cual: el catálogo sugiere, no
    encierra. Un color nuevo no puede exigir pasar antes por Ajustes.
    """
    if not atributos:
        return {}
    definidos = {a["clave"]: a for a in catalogo(sesion, solo_activos=True)}
    desconocidos = sorted(set(atributos) - set(definidos))
    if desconocidos:
        raise ErrorNegocio(
            "ATRIBUTO_DESCONOCIDO",
            f"No existe el atributo {desconocidos[0]!r} (o está desactivado).",
            campo="atributos",
            sugerencia="Los atributos se administran en Ajustes → Atributos.",
        )
    resultado: dict[str, str] = {}
    for clave, definicion in sorted(definidos.items(), key=lambda par: par[1]["orden"]):
        valor = _limpio(str(atributos.get(clave) or ""))
        if not valor:
            continue
        if len(valor) > 60:
            raise ErrorNegocio(
                "VALOR_ATRIBUTO_LARGO",
                f"El valor de {definicion['nombre']} es demasiado largo.",
                campo="atributos",
            )
        sugerido = next(
            (v for v in definicion["valores"] if _comparable(v) == _comparable(valor)), None
        )
        resultado[clave] = sugerido or valor
    return resultado


def ordenar(sesion: Session, atributos: dict[str, str]) -> dict[str, str]:
    """Los atributos en el orden del catálogo, incluidos los desactivados.

    JSONB no conserva el orden de las claves (las ordena por largo y después por
    bytes), así que lo que se lee de la base hay que reordenarlo antes de componer un
    nombre: si no, «Vestido · M · Negro» se volvería «Vestido · Negro · M».
    """
    orden = {a["clave"]: i for i, a in enumerate(catalogo(sesion, solo_activos=False))}
    return dict(sorted(atributos.items(), key=lambda par: (orden.get(par[0], 10_000), par[0])))


def componer_nombre(base: str, atributos: dict[str, str]) -> str:
    """`atributos` ya tiene que venir ordenado (de `normalizar` o de `ordenar`)."""
    base = _limpio(base)
    nombre = SEPARADOR.join([base, *atributos.values()]) if atributos else base
    if len(nombre) > LARGO_NOMBRE:
        raise ErrorNegocio(
            "NOMBRE_DEMASIADO_LARGO",
            f"El nombre de la variante tendría {len(nombre)} caracteres y el máximo es "
            f"{LARGO_NOMBRE}.",
            campo="nombre",
            sugerencia="Acorta el nombre del modelo o el valor de algún atributo.",
        )
    return nombre


def buscar_variante(
    sesion: Session, base: str, atributos: dict[str, str], *, excluir_id: int | None = None
):
    """La variante con ese modelo y esos atributos, si existe.

    La identidad de una variante es **modelo + atributos**, no su nombre: dos variantes
    distintas pueden normalizar al mismo nombre («Top · S · Negro» y «Tops · Negro»
    dan `topsnegro`), y el orden del catálogo puede cambiar entre una alta y otra.
    La igualdad de JSONB no depende del orden de las claves.
    """
    import json

    return sesion.execute(
        text(
            "SELECT id, nombre, estado::text AS estado FROM productos "
            "WHERE estado <> 'fusionado' "
            "AND clave_nombre(COALESCE(nombre_base, nombre)) = :kb "
            "AND atributos = CAST(:a AS jsonb) "
            "AND (CAST(:excluir AS integer) IS NULL OR id <> :excluir) "
            "ORDER BY id LIMIT 1"
        ),
        {
            "kb": clave_nombre(base),
            "a": json.dumps(atributos, ensure_ascii=False),
            "excluir": excluir_id,
        },
    ).one_or_none()


def exigir_nombre_libre(sesion: Session, nombre: str, *, excluir_id: int | None = None) -> None:
    """Otra variante cuyo nombre normaliza igual: el sistema no podría distinguirlas."""
    otra = sesion.execute(
        text(
            "SELECT nombre FROM productos WHERE nombre_normalizado = :k "
            "AND estado <> 'fusionado' AND (CAST(:excluir AS integer) IS NULL OR id <> :excluir) "
            "LIMIT 1"
        ),
        {"k": clave_nombre(nombre), "excluir": excluir_id},
    ).scalar()
    if otra:
        raise Conflicto(
            "NOMBRE_AMBIGUO",
            f"«{nombre}» se confunde con «{otra}», que es otra prenda: para el sistema "
            "los dos nombres son el mismo.",
            sugerencia="Cambia el nombre del modelo para que se distingan.",
        )


def tiene_movimientos(sesion: Session, producto_id: int) -> bool:
    """Si ya se vendió o se compró, la variante no puede cambiar de talla ni de color.

    Cambiarla convertiría en otra prenda lo que ya se vendió como esta: el historial
    diría que se vendió una M cuando se vendió una S.
    """
    return bool(
        sesion.execute(
            text(
                "SELECT EXISTS (SELECT 1 FROM venta_items WHERE producto_id = :p) "
                "OR EXISTS (SELECT 1 FROM compras WHERE producto_id = :p) "
                "OR EXISTS (SELECT 1 FROM movimientos_stock WHERE producto_id = :p)"
            ),
            {"p": producto_id},
        ).scalar()
    )


def crear_atributo(
    sesion: Session, *, nombre: str, valores: list[str], orden: int | None = None
) -> int:
    nombre = _limpio(nombre)
    clave = clave_desde_nombre(nombre)
    existe = sesion.execute(
        text("SELECT id, activo FROM atributos_producto WHERE clave = :c"), {"c": clave}
    ).one_or_none()
    if existe:
        raise Conflicto(
            "ATRIBUTO_EXISTE",
            f"Ya existe el atributo {nombre!r}"
            + ("." if existe.activo else ", desactivado: reactívalo en vez de crearlo."),
        )
    if orden is None:
        orden = sesion.execute(
            text("SELECT COALESCE(max(orden), 0) + 1 FROM atributos_producto")
        ).scalar_one()
    return sesion.execute(
        text(
            "INSERT INTO atributos_producto (clave, nombre, valores, orden) "
            "VALUES (:c, :n, CAST(:v AS jsonb), :o) RETURNING id"
        ),
        {"c": clave, "n": nombre, "v": _json_valores(valores), "o": orden},
    ).scalar_one()


def actualizar_atributo(sesion: Session, atributo_id: int, cambios: dict) -> None:
    existe = sesion.execute(
        text("SELECT 1 FROM atributos_producto WHERE id = :i"), {"i": atributo_id}
    ).scalar()
    if not existe:
        raise NoEncontrado("ese atributo")
    asignaciones, params = ["updated_at = now()"], {"i": atributo_id}
    if "nombre" in cambios:
        asignaciones.append("nombre = :n")
        params["n"] = _limpio(cambios["nombre"])
    if "valores" in cambios:
        asignaciones.append("valores = CAST(:v AS jsonb)")
        params["v"] = _json_valores(cambios["valores"])
    for campo in ("orden", "activo"):
        if campo in cambios:
            asignaciones.append(f"{campo} = :{campo}")
            params[campo] = cambios[campo]
    sesion.execute(
        text(f"UPDATE atributos_producto SET {', '.join(asignaciones)} WHERE id = :i"), params
    )


def _json_valores(valores: list[str]) -> str:
    import json

    vistos, limpios = set(), []
    for v in valores:
        v = _limpio(v)
        if v and clave_nombre(v) not in vistos:
            vistos.add(clave_nombre(v))
            limpios.append(v[:60])
    return json.dumps(limpios, ensure_ascii=False)
