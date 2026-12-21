"""Interesados: quién se registró para probar la demo.

Solo la administración **de verdad**: la cuenta demo también es admin, y la comparten
todos los visitantes; si pudiera ver esto, cada interesado vería los datos de los
demás. Por eso cada ruta pide `SoloAdmin` y `FueraDeDemo`.
"""

from __future__ import annotations

import csv
import io
from datetime import date

from fastapi import APIRouter, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from app.api.deps import FueraDeDemo, SesionDb, SoloAdmin, UsuarioActual
from app.api.errors import SinPermiso
from app.services import captacion

router = APIRouter(prefix="/interesados", tags=["interesados"])


def _con_clave_propia(actual: UsuarioActual) -> None:
    """La clave inicial queda escrita en las variables del servicio: con ella no se ven
    datos de personas hasta elegir una propia."""
    if actual.debe_cambiar_password:
        raise SinPermiso("Primero cambia la contraseña inicial en Configuración → Mi clave.")


class InteresadoCambio(BaseModel):
    bloqueado: bool | None = None
    notas: str | None = Field(default=None, max_length=2000)


@router.get("")
def listar(
    db: SesionDb,
    actual: SoloAdmin,
    __: FueraDeDemo,
    buscar: str | None = Query(None, max_length=100),
):
    _con_clave_propia(actual)
    return {"resumen": captacion.resumen(db), "interesados": captacion.listar(db, buscar=buscar)}


@router.put("/{interesado_id}")
def actualizar(
    interesado_id: int, datos: InteresadoCambio, db: SesionDb, actual: SoloAdmin, __: FueraDeDemo
):
    _con_clave_propia(actual)
    fila = captacion.actualizar(db, interesado_id, bloqueado=datos.bloqueado, notas=datos.notas)
    db.commit()
    return fila


#: Lo que una planilla toma como inicio de fórmula, también en ancho completo (＝＋－＠).
_INICIO_FORMULA = ("=", "+", "-", "@", "\t", "\r", "\uff1d", "\uff0b", "\uff0d", "\uff20")


def _celda(valor) -> str:
    """Los datos los escribió un visitante: que Excel no los tome como fórmula."""
    texto = "" if valor is None else str(valor)
    return "'" + texto if texto.startswith(_INICIO_FORMULA) else texto


@router.get("/exportar.csv")
def exportar(db: SesionDb, actual: SoloAdmin, __: FueraDeDemo):
    _con_clave_propia(actual)
    filas = captacion.listar(db, limite=100_000)
    salida = io.StringIO()
    columnas = [
        "creado_at",
        "nombre",
        "correo",
        "whatsapp",
        "negocio",
        "tipo_negocio",
        "pais",
        "entradas",
        "ultima_entrada_at",
        "bloqueado",
        "origen",
        "notas",
    ]
    escritor = csv.writer(salida)
    escritor.writerow(columnas)
    for f in filas:
        # El WhatsApp va en dígitos (el formato de wa.me): con el «+» delante, la
        # planilla lo tomaría por fórmula y el escape le dejaría un apóstrofo visible.
        fila = {**f, "whatsapp": "".join(ch for ch in f["whatsapp"] if ch.isdigit())}
        escritor.writerow([_celda(fila[c]) for c in columnas])
    nombre = f"cuadra-interesados-{date.today().isoformat()}.csv"
    return StreamingResponse(
        iter([("﻿" + salida.getvalue()).encode("utf-8")]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{nombre}"'},
    )
