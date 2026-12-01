"""El catálogo de atributos de producto: talla, color y los que la tienda agregue."""

from __future__ import annotations

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.api.deps import PuedeEscribir, SesionDb, SoloAdmin, Usuario
from app.services import atributos as svc

router = APIRouter(prefix="/atributos", tags=["atributos"])


@router.get("")
def listar(db: SesionDb, actual: Usuario, incluir_inactivos: bool = False):
    """Lo piden el alta de productos (cualquier vendedora) y Ajustes (con inactivos)."""
    del actual
    return svc.catalogo(db, solo_activos=not incluir_inactivos)


class AtributoNuevo(BaseModel):
    nombre: str = Field(min_length=2, max_length=60)
    valores: list[str] = Field(default_factory=list, max_length=100)
    orden: int | None = Field(default=None, ge=0, le=1000)


@router.post("", status_code=201)
def crear(datos: AtributoNuevo, db: SesionDb, actual: SoloAdmin, _: PuedeEscribir):
    del actual
    nuevo = svc.crear_atributo(db, nombre=datos.nombre, valores=datos.valores, orden=datos.orden)
    db.commit()
    return {"atributo_id": nuevo}


class AtributoCambios(BaseModel):
    nombre: str | None = Field(default=None, min_length=2, max_length=60)
    valores: list[str] | None = Field(default=None, max_length=100)
    orden: int | None = Field(default=None, ge=0, le=1000)
    #: Desactivar en vez de borrar: los productos que ya lo usan no quedan huérfanos.
    activo: bool | None = None


@router.put("/{atributo_id}")
def actualizar(
    atributo_id: int, datos: AtributoCambios, db: SesionDb, actual: SoloAdmin, _: PuedeEscribir
):
    del actual
    cambios = datos.model_dump(exclude_unset=True)
    nulos = sorted(campo for campo, valor in cambios.items() if valor is None)
    if nulos:
        from app.api.errors import ErrorNegocio

        raise ErrorNegocio(
            "VALOR_NULO", f"{nulos[0]} no puede quedar vacío: omítelo si no cambia.",
            campo=nulos[0],
        )
    svc.actualizar_atributo(db, atributo_id, cambios)
    db.commit()
    return {"atributo_id": atributo_id}
