"""códigos de barras y QR, lotes del escáner y cuentas de demostración

Hideldev Stock lee códigos QR y de barras para sumar unidades al inventario. Tres
piezas:

1. **`productos_codigos`**: varios códigos por producto (el EAN del fabricante, el QR
   interno, el de la caja). Se guarda lo que se leyó (`codigo_leido`) y su forma
   canónica (`codigo_canonico`), que es la clave única. Los EAN/UPC con dígito de
   control válido se guardan como GTIN-14 (ceros a la izquierda): así el UPC-A
   `036000291452` y el EAN-13 `0036000291452` son el mismo producto, como en la
   realidad. Los QR y códigos internos se guardan tal cual, solo sin los espacios y
   caracteres de control que agrega la lectora. Ver `app/services/codigos.py`.

   La unicidad es **global** (no parcial): descatalogar un producto no libera su
   código, porque esa etiqueta sigue pegada en mercancía del depósito. El código
   identifica la **variante** (cada variante es un producto desde la 0017).

2. **`lotes_escaneo`**: cada confirmación del escáner es un lote con una clave que
   genera el navegador. Si la red falla y el navegador reenvía, la misma clave con
   el mismo contenido devuelve el resultado original en vez de sumar dos veces; con
   otro contenido es un conflicto. Las entradas quedan en `movimientos_stock` como
   `ajuste` con `referencia_tabla = 'lotes_escaneo'`: el escáner es el medio de
   captura, no el motivo, y no son compras (no generan cuentas por pagar).

3. **`usuarios.es_demo`**: una cuenta de demostración puede usar todo el sistema,
   pero no tocar lo que la dejaría inservible para el siguiente interesado
   (contraseña, usuarios, datos de cobro). La regla vive en `app/api/deps.py`.

Además se siembra `configuracion.empresa_uuid`: un identificador estable de esta
instalación, para el día en que un registro central de suscripciones necesite
nombrar a cada empresa sin depender de su URL ni de su nombre.

Revision ID: 0018
Revises: 0017
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB, UUID

from alembic import op

revision: str = "0018"
down_revision: str | None = "0017"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "usuarios",
        sa.Column("es_demo", sa.Boolean(), nullable=False, server_default=sa.false()),
    )

    op.create_table(
        "productos_codigos",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "producto_id",
            sa.Integer(),
            sa.ForeignKey("productos.id", name="fk_productos_codigos_producto_id_productos"),
            nullable=False,
        ),
        sa.Column("codigo_leido", sa.String(256), nullable=False),
        sa.Column("codigo_canonico", sa.String(256), nullable=False),
        #: ean_13, upc_a, qr_code... lo que dijo el lector, o NULL si se tecleó.
        sa.Column("simbologia", sa.String(24)),
        sa.Column(
            "creado_por_usuario_id",
            sa.Integer(),
            sa.ForeignKey(
                "usuarios.id", name="fk_productos_codigos_creado_por_usuario_id_usuarios"
            ),
        ),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.CheckConstraint(
            "length(btrim(codigo_canonico)) > 0", name="ck_productos_codigos_no_vacio"
        ),
        sa.UniqueConstraint("codigo_canonico", name="uq_productos_codigos_canonico"),
    )
    op.create_index("ix_productos_codigos_producto", "productos_codigos", ["producto_id"])

    op.create_table(
        "lotes_escaneo",
        # Entero y no UUID: es lo que cabe en `movimientos_stock.referencia_id`.
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("clave", UUID(as_uuid=True), nullable=False),
        #: entrada (sumar unidades) | alta (producto nuevo con su código)
        sa.Column("tipo", sa.String(16), nullable=False),
        sa.Column(
            "usuario_id",
            sa.Integer(),
            sa.ForeignKey("usuarios.id", name="fk_lotes_escaneo_usuario_id_usuarios"),
            nullable=False,
        ),
        #: SHA-256 del pedido canónico: misma clave con otro contenido es un error.
        sa.Column("huella", sa.String(64), nullable=False),
        sa.Column("nota", sa.Text()),
        sa.Column("resultado", JSONB),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.CheckConstraint("tipo IN ('entrada', 'alta')", name="ck_lotes_escaneo_tipo"),
        sa.UniqueConstraint("clave", name="uq_lotes_escaneo_clave"),
    )

    for tabla in ("productos_codigos", "lotes_escaneo"):
        op.execute(
            f"CREATE TRIGGER trg_auditar_{tabla} AFTER INSERT OR UPDATE OR DELETE "
            f"ON {tabla} FOR EACH ROW EXECUTE FUNCTION fn_auditar()"
        )

    op.execute(
        "INSERT INTO configuracion (clave, valor, descripcion) VALUES "
        "('empresa_uuid', to_jsonb(gen_random_uuid()::text), "
        "'Identificador estable de esta instalación (registro de suscripciones).') "
        "ON CONFLICT (clave) DO NOTHING"
    )


def downgrade() -> None:
    op.execute("DELETE FROM configuracion WHERE clave = 'empresa_uuid'")
    for tabla in ("productos_codigos", "lotes_escaneo"):
        op.execute(f"DROP TRIGGER IF EXISTS trg_auditar_{tabla} ON {tabla}")
    op.drop_table("lotes_escaneo")
    op.drop_index("ix_productos_codigos_producto", table_name="productos_codigos")
    op.drop_table("productos_codigos")
    op.drop_column("usuarios", "es_demo")
