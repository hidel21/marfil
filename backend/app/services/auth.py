"""Login, refresh y rotacion de tokens.

El refresh token se guarda hasheado y agrupado por `familia_id`. Si aparece uno ya
rotado —senal de que alguien copio la cookie— se revoca la familia entera, no solo
ese token: con la sesion comprometida, cerrarla toda es lo unico util.
"""

from __future__ import annotations

import os
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api.errors import DemoNoDisponible, ErrorNegocio, NoAutenticado
from app.config import obtener_settings
from app.core.seguridad import (
    HASH_BLOQUEADO,
    crear_access_token,
    generar_refresh_token,
    hashear_password,
    hashear_refresh_token,
    verificar_y_actualizar,
)


@dataclass
class Sesion:
    access_token: str
    refresh_token: str
    expira_en_segundos: int
    usuario_id: int
    nombre: str
    rol: str
    debe_cambiar_password: bool


def _emitir(
    sesion: Session,
    usuario,
    *,
    familia_id: uuid.UUID | None = None,
    ip: str | None = None,
    user_agent: str | None = None,
    dias: int | None = None,
) -> Sesion:
    settings = obtener_settings()
    claro, hasheado = generar_refresh_token()
    # `user_agent = 'activacion'` marca los códigos de activación (api/v1/usuarios.py).
    # Lo escribe el cliente, así que nunca puede quedar igual a esa marca: si no, una
    # sesión común serviría como código para fijar otra contraseña.
    if user_agent and user_agent.strip().lower() == "activacion":
        user_agent = f"cliente:{user_agent.strip()}"
    familia = familia_id or uuid.uuid4()

    sesion.execute(
        text(
            "INSERT INTO refresh_tokens (usuario_id, token_hash, familia_id, expira_at, "
            "ip, user_agent) VALUES (:u, :h, :f, :e, :ip, :ua)"
        ),
        {
            "u": usuario.id,
            "h": hasheado,
            "f": str(familia),
            "e": datetime.now(UTC) + timedelta(days=dias or settings.refresh_token_dias),
            "ip": ip,
            "ua": user_agent,
        },
    )
    return Sesion(
        access_token=crear_access_token(usuario.id, usuario.rol),
        refresh_token=claro,
        expira_en_segundos=settings.access_token_minutos * 60,
        usuario_id=usuario.id,
        nombre=usuario.nombre,
        rol=usuario.rol,
        debe_cambiar_password=usuario.debe_cambiar_password,
    )


def login(
    sesion: Session,
    email: str,
    password: str,
    *,
    ip: str | None = None,
    user_agent: str | None = None,
) -> Sesion:
    fila = sesion.execute(
        text(
            "SELECT id, nombre, email, password_hash, rol::text AS rol, activo, "
            "debe_cambiar_password FROM usuarios WHERE email = :e"
        ),
        {"e": email.strip()},
    ).one_or_none()

    # Mismo mensaje para usuario inexistente y clave incorrecta: decir cual de las dos
    # falla le regala al atacante la mitad del trabajo.
    generico = NoAutenticado("El correo o la contraseña no coinciden.")
    if fila is None or not fila.activo:
        raise generico
    if fila.password_hash == HASH_BLOQUEADO:
        # Mismo mensaje que una clave equivocada: decir que la cuenta existe pero no
        # está activada le confirma el correo a quien prueba direcciones. La pantalla
        # de entrada ya ofrece «Activa tu cuenta con el código».
        raise generico

    ok, hash_nuevo = verificar_y_actualizar(password, fila.password_hash)
    if not ok:
        raise generico
    if hash_nuevo:
        # Sube el costo de argon2 con el tiempo sin pedirle nada al usuario.
        sesion.execute(
            text("UPDATE usuarios SET password_hash = :h WHERE id = :i"),
            {"h": hash_nuevo, "i": fila.id},
        )

    sesion.execute(
        text("UPDATE usuarios SET ultimo_login_at = now() WHERE id = :i"), {"i": fila.id}
    )
    return _emitir(sesion, fila, ip=ip, user_agent=user_agent)


#: La sesión de un visitante de la demo vive un día, no un mes: cada clic en «Probar la
#: demo» deja una fila en `refresh_tokens`, y así la limpieza diaria las retira pronto.
DIAS_SESION_DEMO = 1


def cuenta_demo(sesion: Session):
    """La cuenta a la que entra «Probar la demo», o None si no hay ninguna elegible.

    Solo una cuenta `es_demo`, activa y ya habilitada. `DEMO_EMAIL` solo elige entre
    ellas: nunca puede apuntar a una cuenta que no sea demo.
    """
    return sesion.execute(
        text(
            "SELECT id, nombre, email, password_hash, rol::text AS rol, activo, "
            "debe_cambiar_password FROM usuarios "
            "WHERE es_demo AND activo AND password_hash <> :bloqueado "
            "ORDER BY (lower(email) = :e) DESC, id LIMIT 1"
        ),
        {"bloqueado": HASH_BLOQUEADO, "e": os.getenv("DEMO_EMAIL", "").strip().lower()},
    ).one_or_none()


def login_demo(
    sesion: Session,
    *,
    ip: str | None = None,
    user_agent: str | None = None,
    familia_id: uuid.UUID | None = None,
) -> Sesion:
    """Abre una sesión en la cuenta demo sin contraseña: el «Probar la demo» del sitio.

    Quien llama ya comprobó que la instalación es una demo (`demo.abierta_a_visitas`).
    La cuenta demo no puede cambiar contraseñas, usuarios, datos de cobro ni importar
    (`FueraDeDemo`). No se toca `ultimo_login_at`: cada clic dejaría en la auditoría
    una copia entera de la fila del usuario.
    """
    fila = cuenta_demo(sesion)
    if fila is None:
        raise DemoNoDisponible()
    return _emitir(
        sesion, fila, familia_id=familia_id, ip=ip, user_agent=user_agent, dias=DIAS_SESION_DEMO
    )


#: Un token rotado hace menos que esto no dispara la alarma de reuso.
GRACIA_ROTACION = timedelta(seconds=30)


def refrescar(
    sesion: Session, token: str, *, ip: str | None = None, user_agent: str | None = None
) -> Sesion:
    hasheado = hashear_refresh_token(token)
    familia = sesion.execute(
        text("SELECT familia_id FROM refresh_tokens WHERE token_hash = :h"), {"h": hasheado}
    ).scalar()
    if familia is None:
        raise NoAutenticado("La sesión no es válida. Vuelve a entrar.")
    # Un candado por familia, antes que el de la fila: sin él, mientras una transacción
    # revoca la familia por reuso, otra podía rotar el token vigente e insertar un
    # sucesor que el UPDATE de revocación ya no veía (READ COMMITTED), y ese sucesor
    # quedaba vivo.
    sesion.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:f, 7101))"), {"f": str(familia)}
    )
    fila = sesion.execute(
        text(
            "SELECT t.id, t.usuario_id, t.familia_id, t.expira_at, t.revocado_at, "
            "u.nombre, u.rol::text AS rol, u.activo, u.debe_cambiar_password, u.es_demo, "
            # La gracia se mide con el reloj de la base, el mismo que puso revocado_at.
            "t.revocado_at > now() - make_interval(secs => :gracia) AS reciente, "
            # ¿El que la rotó fue este mismo navegador? Hay un sucesor vivo con el
            # mismo user agent creado después de la rotación.
            "EXISTS (SELECT 1 FROM refresh_tokens s WHERE s.familia_id = t.familia_id "
            "  AND s.revocado_at IS NULL AND s.created_at >= t.revocado_at "
            "  AND s.user_agent IS NOT DISTINCT FROM :ua) AS sucesor_propio "
            "FROM refresh_tokens t JOIN usuarios u ON u.id = t.usuario_id "
            # FOR UPDATE: dos pestañas que refrescan a la vez con el mismo token no
            # pueden rotarlo las dos; la segunda espera y lo ve ya revocado.
            "WHERE t.token_hash = :h FOR UPDATE OF t"
        ),
        {"h": hasheado, "gracia": GRACIA_ROTACION.total_seconds(), "ua": user_agent},
    ).one_or_none()

    if fila is None:
        raise NoAutenticado("La sesión no es válida. Vuelve a entrar.")

    if fila.revocado_at is not None and fila.reciente and fila.sucesor_propio:
        # Dos pestañas del mismo navegador renovaron casi a la vez: la otra ya rotó el
        # token y la cookie nueva está en camino. No es un robo; el cliente reintenta.
        # Si el sucesor es de otro navegador, no hay gracia: es el caso del robo.
        raise NoAutenticado("La sesión se acaba de renovar. Vuelve a intentar.")

    if fila.revocado_at is not None:
        # Reuso de un token ya rotado: la cookie se filtro. Se cierra la familia.
        sesion.execute(
            text(
                "UPDATE refresh_tokens SET revocado_at = now() "
                "WHERE familia_id = :f AND revocado_at IS NULL"
            ),
            {"f": str(fila.familia_id)},
        )
        # Se confirma ANTES de lanzar: la dependencia de sesión hace rollback ante
        # cualquier excepción, y sin este commit la revocación se deshacía en silencio
        # y la familia robada seguía viva.
        sesion.commit()
        raise NoAutenticado(
            "Se detectó un uso repetido de la sesión y se cerraron todas por seguridad."
        )

    if fila.expira_at < datetime.now(UTC) or not fila.activo:
        raise NoAutenticado("La sesión expiró. Vuelve a entrar.")

    if fila.es_demo:
        # La administración bloqueó a quien abrió esta sesión de la demo (Interesados).
        from app.services.captacion import sesion_bloqueada

        if sesion_bloqueada(sesion, fila.familia_id):
            sesion.execute(
                text(
                    "UPDATE refresh_tokens SET revocado_at = now() "
                    "WHERE familia_id = :f AND revocado_at IS NULL"
                ),
                {"f": str(fila.familia_id)},
            )
            sesion.commit()
            raise NoAutenticado("Tu acceso a la demo se cerró.")

    # Rotacion: el token viejo queda revocado en el mismo movimiento.
    sesion.execute(
        text("UPDATE refresh_tokens SET revocado_at = now() WHERE id = :i"), {"i": fila.id}
    )

    class _U:
        id = fila.usuario_id
        nombre = fila.nombre
        rol = fila.rol
        debe_cambiar_password = fila.debe_cambiar_password

    return _emitir(
        sesion,
        _U(),
        familia_id=fila.familia_id,
        ip=ip,
        user_agent=user_agent,
        # Una sesión de la demo sigue durando un día al renovarse, no lo de una cuenta real.
        dias=DIAS_SESION_DEMO if fila.es_demo else None,
    )


def cerrar_sesion(sesion: Session, token: str | None) -> None:
    if not token:
        return
    sesion.execute(
        text(
            "UPDATE refresh_tokens SET revocado_at = now() "
            "WHERE token_hash = :h AND revocado_at IS NULL"
        ),
        {"h": hashear_refresh_token(token)},
    )


def cambiar_password(sesion: Session, usuario_id: int, actual: str, nueva: str) -> None:
    fila = sesion.execute(
        text("SELECT password_hash FROM usuarios WHERE id = :i"), {"i": usuario_id}
    ).one()
    if fila.password_hash != HASH_BLOQUEADO:
        ok, _ = verificar_y_actualizar(actual, fila.password_hash)
        if not ok:
            raise ErrorNegocio(
                "PASSWORD_ACTUAL_INCORRECTA",
                "La contraseña actual no coincide.",
                campo="password_actual",
            )
    try:
        nuevo_hash = hashear_password(nueva)
    except ValueError as exc:
        raise ErrorNegocio("PASSWORD_DEBIL", str(exc), campo="password_nueva") from exc

    sesion.execute(
        text("UPDATE usuarios SET password_hash = :h, debe_cambiar_password = FALSE WHERE id = :i"),
        {"h": nuevo_hash, "i": usuario_id},
    )
    # Cambiar la clave cierra las otras sesiones: si se cambio porque alguien mas la
    # tenia, dejar sus tokens vivos anula el punto.
    sesion.execute(
        text(
            "UPDATE refresh_tokens SET revocado_at = now() "
            "WHERE usuario_id = :i AND revocado_at IS NULL"
        ),
        {"i": usuario_id},
    )
