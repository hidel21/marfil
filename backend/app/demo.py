"""La instalación de demostración: un negocio ficticio listo para escanear.

    DEMO=true DEMO_EMAIL=... DEMO_PASSWORD=... python -m app.cli sembrar-demo
    DEMO=true python -m app.cli reiniciar-demo        (borra TODO y vuelve a sembrar)
    DEMO=true python -m app.cli preparar-demo         (al arrancar: siembra, o reinicia
                                                       si la demo es de otro día)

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

La demo trae además un mes de ventas fechadas hacia atrás desde el día en que se siembra
(el panel no arranca en $0), y se reconstruye una vez al día: los visitantes la
modifican, y las fechas tienen que seguir siendo recientes. El reinicio conserva la
clave de la administración, si ya se cambió.
"""

from __future__ import annotations

import json
import os
import random
import sys
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

from sqlalchemy import text

from app.core.seguridad import hashear_password
from app.db.session import sesion_manual
from app.services.codigos import canonizar

CLAVE_MODO_DEMO = "modo_demo"
#: El día (en la zona del negocio) en que se sembró: si ya es otro, toca reiniciar.
CLAVE_SEMBRADA_EL = "demo_sembrada_el"
DIAS_DE_HISTORIA = 30
FONDO_INICIAL_USD = "300"
PAGOS_POR_VERIFICAR = 3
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
    ("Lavaplatos líquido 750 ml", "Limpieza", "1.60", 2, 6, None),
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
    ("Cliente de mostrador", "Ventas al contado sin datos del cliente"),
    ("Bodega La Esquina", "Cliente mayorista de muestra"),
    ("María Fernanda Ruiz", None),
    ("Carlos Gómez", None),
    ("Inversiones Delta", "Compra al mayor cada quincena"),
)
MOSTRADOR = CLIENTES[0][0]
MAYORISTAS = {"Bodega La Esquina", "Inversiones Delta"}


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


def hoy_local() -> date:
    from app.config import obtener_settings

    return datetime.now(ZoneInfo(obtener_settings().zona_horaria)).date()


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

        hoy = hoy_local()
        plan = _planificar_ventas(hoy)
        vendido = _vendido(plan)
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
                    {
                        "p": producto_id,
                        "l": c.leido,
                        "c": c.canonico,
                        "s": simbologia,
                        "u": demo_id,
                    },
                )
            s.execute(
                text(
                    "INSERT INTO movimientos_stock (producto_id, tipo, cantidad, "
                    "saldo_despues, referencia_tabla, usuario_id, notas) "
                    "VALUES (:p, 'carga_inicial', :c, :c, 'demo', :u, 'Inventario inicial')"
                ),
                {"p": producto_id, "c": stock + vendido.get(nombre, 0), "u": demo_id},
            )

        for nombre, notas in CLIENTES:
            s.execute(
                text(
                    "INSERT INTO clientes (nombre, notas, creado_por_usuario_id) "
                    "VALUES (:n, :notas, :u)"
                ),
                {"n": nombre, "notas": notas, "u": demo_id},
            )

        ventas, pagos = _registrar_ventas(s, demo_id, plan)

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
        _configurar(s, CLAVE_SEMBRADA_EL, hoy.isoformat(), "Día en que se sembró la demo.")
    print(
        f"Demo sembrada: {len(CATALOGO)} productos, {len(CLIENTES)} clientes, "
        f"{ventas} ventas y {pagos} pagos de ejemplo, cuenta {email}."
    )
    return 0


@dataclass
class _VentaPlaneada:
    fecha: date
    cliente: str
    lineas: list[tuple[str, int]]  # (producto, cantidad)
    abono: Decimal | None  # fracción del total que se paga ese día; None = a crédito
    canal: str


def _planificar_ventas(hoy: date) -> list[_VentaPlaneada]:
    """Un mes de ventas de ejemplo, sin tocar la base: siempre las mismas, fechadas desde hoy.

    No se venden los productos que empiezan bajo su mínimo, para que la alerta de stock
    se vea. El stock de `CATALOGO` es el que queda **después** de este mes: la carga
    inicial le suma lo vendido.
    """
    rng = random.Random(2026)
    vendibles = [nombre for nombre, _, _, stock, minimo, _ in CATALOGO if stock >= minimo]
    canales = ("efectivo_usd", "efectivo_usd", "zelle", "binance")
    plan = []
    for atras in range(DIAS_DE_HISTORIA - 1, -1, -1):
        fecha = hoy - timedelta(days=atras)
        for _ in range(rng.choice((2, 2, 3, 3, 4))):
            cliente = rng.choices([c[0] for c in CLIENTES], weights=(6, 2, 2, 2, 1))[0]
            mayorista = cliente in MAYORISTAS
            lineas = [
                (nombre, rng.randint(3, 6) if mayorista else rng.randint(1, 3))
                for nombre in rng.sample(vendibles, k=rng.randint(1, 3))
            ]
            suerte = rng.random()
            if cliente == MOSTRADOR or suerte < 0.5:
                abono = Decimal(1)  # pagó todo al momento
            elif suerte < 0.8:
                abono = Decimal(rng.choice(("0.3", "0.5", "0.6")))
            else:
                abono = None
            plan.append(_VentaPlaneada(fecha, cliente, lineas, abono, rng.choice(canales)))
    return plan


def _vendido(plan: list[_VentaPlaneada]) -> dict[str, int]:
    total: dict[str, int] = {}
    for venta in plan:
        for nombre, cantidad in venta.lineas:
            total[nombre] = total.get(nombre, 0) + cantidad
    return total


def _registrar_ventas(s, demo_id: int, plan: list[_VentaPlaneada]) -> tuple[int, int]:
    """Registra el plan por los mismos servicios que usa la app.

    Así el stock, los saldos, las cuotas y la auditoría quedan cuadrados igual que con
    una venta de verdad. Se cobra solo en divisa (efectivo, Zelle, Binance): un pago en
    bolívares necesita la tasa del BCV de ese día, y la demo no inventa tasas oficiales.
    Las ventas a crédito más viejas aparecen vencidas en Cobranza.
    """
    from app.db.session import fijar_contexto
    from app.models.enums import CanalPago, Moneda, NivelPrecio
    from app.services import caja as caja_svc
    from app.services import pagos as pagos_svc
    from app.services import ventas as ventas_svc
    from app.services import verificacion as verificacion_svc
    from app.services.precios import precio_politica

    # Como la API: los triggers de convivencia con la app vieja se apartan, y la
    # auditoría anota a la cuenta demo como autora.
    fijar_contexto(s, usuario_id=demo_id, escritor="api")
    clientes = dict(s.execute(text("SELECT nombre, id FROM clientes")).all())
    productos = dict(s.execute(text("SELECT nombre, id FROM productos")).all())

    pagos = 0
    for venta in plan:
        lineas = []
        for nombre, cantidad in venta.lineas:
            precio = precio_politica(
                s,
                productos[nombre],
                moneda_cotizacion=Moneda.USD,
                nivel=NivelPrecio.PUBLICO,
                en_fecha=venta.fecha,
            ).precio_usd
            lineas.append(
                ventas_svc.LineaEntrada(
                    producto_id=productos[nombre], cantidad=cantidad, precio_unitario_usd=precio
                )
            )
        venta_id = ventas_svc.crear(
            s,
            ventas_svc.VentaEntrada(
                cliente_id=clientes[venta.cliente],
                vendedor_usuario_id=demo_id,
                fecha=venta.fecha,
                moneda_cotizacion=Moneda.USD,
                lineas=lineas,
            ),
            usuario_id=demo_id,
            es_admin=True,
        )
        if venta.abono is None:
            continue
        total = s.execute(
            text("SELECT total_usd FROM ventas WHERE id = :i"), {"i": venta_id}
        ).scalar_one()
        pagos_svc.registrar(
            s,
            venta_id=venta_id,
            fecha=venta.fecha,
            canal=CanalPago(venta.canal),
            monto_moneda=(total * venta.abono).quantize(Decimal("0.01")),
            notas="Venta de ejemplo de la demo.",
            usuario_id=demo_id,
        )
        pagos += 1

    # Todas se guardaron en el mismo instante: sin una hora propia, «Últimas ventas»
    # las ordenaría al azar. Cada una queda a una hora de su día, en la zona del negocio.
    from app.config import obtener_settings

    s.execute(
        text(
            "UPDATE ventas SET created_at = (fecha + time '09:00' "
            "+ (row_number * interval '47 minutes')) AT TIME ZONE :tz "
            "FROM (SELECT id AS vid, row_number() OVER (PARTITION BY fecha ORDER BY id) "
            "FROM ventas) n WHERE n.vid = ventas.id"
        ),
        {"tz": obtener_settings().zona_horaria},
    )

    # La caja abre con un fondo (si no, la guía inicial pide anotarlo) y los cobros ya
    # están verificados contra el banco, menos los últimos: para que «Pagos por
    # verificar» se pueda probar sin que el menú amanezca con decenas de avisos.
    caja_svc.registrar(
        s,
        fecha=plan[0].fecha,
        tipo="ajuste",
        sentido="entrada",
        monto_usd=Decimal(FONDO_INICIAL_USD),
        concepto="Fondo con el que abrió la caja",
        usuario_id=demo_id,
    )
    verificados = (
        s.execute(
            text("SELECT id FROM pagos ORDER BY fecha DESC, id DESC OFFSET :n"),
            {"n": PAGOS_POR_VERIFICAR},
        )
        .scalars()
        .all()
    )
    verificacion_svc.confirmar(
        s, pago_ids=list(verificados), usuario_id=demo_id, nota="Verificado (demo)."
    )
    return len(plan), pagos


def _sembrada_el(s) -> date | None:
    valor = s.execute(
        text("SELECT valor FROM configuracion WHERE clave = :k"), {"k": CLAVE_SEMBRADA_EL}
    ).scalar()
    try:
        return date.fromisoformat(valor) if isinstance(valor, str) else None
    except ValueError:
        return None


def le_toca_reiniciar() -> bool:
    """¿Es una demo (las dos llaves) sembrada otro día que hoy?

    Una demo sembrada antes de que existiera la fecha también cuenta como vieja: el
    primer arranque con esta versión la reconstruye, ya con las ventas de ejemplo.
    """
    with sesion_manual() as s:
        if not abierta_a_visitas(s):
            return False
        return _sembrada_el(s) != hoy_local()


def preparar() -> int:
    """El paso del arranque: reinicia la demo si es de otro día; si no, `sembrar`."""
    if not _demo_activada():
        print("DEMO no está activado: no se prepara nada.")
        return 0
    if le_toca_reiniciar():
        print("La demo es de otro día: se reconstruye.")
        return reiniciar()
    return sembrar()


def reiniciar_si_toca() -> None:
    """El trabajo nocturno, mientras la app está despierta. No hace nada si no toca.

    Después suelta el pool de conexiones: las que quedaron abiertas conocían el
    esquema anterior (sus tipos y sentencias preparadas apuntan a objetos borrados).
    """
    import logging

    from app.db.session import obtener_engine

    log = logging.getLogger(__name__)
    try:
        if not le_toca_reiniciar():
            return
        codigo = reiniciar()
        log.info("Reinicio diario de la demo: código %s", codigo)
    except Exception:
        log.exception("Falló el reinicio diario de la demo")
    finally:
        obtener_engine().dispose()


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
                if s.execute(
                    text("SELECT to_regclass('public.configuracion') IS NOT NULL")
                ).scalar()
                else "SELECT NULL"
            ),
            {"k": CLAVE_MODO_DEMO},
        ).scalar()
        if marca is not True:
            print(
                "Esta base no tiene la marca de demo (configuracion.modo_demo): no se borra.",
                file=sys.stderr,
            )
            return 1
        # La clave de la administración sobrevive al reinicio: si ya se cambió la
        # inicial, el reinicio diario no la devuelve a la del entorno. Se activa la
        # cuenta directamente con ella (ver `_inicializar_admin`), sin un momento en que
        # la inicial vuelva a servir.
        #
        # Riesgo aceptado: el reinicio no es atómico (el esquema se borra y después se
        # migra y se siembra). Una petición que llegue en medio falla, y si algo se cae
        # a la mitad la base queda sin la marca de demo hasta el próximo arranque, que
        # la vuelve a sembrar sola. En ese caso la clave de la administración vuelve a
        # ser la inicial, con cambio obligatorio.
        admin = s.execute(
            text(
                "SELECT password_hash, debe_cambiar_password FROM usuarios "
                "WHERE lower(email) = :e AND rol = 'admin' AND NOT es_demo"
            ),
            {"e": os.getenv("ADMIN_EMAIL", "").strip().lower()},
        ).one_or_none()
        s.execute(text("DROP SCHEMA public CASCADE"))
        s.execute(text("CREATE SCHEMA public"))

    from pathlib import Path

    from alembic.config import Config

    from alembic import command

    ini = Path(__file__).resolve().parents[1] / "alembic.ini"
    cfg = Config(str(ini))
    cfg.attributes["configurar_logging"] = False
    command.upgrade(cfg, "head")

    from app.cli import _inicializar_admin

    if (
        _inicializar_admin(
            password_hash=admin.password_hash, debe_cambiar_password=admin.debe_cambiar_password
        )
        if admin is not None
        else _inicializar_admin()
    ) != 0:
        return 1
    return sembrar()
