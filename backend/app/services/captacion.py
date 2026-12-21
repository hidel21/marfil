"""Captación: el registro que abre la demo y la lista de interesados.

Para entrar a la demo el visitante deja sus datos; a cambio recibe una **ficha** (un
secreto aleatorio que guarda su navegador) con la que vuelve a entrar sin llenar el
formulario. En la base solo queda su SHA-256.

Registrarse otra vez con un correo que ya existe **no cambia sus datos** ni las fichas
de otros navegadores: el correo no se verifica, y si no, cualquiera que lo conozca
reescribiría la ficha de otra persona. Solo le da acceso a ese navegador.

Bloquear a alguien le quita las fichas, le corta las sesiones abiertas (cada sesión de
la demo queda ligada a quien la abrió) y le impide volver a registrarse con ese correo.
No es una barrera contra quien insiste con otro correo (la demo es pública a
propósito): es para cortar a quien abusa y para que la lista refleje a quién se le
dio acceso.

Las tablas viven en el esquema `captacion`, que el reinicio diario de la demo no borra
(ver la migración 0019).
"""

from __future__ import annotations

import hashlib
import re
import secrets
import threading
import time
from collections import deque
from dataclasses import dataclass

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api.errors import Conflicto, ErrorNegocio, NoEncontrado, SinPermiso

TIPOS_NEGOCIO = (
    "Bodega o abasto",
    "Tienda de ropa o calzado",
    "Ferretería",
    "Farmacia o perfumería",
    "Repuestos o autopartes",
    "Tecnología o celulares",
    "Distribuidora o mayorista",
    "Emprendimiento por redes",
    "Otro",
)
PAISES = ("Venezuela", "Chile", "Perú", "Colombia", "Argentina", "Otro")

_CORREO = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]{2,}$")


@dataclass
class Registro:
    nombre: str
    correo: str
    whatsapp: str
    negocio: str
    tipo_negocio: str
    pais: str
    acepta_contacto: bool
    origen: str | None = None


def _hash(ficha: str) -> str:
    return hashlib.sha256(ficha.encode()).hexdigest()


def _limpiar(valor: str | None, maximo: int) -> str:
    """Sin espacios repetidos ni caracteres de control (llegan pegados del teléfono)."""
    limpio = " ".join("".join(c for c in (valor or "") if c.isprintable()).split())
    return limpio[:maximo]


def normalizar(r: Registro) -> Registro:
    """Valida y limpia. Los errores dicen qué campo corregir."""
    nombre = _limpiar(r.nombre, 120)
    correo = _limpiar(r.correo, 1000).lower()
    negocio = _limpiar(r.negocio, 120)
    whatsapp = re.sub(r"[^\d+]", "", r.whatsapp or "")
    if len(nombre) < 2:
        raise ErrorNegocio("NOMBRE_INVALIDO", "Escribe tu nombre.", campo="nombre")
    if len(correo) > 200 or not _CORREO.match(correo):
        raise ErrorNegocio("CORREO_INVALIDO", "Ese correo no parece válido.", campo="correo")
    if not 7 <= len(re.sub(r"\D", "", whatsapp)) <= 15 or "+" in whatsapp[1:]:
        raise ErrorNegocio(
            "WHATSAPP_INVALIDO",
            "Escribe tu número de WhatsApp con el código del país.",
            campo="whatsapp",
            sugerencia="Por ejemplo: +58 414 1234567.",
        )
    if len(negocio) < 2:
        raise ErrorNegocio("NEGOCIO_INVALIDO", "¿Cómo se llama tu negocio?", campo="negocio")
    if r.tipo_negocio not in TIPOS_NEGOCIO:
        raise ErrorNegocio("TIPO_INVALIDO", "Elige el tipo de negocio.", campo="tipo_negocio")
    if r.pais not in PAISES:
        raise ErrorNegocio("PAIS_INVALIDO", "Elige tu país.", campo="pais")
    if not r.acepta_contacto:
        raise ErrorNegocio(
            "FALTA_CONSENTIMIENTO",
            "Para abrir la demo necesitamos que aceptes que te contactemos.",
            campo="acepta_contacto",
        )
    return Registro(
        nombre=nombre,
        correo=correo,
        whatsapp=whatsapp,
        negocio=negocio,
        tipo_negocio=r.tipo_negocio,
        pais=r.pais,
        acepta_contacto=True,
        origen=_limpiar(r.origen, 200) or None,
    )


MENSAJE_SIN_ACCESO = "No pudimos abrir la demo con estos datos. Escríbenos y te la mostramos."


def _nueva_ficha(sesion: Session, prospecto_id: int) -> str:
    ficha = secrets.token_urlsafe(32)
    sesion.execute(
        text("INSERT INTO captacion.fichas (ficha_hash, prospecto_id) VALUES (:h, :p)"),
        {"h": _hash(ficha), "p": prospecto_id},
    )
    return ficha


def registrar(sesion: Session, datos: Registro, *, ip: str | None, user_agent: str | None):
    """Registra al interesado (o lo reconoce) y cuenta la entrada. Devuelve (id, ficha).

    Con un correo que ya existe no se toca nada de lo que esa persona dejó: solo se le
    suma la entrada y se le da una ficha a este navegador.
    """
    r = normalizar(datos)
    fila = sesion.execute(
        text(
            """
            INSERT INTO captacion.prospectos
              (nombre, correo, whatsapp, negocio, tipo_negocio, pais, acepta_contacto,
               entradas, ultima_entrada_at, ip_registro, user_agent, origen)
            VALUES (:nombre, :correo, :whatsapp, :negocio, :tipo, :pais, TRUE,
                    1, now(), :ip, :ua, :origen)
            ON CONFLICT (correo) DO UPDATE SET
              entradas = captacion.prospectos.entradas + 1, ultima_entrada_at = now()
            WHERE captacion.prospectos.bloqueado_at IS NULL
            RETURNING id
            """
        ),
        {
            "nombre": r.nombre,
            "correo": r.correo,
            "whatsapp": r.whatsapp,
            "negocio": r.negocio,
            "tipo": r.tipo_negocio,
            "pais": r.pais,
            "ip": ip,
            "ua": (user_agent or "")[:300] or None,
            "origen": r.origen,
        },
    ).scalar()
    if fila is None:  # el correo está bloqueado
        raise SinPermiso(MENSAJE_SIN_ACCESO)
    return fila, _nueva_ficha(sesion, fila)


def entrar_con_ficha(sesion: Session, ficha: str) -> int:
    """Vuelve a entrar con la ficha del navegador. Devuelve el id del interesado."""
    if not ficha or len(ficha) > 100:
        raise FichaInvalida()
    prospecto_id = sesion.execute(
        text(
            "UPDATE captacion.prospectos p SET entradas = entradas + 1, "
            "ultima_entrada_at = now() FROM captacion.fichas f "
            "WHERE f.ficha_hash = :h AND f.prospecto_id = p.id AND p.bloqueado_at IS NULL "
            "RETURNING p.id"
        ),
        {"h": _hash(ficha)},
    ).scalar()
    if prospecto_id is None:
        raise FichaInvalida()
    return prospecto_id


def vincular_sesion(sesion: Session, familia_id, prospecto_id: int) -> None:
    """La sesión de la demo recién abierta queda a nombre de quien la abrió."""
    sesion.execute(
        text(
            "INSERT INTO captacion.sesiones (familia_id, prospecto_id) VALUES (:f, :p) "
            "ON CONFLICT (familia_id) DO NOTHING"
        ),
        {"f": str(familia_id), "p": prospecto_id},
    )


def sesion_bloqueada(sesion: Session, familia_id) -> bool:
    """¿Esta familia de refresh tokens la abrió alguien que ahora está bloqueado?"""
    return bool(
        sesion.execute(
            text(
                "SELECT EXISTS (SELECT 1 FROM captacion.sesiones s "
                "JOIN captacion.prospectos p ON p.id = s.prospecto_id "
                "WHERE s.familia_id = :f AND p.bloqueado_at IS NOT NULL)"
            ),
            {"f": str(familia_id)},
        ).scalar()
    )


class FichaInvalida(Conflicto):
    def __init__(self) -> None:
        super().__init__(
            "FICHA_INVALIDA",
            "Tu acceso a la demo venció. Vuelve a dejar tus datos para entrar.",
        )


COLUMNAS = (
    "id, creado_at, nombre, correo, whatsapp, negocio, tipo_negocio, pais, entradas, "
    "ultima_entrada_at, bloqueado_at IS NOT NULL AS bloqueado, origen, notas"
)


def listar(sesion: Session, *, buscar: str | None = None, limite: int = 500) -> list[dict]:
    filtro = ""
    params: dict = {"limite": limite}
    if buscar:
        filtro = "WHERE nombre ILIKE :b OR correo ILIKE :b OR negocio ILIKE :b OR whatsapp ILIKE :b"
        params["b"] = f"%{buscar.replace('%', '').replace('_', '')}%"
    filas = sesion.execute(
        text(
            f"SELECT {COLUMNAS} FROM captacion.prospectos {filtro} "
            "ORDER BY creado_at DESC LIMIT :limite"
        ),
        params,
    ).all()
    return [dict(f._mapping) for f in filas]


def resumen(sesion: Session) -> dict:
    fila = sesion.execute(
        text(
            """
            SELECT count(*) AS total,
                   count(*) FILTER (WHERE creado_at >= now() - interval '7 days') AS semana,
                   count(*) FILTER (WHERE creado_at >= now() - interval '1 day') AS hoy,
                   count(*) FILTER (WHERE entradas > 1) AS volvieron
              FROM captacion.prospectos
            """
        )
    ).one()
    return dict(fila._mapping)


def actualizar(
    sesion: Session, prospecto_id: int, *, bloqueado: bool | None, notas: str | None
) -> dict:
    sets, params = ["actualizado_at = now()"], {"i": prospecto_id}
    if bloqueado is True:
        sets.append("bloqueado_at = COALESCE(bloqueado_at, now())")
    elif bloqueado is False:
        sets.append("bloqueado_at = NULL")
    if notas is not None:
        sets.append("notas = :notas")
        params["notas"] = notas.strip()[:2000] or None
    fila = sesion.execute(
        text(
            f"UPDATE captacion.prospectos SET {', '.join(sets)} WHERE id = :i RETURNING {COLUMNAS}"
        ),
        params,
    ).one_or_none()
    if fila is None:
        raise NoEncontrado("ese interesado")
    if bloqueado is True:
        # Ni vuelve desde sus navegadores, ni sigue en la sesión que tiene abierta.
        sesion.execute(
            text("DELETE FROM captacion.fichas WHERE prospecto_id = :i"), {"i": prospecto_id}
        )
        sesion.execute(
            text(
                "UPDATE refresh_tokens SET revocado_at = now() WHERE revocado_at IS NULL "
                "AND familia_id IN (SELECT familia_id FROM captacion.sesiones "
                "WHERE prospecto_id = :i)"
            ),
            {"i": prospecto_id},
        )
    return dict(fila._mapping)


class LimiteIntentos:
    """Ventana deslizante en memoria: cuántas veces por clave en `segundos`.

    Basta para un solo proceso (la demo corre con uno). Frena a un script que llena el
    formulario en bucle sin ponerle obstáculos a una persona.
    """

    def __init__(self, maximo: int, segundos: int) -> None:
        self.maximo, self.segundos = maximo, segundos
        self._marcas: dict[str, deque[float]] = {}
        self._candado = threading.Lock()

    def permitir(self, clave: str) -> bool:
        ahora = time.monotonic()
        with self._candado:
            if len(self._marcas) > 10_000:  # que no crezca sin fin
                self._marcas.clear()
            marcas = self._marcas.setdefault(clave, deque())
            while marcas and ahora - marcas[0] > self.segundos:
                marcas.popleft()
            if len(marcas) >= self.maximo:
                return False
            marcas.append(ahora)
            return True
