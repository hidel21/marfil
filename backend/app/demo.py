"""La instalación de demostración: un negocio ficticio listo para escanear.

    DEMO=true DEMO_EMAIL=... DEMO_PASSWORD=... python -m app.cli sembrar-demo
    DEMO=true python -m app.cli reiniciar-demo        (borra TODO y vuelve a sembrar)

Tres candados para que esto nunca toque un negocio real:

1. Sin `DEMO=true` en el entorno, ningún comando hace nada.
2. `sembrar-demo` solo siembra una base **sin productos ni ventas**. En una base con
   datos se niega, aunque `DEMO` esté encendido.
3. `reiniciar-demo` exige además la marca `configuracion.modo_demo`, que solo pone
   `sembrar-demo`. Una base real nunca la tiene, así que no se puede borrar por error
   apuntando `DATABASE_URL` al lugar equivocado.

Los códigos EAN-13 son sintéticos con prefijo GS1 `20` (uso interno, nunca asignado a
un producto real), dígito de control válido y fijos por posición en el catálogo (el
mismo producto tiene el mismo código después de cada reinicio): se pueden imprimir
desde «Etiquetas» y escanear como si fueran de fábrica. Algunos productos traen además
un QR interno, y dos no traen código para mostrar cómo se les asigna uno.
"""

from __future__ import annotations

import json
import os
import sys
from decimal import Decimal

from sqlalchemy import text

from app.core.seguridad import hashear_password
from app.db.session import sesion_manual
from app.services.codigos import canonizar

CLAVE_MODO_DEMO = "modo_demo"
NOMBRE_DEMO = "Comercial Demo"


def _ean13(n: int) -> str:
    cuerpo = f"2000000{n:05d}"
    suma = sum(int(d) * (1 if i % 2 == 0 else 3) for i, d in enumerate(cuerpo))
    return cuerpo + str((10 - suma % 10) % 10)


# (nombre, categoría, costo USD, stock inicial, stock mínimo, QR interno opcional)
CATALOGO: tuple[tuple[str, str, str, int, int, str | None], ...] = (
    ("Agua mineral 600 ml", "Bebidas", "0.35", 48, 24, None),
    ("Refresco de cola 1,5 L", "Bebidas", "0.95", 30, 12, None),
    ("Jugo de naranja 1 L", "Bebidas", "1.20", 6, 10, None),
    ("Café molido 500 g", "Bebidas", "3.80", 14, 6, "HS-CAFE-500"),
    ("Té verde x 20 sobres", "Bebidas", "1.40", 9, 5, None),
    ("Arroz blanco 1 kg", "Abarrotes", "0.90", 60, 20, None),
    ("Harina de maíz 1 kg", "Abarrotes", "0.85", 45, 20, None),
    ("Pasta larga 500 g", "Abarrotes", "0.70", 38, 15, None),
    ("Aceite vegetal 1 L", "Abarrotes", "2.10", 4, 8, None),
    ("Azúcar 1 kg", "Abarrotes", "0.95", 25, 10, None),
    ("Atún en lata 170 g", "Abarrotes", "1.30", 32, 12, None),
    ("Galletas de soda", "Abarrotes", "0.60", 40, 15, None),
    ("Detergente en polvo 1 kg", "Limpieza", "2.40", 18, 6, None),
    ("Lavaplatos líquido 750 ml", "Limpieza", "1.60", 3, 6, None),
    ("Cloro 1 L", "Limpieza", "0.80", 22, 8, None),
    ("Papel higiénico x 4", "Limpieza", "1.90", 27, 10, "HS-PAPEL-4"),
    ("Jabón de tocador", "Cuidado personal", "0.55", 50, 15, None),
    ("Champú 400 ml", "Cuidado personal", "2.80", 11, 5, None),
    ("Crema dental 100 ml", "Cuidado personal", "1.10", 20, 8, None),
    ("Desodorante en barra", "Cuidado personal", "2.20", 8, 5, None),
    ("Cuaderno 100 hojas", "Papelería", "1.20", 35, 10, "HS-CUAD-100"),
    ("Bolígrafos azules x 3", "Papelería", "0.90", 24, 10, None),
    # Sin código: para mostrar cómo se les asigna un QR interno desde Etiquetas.
    ("Resma carta 500 hojas", "Papelería", "4.50", 7, 4, None),
    ("Marcador permanente", "Papelería", "0.75", 15, 6, None),
)
SIN_CODIGO = {"Resma carta 500 hojas", "Marcador permanente"}

CLIENTES = (
    ("Bodega La Esquina", "Cliente mayorista de muestra"),
    ("María Fernanda Ruiz", None),
    ("Carlos Gómez", None),
    ("Inversiones Delta", "Compra al mayor cada quincena"),
)


def _demo_activada() -> bool:
    return os.getenv("DEMO", "").strip().lower() in {"1", "true", "si", "sí", "yes"}


def abierta_a_visitas(s) -> bool:
    """¿Puede un visitante del sitio entrar a esta demo con un clic?

    Pide las dos llaves de `reiniciar-demo`: `DEMO=true` en el entorno **y** la marca
    `configuracion.modo_demo`, que solo pone `sembrar-demo`. Un negocio real no tiene la
    marca, así que aunque alguien encendiera `DEMO` por error, su sistema no se abre.
    """
    if not _demo_activada():
        return False
    marca = s.execute(
        text("SELECT valor FROM configuracion WHERE clave = :k"), {"k": CLAVE_MODO_DEMO}
    ).scalar()
    return marca is True


def _configurar(s, clave: str, valor, descripcion: str | None = None) -> None:
    s.execute(
        text(
            "INSERT INTO configuracion (clave, valor, descripcion) "
            "VALUES (:k, CAST(:v AS jsonb), :d) "
            "ON CONFLICT (clave) DO UPDATE SET valor = EXCLUDED.valor, updated_at = now()"
        ),
        {"k": clave, "v": json.dumps(valor, ensure_ascii=False), "d": descripcion},
    )


def sembrar() -> int:
    if not _demo_activada():
        print("DEMO no está activado: no se siembra nada.")
        return 0
    email = os.getenv("DEMO_EMAIL", "").strip().lower()
    crudo = os.getenv("DEMO_PASSWORD", "")
    password = crudo.strip()
    if password != crudo:
        # Un panel que guarda el valor en un cuadro de texto suele dejar un salto de
        # línea al final: la clave guardada no coincidiría con la que se teclea.
        print("Aviso: DEMO_PASSWORD tenía espacios o saltos de línea en los bordes; se ignoraron.")
    if not email or "@" not in email or len(password) < 8:
        print(
            "Faltan DEMO_EMAIL y/o DEMO_PASSWORD (mínimo 8 caracteres) para la cuenta demo.",
            file=sys.stderr,
        )
        return 1

    with sesion_manual() as s:
        if s.execute(
            text("SELECT 1 FROM configuracion WHERE clave = :k"), {"k": CLAVE_MODO_DEMO}
        ).scalar():
            # La clave de la cuenta demo sigue a DEMO_PASSWORD en cada arranque: para
            # cambiarla (o corregirla) basta con editar la variable y volver a desplegar.
            cambiadas = s.execute(
                text("UPDATE usuarios SET password_hash = :h WHERE es_demo AND email = :e"),
                {"h": hashear_password(password), "e": email},
            ).rowcount
            print(
                "Demo ya sembrada; clave de la cuenta demo sincronizada."
                if cambiadas
                else f"Demo ya sembrada; no hay cuenta demo con el correo {email}."
            )
            return 0
        if s.execute(
            text("SELECT EXISTS (SELECT 1 FROM productos) OR EXISTS (SELECT 1 FROM ventas)")
        ).scalar():
            print(
                "Esta base ya tiene productos o ventas: no se siembra una demo encima.",
                file=sys.stderr,
            )
            return 1

        demo_id = s.execute(
            text(
                "INSERT INTO usuarios (email, nombre, password_hash, rol, "
                "debe_cambiar_password, es_demo) "
                "VALUES (:e, 'Invitado Demo', :h, 'admin', FALSE, TRUE) RETURNING id"
            ),
            {"e": email, "h": hashear_password(password)},
        ).scalar_one()

        for numero, (nombre, categoria, costo, stock, minimo, qr) in enumerate(CATALOGO, 1):
            producto_id = s.execute(
                text(
                    "INSERT INTO productos (nombre, nombre_base, linea, costo_usd, "
                    "stock_minimo, estado, origen_alta, creado_por_usuario_id, costo, "
                    "precio_divisa, precio_bcv, stock, precio_unitario, precio_original, "
                    "precio_team, precio_revendedor) "
                    "VALUES (:n, :n, :l, :c, :m, 'activo', 'catalogo', :u, "
                    "0,0,0,0,0,0,0,0) RETURNING id"
                ),
                {"n": nombre, "l": categoria, "c": Decimal(costo), "m": minimo, "u": demo_id},
            ).scalar_one()
            codigos = []
            if nombre not in SIN_CODIGO:
                codigos.append((_ean13(numero), "ean_13"))
            if qr:
                codigos.append((qr, "qr_code"))
            for valor, simbologia in codigos:
                c = canonizar(valor, simbologia)
                s.execute(
                    text(
                        "INSERT INTO productos_codigos (producto_id, codigo_leido, "
                        "codigo_canonico, simbologia, creado_por_usuario_id) "
                        "VALUES (:p, :l, :c, :s, :u)"
                    ),
                    {"p": producto_id, "l": c.leido, "c": c.canonico, "s": simbologia,
                     "u": demo_id},
                )
            s.execute(
                text(
                    "INSERT INTO movimientos_stock (producto_id, tipo, cantidad, "
                    "saldo_despues, referencia_tabla, usuario_id, notas) "
                    "VALUES (:p, 'carga_inicial', :c, :c, 'demo', :u, 'Inventario inicial')"
                ),
                {"p": producto_id, "c": stock, "u": demo_id},
            )

        for nombre, notas in CLIENTES:
            s.execute(
                text(
                    "INSERT INTO clientes (nombre, notas, creado_por_usuario_id) "
                    "VALUES (:n, :notas, :u)"
                ),
                {"n": nombre, "notas": notas, "u": demo_id},
            )

        _configurar(s, "nombre_negocio", NOMBRE_DEMO)
        # Datos de cobro ficticios: sin ellos la app muestra el aviso «faltan datos de
        # pago» en cada pantalla, y la cuenta demo no puede completarlos.
        _configurar(
            s,
            "datos_pago",
            {
                "titular": NOMBRE_DEMO,
                "banco": "Banco de Venezuela",
                "codigo_banco": "0102",
                "documento": "J-000000000",
                "telefono": "0414-0000000",
            },
        )
        _configurar(
            s,
            CLAVE_MODO_DEMO,
            True,
            "Instalación de demostración: habilita `reiniciar-demo`. Nunca en un negocio real.",
        )
    print(f"Demo sembrada: {len(CATALOGO)} productos, {len(CLIENTES)} clientes, cuenta {email}.")
    return 0


def reiniciar() -> int:
    """Borra la base de la demo entera y la vuelve a construir y sembrar."""
    if not _demo_activada():
        print("DEMO no está activado: no se reinicia nada.", file=sys.stderr)
        return 1
    # Todo lo que la reconstrucción necesita se valida ANTES de borrar: si faltara
    # algo, la base quedaría vacía y sin la marca que permite el próximo reinicio.
    faltan = [
        v
        for v in ("DEMO_EMAIL", "DEMO_PASSWORD", "ADMIN_EMAIL", "ADMIN_INITIAL_PASSWORD")
        if len(os.getenv(v, "").strip()) < (8 if "PASSWORD" in v else 3)
    ]
    if faltan:
        print(f"Faltan variables para reconstruir la demo: {', '.join(faltan)}.", file=sys.stderr)
        return 1
    with sesion_manual() as s:
        marca = s.execute(
            text(
                "SELECT valor FROM configuracion WHERE clave = :k"
                if s.execute(text("SELECT to_regclass('public.configuracion') IS NOT NULL"))
                .scalar()
                else "SELECT NULL"
            ),
            {"k": CLAVE_MODO_DEMO},
        ).scalar()
        if marca is not True:
            print(
                "Esta base no tiene la marca de demo (configuracion.modo_demo): "
                "no se borra.",
                file=sys.stderr,
            )
            return 1
        s.execute(text("DROP SCHEMA public CASCADE"))
        s.execute(text("CREATE SCHEMA public"))

    from pathlib import Path

    from alembic.config import Config

    from alembic import command

    ini = Path(__file__).resolve().parents[1] / "alembic.ini"
    command.upgrade(Config(str(ini)), "head")

    from app.cli import _inicializar_admin

    if _inicializar_admin() != 0:
        return 1
    return sembrar()
