"""Router de la version 1 de la API.

`importaciones` (el ETL del libro de Excel de Marfil) no se registra en esta rama,
heredada de Zafiro Shop: ese libro no existe aqui, y dejar el endpoint vivo seria dejar
una puerta para cargar datos de otra empresa. El modulo `app.etl` se conserva porque la
migracion 0003 lo importa.
"""

from fastapi import APIRouter

from app.api.v1 import (
    ajustes,
    analisis,
    atributos,
    auditoria,
    auth,
    automatizaciones,
    caja,
    clientes,
    cobranza,
    compras,
    dashboard,
    finanzas,
    gastos,
    interesados,
    inventario,
    pagos,
    productos,
    recordatorios,
    reportes,
    usuarios,
    ventas,
)

router = APIRouter(prefix="/api/v1")
for modulo in (
    auth,
    interesados,
    dashboard,
    usuarios,
    clientes,
    productos,
    inventario,
    atributos,
    ventas,
    pagos,
    compras,
    gastos,
    finanzas,
    caja,
    analisis,
    cobranza,
    recordatorios,
    auditoria,
    ajustes,
    automatizaciones,
    reportes,
):
    router.include_router(modulo.router)

__all__ = ["router"]
