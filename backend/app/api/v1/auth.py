"""Autenticacion.

El refresh token va en una cookie HttpOnly y **nunca** viaja en el cuerpo de la
respuesta: asi no lo puede leer ningun script del navegador. El access token si, en
memoria del frontend, con 30 minutos de vida.
"""

from __future__ import annotations

import uuid
from typing import Annotated
from urllib.parse import urlsplit

from fastapi import APIRouter, Cookie, Request, Response

from app.api.deps import FueraDeDemo, SesionDb, Usuario
from app.api.errors import DemasiadosIntentos, DemoNoDisponible, ErrorNegocio
from app.config import obtener_settings
from app.core.red import ip_valida
from app.demo import abierta_a_visitas
from app.schemas.auth import (
    CambiarPasswordEntrada,
    DemoEntrada,
    DemoSalida,
    DemoSesionSalida,
    LoginEntrada,
    SesionSalida,
    YoSalida,
)
from app.services import auth as svc
from app.services import captacion

router = APIRouter(prefix="/auth", tags=["auth"])

NOMBRE_COOKIE = "zafiro_refresh"


def _poner_cookie(respuesta: Response, token: str) -> None:
    settings = obtener_settings()
    respuesta.set_cookie(
        NOMBRE_COOKIE,
        token,
        max_age=settings.refresh_token_dias * 24 * 3600,
        httponly=True,
        secure=settings.es_produccion,
        samesite="lax",
        path="/api/v1/auth",
    )


@router.post("/login", response_model=SesionSalida)
def login(datos: LoginEntrada, request: Request, respuesta: Response, db: SesionDb):
    sesion = svc.login(
        db,
        datos.email,
        datos.password,
        ip=ip_valida(request.client.host if request.client else None),
        user_agent=request.headers.get("user-agent"),
    )
    db.commit()
    _poner_cookie(respuesta, sesion.refresh_token)
    return SesionSalida(
        access_token=sesion.access_token,
        expira_en_segundos=sesion.expira_en_segundos,
        usuario_id=sesion.usuario_id,
        nombre=sesion.nombre,
        rol=sesion.rol,
        debe_cambiar_password=sesion.debe_cambiar_password,
    )


@router.get("/demo", response_model=DemoSalida)
def demo_disponible(db: SesionDb):
    """Para el sitio: ¿mostrar «Probar la demo» o llevar directo al sistema?"""
    disponible = abierta_a_visitas(db) and svc.cuenta_demo(db) is not None
    if not disponible:
        return DemoSalida(disponible=False)
    return DemoSalida(
        disponible=True,
        tipos_negocio=list(captacion.TIPOS_NEGOCIO),
        paises=list(captacion.PAISES),
    )


# Por IP: frena un bucle sin molestar a una persona. Global: si alguien reparte las
# IPs (o falsea la cabecera del proxy), igual hay un techo.
_REGISTROS_POR_IP = captacion.LimiteIntentos(maximo=5, segundos=600)
_REGISTROS_TOTALES = captacion.LimiteIntentos(maximo=60, segundos=600)
_FICHAS_POR_IP = captacion.LimiteIntentos(maximo=30, segundos=600)


def _ip_visitante(request: Request) -> str | None:
    """La IP del visitante. Detrás del proxy de Render llega en X-Forwarded-For.

    Es el primer valor, que el cliente puede falsear: el límite por IP frena un bucle
    descuidado, no a quien se esmera. El techo de verdad es el global.
    """
    return ip_valida(request.headers.get("x-forwarded-for")) or ip_valida(
        request.client.host if request.client else None
    )


@router.post("/demo", response_model=DemoSesionSalida)
def entrar_demo(datos: DemoEntrada, request: Request, respuesta: Response, db: SesionDb):
    """Entra a la cuenta demo. Solo en una instalación de demostración.

    La primera vez pide el registro (queda en «Interesados»); después basta la ficha que
    se le devolvió al navegador. Se rechaza un POST que llegue desde otro sitio
    (`Origin` distinto del propio): un formulario ajeno podría si no cambiarle la sesión
    al visitante por la demo.
    """
    origen = request.headers.get("origin")
    if origen and urlsplit(origen).netloc != request.headers.get("host"):
        raise ErrorNegocio("ORIGEN_NO_PERMITIDO", "Solicitud desde otro sitio.")
    if not abierta_a_visitas(db):
        raise DemoNoDisponible()
    ip = _ip_visitante(request)
    ua = request.headers.get("user-agent")
    ficha = None
    if datos.ficha:
        if not _FICHAS_POR_IP.permitir(ip or "?"):
            raise DemasiadosIntentos()
        prospecto_id = captacion.entrar_con_ficha(db, datos.ficha)
    else:
        if datos.sitio_web:
            # Un bot llenó el campo escondido: no se le abre nada ni se guarda nada.
            raise ErrorNegocio("REGISTRO_RECHAZADO", "No pudimos procesar el registro.")
        registro = captacion.Registro(
            nombre=datos.nombre or "",
            correo=datos.correo or "",
            whatsapp=datos.whatsapp or "",
            negocio=datos.negocio or "",
            tipo_negocio=datos.tipo_negocio or "",
            pais=datos.pais or "",
            acepta_contacto=datos.acepta_contacto,
            origen=datos.origen,
        )
        # Primero se valida: un formulario incompleto no gasta el cupo de nadie. El
        # global cuenta solo registros válidos, para que un bucle de basura no deje
        # afuera a las personas reales.
        captacion.normalizar(registro)
        if not (_REGISTROS_POR_IP.permitir(ip or "?") and _REGISTROS_TOTALES.permitir("*")):
            raise DemasiadosIntentos()
        prospecto_id, ficha = captacion.registrar(db, registro, ip=ip, user_agent=ua)
    familia = uuid.uuid4()
    sesion = svc.login_demo(db, ip=ip, user_agent=ua, familia_id=familia)
    captacion.vincular_sesion(db, familia, prospecto_id)
    db.commit()
    _poner_cookie(respuesta, sesion.refresh_token)
    return DemoSesionSalida(
        access_token=sesion.access_token,
        expira_en_segundos=sesion.expira_en_segundos,
        usuario_id=sesion.usuario_id,
        nombre=sesion.nombre,
        rol=sesion.rol,
        debe_cambiar_password=sesion.debe_cambiar_password,
        ficha=ficha,
    )


@router.post("/refresh", response_model=SesionSalida)
def refresh(
    request: Request,
    respuesta: Response,
    db: SesionDb,
    zafiro_refresh: Annotated[str | None, Cookie()] = None,
):
    sesion = svc.refrescar(
        db,
        zafiro_refresh or "",
        ip=ip_valida(request.client.host if request.client else None),
        user_agent=request.headers.get("user-agent"),
    )
    db.commit()
    _poner_cookie(respuesta, sesion.refresh_token)
    return SesionSalida(
        access_token=sesion.access_token,
        expira_en_segundos=sesion.expira_en_segundos,
        usuario_id=sesion.usuario_id,
        nombre=sesion.nombre,
        rol=sesion.rol,
        debe_cambiar_password=sesion.debe_cambiar_password,
    )


@router.post("/logout", status_code=204)
def logout(
    respuesta: Response,
    db: SesionDb,
    zafiro_refresh: Annotated[str | None, Cookie()] = None,
):
    svc.cerrar_sesion(db, zafiro_refresh)
    db.commit()
    respuesta.delete_cookie(NOMBRE_COOKIE, path="/api/v1/auth")


@router.get("/yo", response_model=YoSalida)
def yo(actual: Usuario):
    return YoSalida(
        id=actual.id,
        nombre=actual.nombre,
        email=actual.email,
        rol=actual.rol.value,
        cliente_id=actual.cliente_id,
        debe_cambiar_password=actual.debe_cambiar_password,
        ve_costos=actual.ve_costos,
        es_demo=actual.es_demo,
    )


@router.post("/cambiar-password", status_code=204)
def cambiar_password(datos: CambiarPasswordEntrada, actual: FueraDeDemo, db: SesionDb):
    svc.cambiar_password(db, actual.id, datos.password_actual, datos.password_nueva)
    db.commit()
