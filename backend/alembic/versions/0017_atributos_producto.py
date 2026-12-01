"""atributos de producto: talla, color y los que la tienda agregue después

Zafiro Shop vende prendas, y una prenda se vende por talla y color: el vestido de lino
talla S y el talla M son dos cosas distintas en el estante, con su propio stock.

**Cada combinación es un producto.** Ventas, compras, stock y reportes ya apuntan a
`producto_id`; hacer de la variante su propio producto conserva todo eso sin tocarlo.
El producto guarda el nombre del modelo (`nombre_base`) y sus atributos en JSONB, y su
`nombre` es la composición de los dos: «Vestido Lino · M · Verde esmeralda». Así el
nombre sigue siendo único, y el alta rápida, los alias, el autocompletado y cada
pantalla que muestra `nombre` ven la variante sin cambiar una línea.

Se descartó un índice único sobre `(nombre_normalizado, atributos)` con el nombre del
modelo repetido en cada variante: obligaba a reescribir la resolución por alias, el
alta rápida y el renombrado, que hoy suponen un nombre único por producto.

**Los atributos son un catálogo administrable**, no columnas: hoy son talla y color,
mañana pueden ser material o largo, y agregarlos no puede requerir una migración. Cada
uno tiene una clave estable (`talla`), un nombre visible (`Talla`), valores sugeridos
y un orden, que es también el orden en que aparecen en el nombre. No se borran: se
desactivan, para no dejar huérfanos los productos que ya los usan.

Revision ID: 0017
Revises: 0016
"""

from __future__ import annotations

import json
from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

from alembic import op

revision: str = "0017"
down_revision: str | None = "0016"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SEMILLA = (
    ("talla", "Talla", ["XS", "S", "M", "L", "XL", "Única"]),
    (
        "color",
        "Color",
        ["Negro", "Blanco", "Beige", "Verde esmeralda", "Vinotinto", "Azul", "Rosado",
         "Estampado"],
    ),
)

#: La misma vista de la 0006 (app/db/sql/vistas.sql) con las dos columnas nuevas al
#: final: `CREATE OR REPLACE VIEW` solo admite agregar columnas, no reordenarlas.
VISTA_PRECIO = """
CREATE OR REPLACE VIEW v_precio_vigente AS
WITH parametros AS (
    SELECT
        max(valor) FILTER (WHERE clave = 'GANANCIA_DIVISA')  AS ganancia_divisa,
        max(valor) FILTER (WHERE clave = 'GANANCIA_BCV')     AS ganancia_bcv,
        max(valor) FILTER (WHERE clave = 'DESC_TEAM')        AS desc_team,
        max(valor) FILTER (WHERE clave = 'DESC_REVENDEDOR')  AS desc_revendedor
    FROM parametros_precio
    WHERE vigencia @> CURRENT_DATE
)
SELECT
    p.id                     AS producto_id,
    p.nombre,
    p.nombre_normalizado,
    p.es_original,
    p.modelo_precio,
    p.linea,
    p.estado,
    p.stock,
    p.stock_minimo,
    p.costo_usd,
    p.precio_original_usd,
    CASE WHEN p.modelo_precio = 'costo' AND p.costo_usd IS NOT NULL
         THEN round(p.costo_usd * (1 + par.ganancia_divisa), 2) END AS precio_divisa_usd,
    CASE WHEN p.modelo_precio = 'costo' AND p.costo_usd IS NOT NULL
         THEN round(p.costo_usd * (1 + par.ganancia_bcv), 2) END    AS precio_bcv_usd,
    CASE WHEN p.modelo_precio = 'lista' AND p.precio_original_usd IS NOT NULL
         THEN p.precio_original_usd END                             AS precio_publico_usd,
    CASE WHEN p.modelo_precio = 'lista' AND p.precio_original_usd IS NOT NULL
         THEN round(p.precio_original_usd * (1 - par.desc_team), 2) END AS precio_team_usd,
    CASE WHEN p.modelo_precio = 'lista' AND p.precio_original_usd IS NOT NULL
         THEN round(p.precio_original_usd * (1 - par.desc_revendedor), 2) END
                                                                    AS precio_revendedor_usd,
    (p.costo_usd IS NULL AND p.precio_original_usd IS NULL)         AS sin_base_de_precio,
    p.nombre_base,
    p.atributos
FROM productos p
CROSS JOIN parametros par
WHERE p.estado <> 'fusionado';
"""


def upgrade() -> None:
    op.create_table(
        "atributos_producto",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("clave", sa.String(40), nullable=False),
        sa.Column("nombre", sa.String(60), nullable=False),
        sa.Column("valores", JSONB(), nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("orden", sa.SmallInteger(), nullable=False, server_default="0"),
        sa.Column("activo", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.UniqueConstraint("clave", name="uq_atributos_producto_clave"),
        sa.CheckConstraint("clave ~ '^[a-z][a-z0-9_]*$'", name="ck_atributos_producto_clave"),
        sa.CheckConstraint(
            "jsonb_typeof(valores) = 'array'", name="ck_atributos_producto_valores_lista"
        ),
    )
    op.execute(
        "CREATE TRIGGER trg_auditar_atributos_producto AFTER INSERT OR UPDATE OR DELETE "
        "ON atributos_producto FOR EACH ROW EXECUTE FUNCTION fn_auditar()"
    )

    op.add_column("productos", sa.Column("nombre_base", sa.String(200), nullable=True))
    op.add_column(
        "productos",
        sa.Column("atributos", JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
    )
    op.create_check_constraint(
        "ck_productos_atributos_objeto", "productos", "jsonb_typeof(atributos) = 'object'"
    )
    op.execute(VISTA_PRECIO)

    conexion = op.get_bind()
    for orden, (clave, nombre, valores) in enumerate(SEMILLA, start=1):
        conexion.execute(
            sa.text(
                "INSERT INTO atributos_producto (clave, nombre, valores, orden) "
                "VALUES (:c, :n, CAST(:v AS jsonb), :o) ON CONFLICT (clave) DO NOTHING"
            ),
            {"c": clave, "n": nombre, "v": json.dumps(valores, ensure_ascii=False), "o": orden},
        )


def downgrade() -> None:
    # La vista vuelve a su forma de la 0006 antes de quitar las columnas que lee.
    op.execute("DROP VIEW IF EXISTS v_precio_vigente CASCADE")
    from app.db.sql import leer_sql

    op.execute(leer_sql("vistas"))
    op.drop_constraint("ck_productos_atributos_objeto", "productos", type_="check")
    op.drop_column("productos", "atributos")
    op.drop_column("productos", "nombre_base")
    op.execute("DROP TRIGGER IF EXISTS trg_auditar_atributos_producto ON atributos_producto")
    op.drop_table("atributos_producto")
