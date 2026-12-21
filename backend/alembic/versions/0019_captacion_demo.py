"""captación: quién se registra para probar la demo

Para entrar a la demo, el visitante deja sus datos (nombre, correo, WhatsApp, negocio,
país) y acepta que Hideldev lo contacte. Quedan en `captacion.prospectos`, que la
administración ve en «Interesados»: quién se registró, cuántas veces entró y cuándo,
y puede bloquear a alguien.

Va en un **esquema aparte** a propósito: la demo se reconstruye cada día con
`DROP SCHEMA public CASCADE` (`app/demo.py`), y los interesados tienen que sobrevivir
a eso. Por lo mismo la tabla no depende de nada de `public` (ni claves foráneas, ni
tipos, ni el trigger de auditoría: `CASCADE` se los llevaría) y todo es
`IF NOT EXISTS`: después de cada reinicio alembic vuelve a correr esta migración sobre
un esquema que ya existe, y no tiene que tocarlo.

Cualquier cambio futuro a esta tabla tiene que ser igual de idempotente.

- `prospectos`: una fila por correo. Un registro anónimo con un correo que ya existe
  **no** cambia sus datos (si no, cualquiera que conozca un correo reescribiría la
  ficha de otra persona); solo le da acceso a ese navegador.
- `fichas`: el SHA-256 de cada ficha que se entregó a un navegador, para volver a entrar
  sin el formulario. Varias por persona (teléfono y PC). Nunca la ficha en claro.
- `sesiones`: qué familia de refresh tokens abrió cada interesado. Así bloquear a
  alguien también le corta la sesión abierta (`refrescar` lo consulta). Sin clave
  foránea a `refresh_tokens`: esa tabla vive en `public` y se borra en cada reinicio.

Revision ID: 0019
Revises: 0018
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0019"
down_revision: str | None = "0018"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute("CREATE SCHEMA IF NOT EXISTS captacion")
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS captacion.prospectos (
            id                 bigserial PRIMARY KEY,
            creado_at          timestamptz NOT NULL DEFAULT now(),
            actualizado_at     timestamptz NOT NULL DEFAULT now(),
            nombre             text NOT NULL CHECK (length(btrim(nombre)) BETWEEN 2 AND 120),
            correo             text NOT NULL CHECK (correo = lower(btrim(correo))
                                                    AND length(correo) <= 200),
            whatsapp           text NOT NULL CHECK (length(whatsapp) BETWEEN 7 AND 25),
            negocio            text NOT NULL CHECK (length(btrim(negocio)) BETWEEN 2 AND 120),
            tipo_negocio       text NOT NULL CHECK (length(tipo_negocio) <= 60),
            pais               text NOT NULL CHECK (length(pais) <= 40),
            acepta_contacto    boolean NOT NULL CHECK (acepta_contacto),
            entradas           integer NOT NULL DEFAULT 0,
            ultima_entrada_at  timestamptz,
            bloqueado_at       timestamptz,
            ip_registro        text,
            user_agent         text,
            origen             text CHECK (length(origen) <= 200),
            notas              text CHECK (length(notas) <= 2000),
            CONSTRAINT uq_prospectos_correo UNIQUE (correo)
        )
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_prospectos_creado_at "
        "ON captacion.prospectos (creado_at DESC)"
    )
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS captacion.fichas (
            ficha_hash    text PRIMARY KEY,
            prospecto_id  bigint NOT NULL
                          REFERENCES captacion.prospectos (id) ON DELETE CASCADE,
            creado_at     timestamptz NOT NULL DEFAULT now()
        )
        """
    )
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS captacion.sesiones (
            familia_id    uuid PRIMARY KEY,
            prospecto_id  bigint NOT NULL
                          REFERENCES captacion.prospectos (id) ON DELETE CASCADE,
            creado_at     timestamptz NOT NULL DEFAULT now()
        )
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_sesiones_prospecto ON captacion.sesiones (prospecto_id)"
    )


def downgrade() -> None:
    # Se borran datos de personas reales: solo a propósito, nunca por un reinicio.
    op.execute("DROP SCHEMA IF EXISTS captacion CASCADE")
