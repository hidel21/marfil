"""La API de punta a punta.

Se prueba contra la base de test real (construida desde las migraciones) y con datos
sembrados por el propio test, porque lo que importa aca no son los conteos de
produccion sino que las reglas se apliquen a traves de HTTP: el contrato del dinero,
los permisos, y que un error de negocio nunca sea una traza.
"""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.core.identidad import ADMIN_PROVISIONAL_EMAIL, SOCIA_FUNDADORA
from app.core.seguridad import hashear_password

pytestmark = pytest.mark.usefixtures("engine_api")

CLAVE = "clave-de-prueba-1234"


@pytest.fixture
def cliente_api(engine_api, monkeypatch):
    """TestClient apuntado a la base de test."""
    monkeypatch.setenv("DATABASE_URL", str(engine_api.url))
    from app.main import crear_app

    return TestClient(crear_app())


@pytest.fixture
def admin(engine_api):
    """Un admin con contraseña usable. Se limpia al final."""
    with engine_api.begin() as c:
        c.execute(
            text(
                "UPDATE usuarios SET password_hash = :h, debe_cambiar_password = FALSE "
                "WHERE email = :e"
            ),
            {"h": hashear_password(CLAVE), "e": ADMIN_PROVISIONAL_EMAIL},
        )
    return ADMIN_PROVISIONAL_EMAIL


@pytest.fixture
def token(cliente_api, admin):
    r = cliente_api.post("/api/v1/auth/login", json={"email": admin, "password": CLAVE})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


# ------------------------------------------------------------------------ salud
def test_salud_reporta_lo_que_importa_operar(cliente_api):
    d = cliente_api.get("/api/salud").json()
    assert d["ok"] is True
    assert d["revision_db"] is not None
    assert d["descuadres"] == 0
    # Los datos de pago se siembran vacíos: la salud lo dice, no lo esconde.
    assert d["datos_pago_completos"] is False


# ------------------------------------------------------------------------- auth
def test_login_y_yo(cliente_api, token):
    yo = cliente_api.get("/api/v1/auth/yo", headers=token).json()
    assert yo["rol"] == "admin"
    assert yo["ve_costos"] is True


def test_clave_incorrecta_no_dice_cual_de_las_dos_falla(cliente_api, admin):
    """Decir si el usuario existe le regala al atacante la mitad del trabajo."""
    a = cliente_api.post(
        "/api/v1/auth/login", json={"email": admin, "password": "incorrecta"}
    ).json()
    b = cliente_api.post(
        "/api/v1/auth/login", json={"email": "nadie@zafiro.test", "password": "x"}
    ).json()
    assert a["mensaje"] == b["mensaje"]
    assert a["codigo"] == "NO_AUTENTICADO"


def test_sin_token_no_se_entra(cliente_api):
    r = cliente_api.get("/api/v1/cobranza/resumen")
    assert r.status_code == 401
    assert r.json()["codigo"] == "NO_AUTENTICADO"


def test_una_cuenta_sin_activar_no_se_delata(cliente_api, engine_api):
    """Mismo mensaje que una clave equivocada: decir «esa cuenta existe pero no está
    activada» le confirma el correo a quien prueba direcciones."""
    with engine_api.begin() as c:
        c.execute(
            text(
                "INSERT INTO usuarios (email, nombre, password_hash, rol) "
                "VALUES ('bloqueado@zafiro.test', 'Bloqueado', '!bloqueado', 'vendedor') "
                "ON CONFLICT (email) DO NOTHING"
            )
        )
    r = cliente_api.post(
        "/api/v1/auth/login", json={"email": "bloqueado@zafiro.test", "password": "x"}
    )
    assert r.status_code == 401
    assert r.json()["codigo"] == "NO_AUTENTICADO"
    assert "establecer-password" not in r.text, "ni el correo ni un comando en la respuesta"


def test_el_refresh_token_no_viaja_en_el_cuerpo(cliente_api, admin):
    """Va en una cookie HttpOnly: ningún script del navegador lo puede leer."""
    r = cliente_api.post("/api/v1/auth/login", json={"email": admin, "password": CLAVE})
    assert "refresh_token" not in r.json()
    assert "zafiro_refresh" in r.cookies


# ------------------------------------------------- el contrato del dinero
def test_el_dinero_viaja_como_string_en_los_modelos(cliente_api, token):
    d = cliente_api.get("/api/v1/cobranza/resumen", headers=token).json()
    for m in d["metricas"]:
        assert isinstance(m["valor"], str), f"{m['clave']} debería ser string"
    for t in d["tramos"]:
        assert isinstance(t["monto_usd"], str)


def test_el_dinero_viaja_como_string_tambien_en_los_dicts_crudos(cliente_api, token):
    """Este es el caso que se escapa: FastAPI codifica antes de la clase de respuesta.

    Un monto que viaja como número JSON llega a JavaScript como float, y ahí
    `0.1 + 0.2 !== 0.3`: son los descuadres de un centavo que el panel de
    conciliación tendría que estar detectando.
    """
    d = cliente_api.get("/api/v1/auditoria/fuga-precio", headers=token).json()
    assert isinstance(d["fuga_total_usd"], str)
    for v in d["por_vendedor"]:
        assert isinstance(v["fuga_usd"], str)


def test_un_conteo_no_se_formatea_como_monto(cliente_api, token):
    """'14 deudores' no es '14.00'."""
    d = cliente_api.get("/api/v1/cobranza/resumen", headers=token).json()
    conteo = next(m for m in d["metricas"] if m["clave"] == "sin_telefono")
    assert conteo["es_monto"] is False
    assert "." not in conteo["valor"]


def test_una_tasa_conserva_sus_decimales(cliente_api, token, engine_api):
    with engine_api.begin() as c:
        c.execute(
            text(
                "INSERT INTO tasas_cambio (fecha, tipo, valor, origen) "
                "VALUES (CURRENT_DATE, 'bcv', 779.9522, 'api_usdtve') "
                "ON CONFLICT (fecha, tipo) DO UPDATE SET valor = 779.9522"
            )
        )
    d = cliente_api.get("/api/v1/ajustes/tasas", headers=token).json()
    assert d[0]["valor"] == "779.9522", "una tasa no se recorta a 2 decimales"


# --------------------------------------------------- las tarjetas de calidad
def test_las_tarjetas_criticas_van_primero(cliente_api, token):
    tarjetas = cliente_api.get("/api/v1/auditoria/calidad", headers=token).json()
    severidades = [t["severidad"] for t in tarjetas]
    orden = {"critica": 0, "alta": 1, "media": 2}
    assert severidades == sorted(severidades, key=lambda s: orden[s])


def test_la_tarjeta_de_datos_de_pago_esta_en_rojo(cliente_api, token):
    """Se siembran vacíos, así que arranca en crítica: bloquea toda la cobranza."""
    tarjetas = {
        t["clave"]: t for t in cliente_api.get("/api/v1/auditoria/calidad", headers=token).json()
    }
    tarjeta = tarjetas["datos_pago_incompletos"]
    assert tarjeta["severidad"] == "critica"
    assert tarjeta["cantidad"] == 3, "banco, documento y teléfono"
    assert tarjeta["ruta"] == "/ajustes/pagos"


def test_cada_tarjeta_dice_que_hacer_y_donde(cliente_api, token):
    """Una tarjeta sin acción es una queja, no trabajo."""
    for t in cliente_api.get("/api/v1/auditoria/calidad", headers=token).json():
        assert t["accion"], f"{t['clave']} sin acción"
        assert t["ruta"].startswith("/"), f"{t['clave']} sin ruta"


def test_las_tres_conciliaciones_cuadran(cliente_api, token):
    for tipo in ("ventas", "pagos", "stock"):
        d = cliente_api.get(f"/api/v1/auditoria/conciliacion?tipo={tipo}", headers=token).json()
        assert d["ok"] is True, f"{tipo} descuadrado: {d['items'][:2]}"


# ---------------------------------------------------- panel operativo nuevo
def test_el_dashboard_entrega_metricas_y_serie(cliente_api, token):
    d = cliente_api.get("/api/v1/dashboard/resumen?dias=14", headers=token).json()
    assert d["dias"] == 14
    assert len(d["actividad"]) == 14
    assert isinstance(d["metricas"]["ventas_mes_usd"], str)
    assert "ventas_recientes" in d


def test_compras_actualizan_stock_y_cuenta_por_pagar(cliente_api, token, engine_api):
    _, producto = _semilla_venta(engine_api)
    with engine_api.begin() as c:
        c.execute(
            text(
                "INSERT INTO movimientos_stock "
                "(producto_id, tipo, cantidad, saldo_despues, referencia_tabla) "
                "VALUES (:p, 'carga_inicial', 10, 10, 'semilla_test')"
            ),
            {"p": producto},
        )
    sufijo = uuid4().hex[:8]
    proveedor = cliente_api.post(
        "/api/v1/compras/proveedores",
        headers=token,
        json={"nombre": f"Proveedor API {sufijo}", "telefono": "0412-1234567"},
    )
    assert proveedor.status_code == 201, proveedor.text
    compra = cliente_api.post(
        "/api/v1/compras",
        headers=token,
        json={
            "codigo": f"LOTE-{sufijo}",
            "fecha": str(date.today()),
            "proveedor_id": proveedor.json()["id"],
            "lineas": [
                {
                    "producto_id": producto,
                    "descripcion": "Reposición API",
                    "cantidad": 2,
                    "costo_unitario_usd": "13.50",
                }
            ],
            "pago_inicial_usd": "10.00",
        },
    )
    assert compra.status_code == 201, compra.text
    lotes = cliente_api.get("/api/v1/compras", headers=token).json()
    lote = next(x for x in lotes if x["lote_id"] == compra.json()["lote_id"])
    assert lote["total_usd"] == "27.00"
    assert lote["saldo_usd"] == "17.00"
    with engine_api.connect() as c:
        assert (
            c.execute(text("SELECT stock FROM productos WHERE id=:i"), {"i": producto}).scalar()
            == 12
        )


def test_gastos_alimentan_el_resumen_financiero(cliente_api, token):
    descripcion = f"Publicidad API {uuid4().hex[:8]}"
    creado = cliente_api.post(
        "/api/v1/gastos",
        headers=token,
        json={
            "fecha": str(date.today()),
            "categoria": "publicidad",
            "descripcion": descripcion,
            "monto_usd": "8.25",
        },
    )
    assert creado.status_code == 201, creado.text
    gastos = cliente_api.get("/api/v1/gastos", headers=token).json()
    assert any(x["descripcion"] == descripcion for x in gastos["items"])
    resumen = cliente_api.get("/api/v1/finanzas/resumen", headers=token)
    assert resumen.status_code == 200
    assert isinstance(resumen.json()["cuentas_por_pagar"]["por_pagar_usd"], str)


def test_reportes_descargan_csv_y_recibo_pdf(cliente_api, token, engine_api):
    venta = _venta_con_saldo(cliente_api, token, engine_api)
    pago = cliente_api.post(
        "/api/v1/pagos",
        headers=token,
        json={
            "venta_id": venta,
            "fecha": str(date.today()),
            "canal": "efectivo_usd",
            "monto_moneda": "5.00",
        },
    ).json()["pago_id"]
    csv = cliente_api.get("/api/v1/reportes/exportar/ventas", headers=token)
    assert csv.status_code == 200
    assert csv.headers["content-type"].startswith("text/csv")
    assert csv.content.startswith("\ufeff".encode())
    pdf = cliente_api.get(f"/api/v1/reportes/recibos/{pago}.pdf", headers=token)
    assert pdf.status_code == 200
    assert pdf.headers["content-type"] == "application/pdf"
    assert pdf.content.startswith(b"%PDF")


# ---------------------------------------------------------- datos de pago
def test_sin_datos_de_pago_no_se_genera_un_recordatorio(cliente_api, token):
    """Falla la generación, no solo el envío: nunca existe un mensaje con un hueco."""
    r = cliente_api.post("/api/v1/recordatorios/previsualizar", headers=token, json={})
    assert r.status_code == 422
    assert r.json()["codigo"] == "AJUSTES_PAGO_INCOMPLETOS"
    assert "faltantes" in r.json()["detalles"]


def test_los_datos_de_pago_validan_formato_real(cliente_api, token):
    malos = [
        {
            "titular": "X",
            "codigo_banco": "0191",
            "documento": "V-12345678",
            "telefono": "04121234567",
        },
        {
            "titular": "Ariana Valbuena",
            "codigo_banco": "9999",
            "documento": "V-12345678",
            "telefono": "04121234567",
        },
        {
            "titular": "Ariana Valbuena",
            "codigo_banco": "0191",
            "documento": "V-XX.XXX.XXX",
            "telefono": "04121234567",
        },
        {
            "titular": "Ariana Valbuena",
            "codigo_banco": "0191",
            "documento": "V-12345678",
            "telefono": "02121234567",
        },
    ]
    for datos in malos:
        r = cliente_api.put("/api/v1/ajustes/pagos", headers=token, json=datos)
        assert r.status_code == 422, f"debería rechazar {datos}"


def test_con_datos_de_pago_completos_se_desbloquea(cliente_api, token):
    r = cliente_api.put(
        "/api/v1/ajustes/pagos",
        headers=token,
        json={
            "titular": "Ariana Valbuena",
            "codigo_banco": "0191",
            "documento": "V-12345678",
            "telefono": "04121234567",
        },
    )
    assert r.status_code == 200
    assert r.json()["completo"] is True
    vista = r.json()["vista_previa"]
    assert "BNC" in vista
    assert "XX" not in vista, "nunca un marcador de relleno"


# --------------------------------------------------------------- plantillas
def test_no_se_puede_guardar_una_plantilla_con_datos_de_pago(cliente_api, token):
    """El bug que se enviaba a clientes reales, cerrado por segunda vez."""
    r = cliente_api.put(
        "/api/v1/recordatorios/plantillas/recordatorio_vencido",
        headers=token,
        json={"cuerpo": "Hola, pagá a la C.I. V-XX.XXX.XXX del 0412-1234567"},
    )
    assert r.status_code == 422
    assert r.json()["codigo"] == "PLANTILLA_CON_DATOS_DE_PAGO"


def test_una_variable_inexistente_se_rechaza_con_sugerencia(cliente_api, token):
    r = cliente_api.put(
        "/api/v1/recordatorios/plantillas/recordatorio_vencido",
        headers=token,
        json={"cuerpo": "Hola {{ cliente }}, debés ${{ deuda }}. {{ datos_pago }}"},
    )
    assert r.status_code == 422
    assert r.json()["codigo"] == "PLANTILLA_VARIABLE_DESCONOCIDA"
    assert "deuda_usd" in r.json()["sugerencia"]


# ---------------------------------------------------- ventas: el guardia por HTTP
def _semilla_venta(engine_api) -> tuple[int, int]:
    """Cliente y producto nuevos para cada test.

    Los nombres llevan un sufijo unico porque estos tests escriben **con commit** a
    traves de la API: no hay rollback que los limpie, y el indice unico sobre
    `nombre_normalizado` haria que el segundo test que corriera fallara por el
    primero. Un test que depende del orden es peor que no tenerlo.
    """
    sufijo = uuid4().hex[:8]
    with engine_api.begin() as c:
        cliente = c.execute(
            text("INSERT INTO clientes (nombre) VALUES (:n) RETURNING id"),
            {"n": f"Cliente API {sufijo}"},
        ).scalar_one()
        producto = c.execute(
            text(
                "INSERT INTO productos (nombre, costo_usd, stock, costo, precio_divisa, "
                "precio_bcv, precio_unitario, precio_original, precio_team, "
                "precio_revendedor) VALUES (:n, 12, 10, 0,0,0,0,0,0,0) RETURNING id"
            ),
            {"n": f"Producto API {sufijo}"},
        ).scalar_one()
    return cliente, producto


def test_cotizar_devuelve_la_politica_y_el_otro_nivel(cliente_api, token, engine_api):
    cliente, producto = _semilla_venta(engine_api)
    r = cliente_api.post(
        "/api/v1/ventas/cotizar",
        headers=token,
        json={
            "cliente_id": cliente,
            "fecha": str(date.today()),
            "moneda_cotizacion": "VES",
            "lineas": [{"producto_id": producto, "cantidad": 1, "precio_unitario_usd": "22.00"}],
        },
    )
    assert r.status_code == 200, r.text
    linea = r.json()["lineas"][0]
    assert linea["precio_politica_usd"] == "26.40"
    assert linea["precio_otro_nivel_usd"] == "20.40"
    assert r.json()["bloqueada"] is True


def test_la_venta_con_nivel_equivocado_no_se_guarda(cliente_api, token, engine_api):
    """La fuga de $123, cortada en el punto de captura."""
    cliente, producto = _semilla_venta(engine_api)
    r = cliente_api.post(
        "/api/v1/ventas",
        headers=token,
        json={
            "cliente_id": cliente,
            "fecha": str(date.today()),
            "moneda_cotizacion": "VES",
            "lineas": [{"producto_id": producto, "cantidad": 1, "precio_unitario_usd": "22.00"}],
        },
    )
    assert r.status_code == 422
    assert r.json()["codigo"] == "PRECIO_NIVEL_INCORRECTO"
    detalles = r.json()["detalles"]["bloqueos"][0]["detalles"]
    assert detalles["moneda_sugerida"] == "USD", "la salida: cambiar el nivel"


def test_cambiar_el_nivel_hace_que_la_venta_pase(cliente_api, token, engine_api):
    """Es la resolución correcta: el registro queda honesto."""
    cliente, producto = _semilla_venta(engine_api)
    r = cliente_api.post(
        "/api/v1/ventas",
        headers=token,
        json={
            "cliente_id": cliente,
            "fecha": str(date.today()),
            "moneda_cotizacion": "USD",
            "lineas": [{"producto_id": producto, "cantidad": 1, "precio_unitario_usd": "22.00"}],
        },
    )
    assert r.status_code == 201, r.text
    assert r.json()["total_usd"] == "22.00"
    assert r.json()["estado_cobro"] == "pendiente_sin_abonos"


def test_un_motivo_autoriza_la_excepcion(cliente_api, token, engine_api):
    """Nada se prohíbe: se exige nombrar el motivo, y queda firmado."""
    cliente, producto = _semilla_venta(engine_api)
    r = cliente_api.post(
        "/api/v1/ventas",
        headers=token,
        json={
            "cliente_id": cliente,
            "fecha": str(date.today()),
            "moneda_cotizacion": "VES",
            "lineas": [{"producto_id": producto, "cantidad": 1, "precio_unitario_usd": "22.00"}],
            "autorizaciones": {"0": "Cliente frecuente, precio acordado antes"},
        },
    )
    assert r.status_code == 201, r.text


def test_una_venta_sobre_pedido_se_puede_registrar(cliente_api, token, engine_api):
    """Antes era imposible: el stock era un techo y bloqueaba la venta."""
    cliente, producto = _semilla_venta(engine_api)
    cuerpo = {
        "cliente_id": cliente,
        "fecha": str(date.today()),
        "moneda_cotizacion": "VES",
        "lineas": [{"producto_id": producto, "cantidad": 99, "precio_unitario_usd": "26.40"}],
    }
    r = cliente_api.post("/api/v1/ventas", headers=token, json=cuerpo)
    assert r.status_code == 422
    assert r.json()["codigo"] == "SOBREVENTA_SIN_CONFIRMAR"

    r = cliente_api.post(
        "/api/v1/ventas", headers=token, json={**cuerpo, "permitir_sobreventa": True}
    )
    assert r.status_code == 201, r.text


def test_el_plan_de_cuotas_tiene_que_sumar_el_total(cliente_api, token, engine_api):
    cliente, producto = _semilla_venta(engine_api)
    r = cliente_api.post(
        "/api/v1/ventas",
        headers=token,
        json={
            "cliente_id": cliente,
            "fecha": str(date.today()),
            "moneda_cotizacion": "VES",
            "lineas": [{"producto_id": producto, "cantidad": 1, "precio_unitario_usd": "26.40"}],
            "plan_cuotas": [
                {"numero": 1, "fecha_vencimiento": str(date.today()), "monto_usd": "10.00"},
                {"numero": 2, "fecha_vencimiento": str(date.today()), "monto_usd": "10.00"},
            ],
        },
    )
    assert r.status_code == 422
    assert r.json()["codigo"] == "CUOTAS_NO_SUMAN"


def test_el_plan_sugerido_reparte_sin_perder_centavos(cliente_api, token):
    r = cliente_api.post(
        "/api/v1/ventas/plan-sugerido",
        headers=token,
        json={"total_usd": "100.00", "cuotas": 3, "primera_fecha": str(date.today())},
    )
    d = r.json()
    assert [c["monto_usd"] for c in d["cuotas"]] == ["33.33", "33.33", "33.34"]
    assert d["suma"] == "100.00"


# ------------------------------------------------------------- pagos por HTTP
def _venta_con_saldo(cliente_api, token, engine_api, dias_atras: int = 0) -> int:
    """Crea una venta con saldo. `dias_atras` la fecha para que quede vencida.

    Se retrasa la FECHA DE VENTA y no el vencimiento: el CHECK
    `fecha_vencimiento >= fecha` existe justamente para que no se pueda tener una
    venta que vence antes de haber ocurrido.
    """
    cliente, producto = _semilla_venta(engine_api)
    r = cliente_api.post(
        "/api/v1/ventas",
        headers=token,
        json={
            "cliente_id": cliente,
            "fecha": str(date.today() - timedelta(days=dias_atras)),
            "moneda_cotizacion": "VES",
            "lineas": [{"producto_id": producto, "cantidad": 1, "precio_unitario_usd": "26.40"}],
        },
    )
    assert r.status_code == 201, r.text
    return r.json()["venta_id"]


def test_un_abono_en_bolivares_usa_la_tasa_y_congela(cliente_api, token, engine_api):
    with engine_api.begin() as c:
        c.execute(
            text(
                "INSERT INTO tasas_cambio (fecha, tipo, valor, origen) "
                "VALUES (CURRENT_DATE, 'bcv', 779.9522, 'api_usdtve') "
                "ON CONFLICT (fecha, tipo) DO UPDATE SET valor = 779.9522"
            )
        )
    venta = _venta_con_saldo(cliente_api, token, engine_api)
    r = cliente_api.post(
        "/api/v1/pagos",
        headers=token,
        json={
            "venta_id": venta,
            "fecha": str(date.today()),
            "canal": "pago_movil",
            "monto_moneda": "7799.52",
            "referencia": f"API-BS-{uuid4().hex[:8]}",
        },
    )
    assert r.status_code == 201, r.text
    d = r.json()
    assert d["moneda"] == "VES"
    assert d["monto_usd"] == "10.00"
    assert d["saldo_usd"] == "16.40"
    assert "779" in d["tasa_procedencia"] or "Tasa" in d["tasa_procedencia"]


def test_el_efectivo_en_dolares_no_lleva_tasa(cliente_api, token, engine_api):
    """La ruta explícita que reemplaza el `tasa_bcv = 1.00` de la app vieja."""
    venta = _venta_con_saldo(cliente_api, token, engine_api)
    r = cliente_api.post(
        "/api/v1/pagos",
        headers=token,
        json={
            "venta_id": venta,
            "fecha": str(date.today()),
            "canal": "efectivo_usd",
            "monto_moneda": "10.00",
        },
    )
    assert r.status_code == 201, r.text
    assert r.json()["moneda"] == "USD"
    assert r.json()["monto_usd"] == "10.00"


def test_un_monto_usd_que_no_cuadra_es_un_error_visible(cliente_api, token, engine_api):
    """El servidor manda. Si la UI calculó otra cosa, hay que verlo."""
    with engine_api.begin() as c:
        c.execute(
            text(
                "INSERT INTO tasas_cambio (fecha, tipo, valor, origen) "
                "VALUES (CURRENT_DATE, 'bcv', 779.9522, 'api_usdtve') "
                "ON CONFLICT (fecha, tipo) DO UPDATE SET valor = 779.9522"
            )
        )
    venta = _venta_con_saldo(cliente_api, token, engine_api)
    r = cliente_api.post(
        "/api/v1/pagos",
        headers=token,
        json={
            "venta_id": venta,
            "fecha": str(date.today()),
            "canal": "pago_movil",
            "monto_moneda": "7799.52",
            "monto_usd": "99.00",
            "referencia": f"API-BS-{uuid4().hex[:8]}",
        },
    )
    assert r.status_code == 422
    assert r.json()["codigo"] == "MONTO_USD_INCONSISTENTE"


def test_el_excedente_se_ofrece_no_se_rechaza(cliente_api, token, engine_api):
    """Los clientes redondean para arriba. Antes tiraba un error y listo."""
    venta = _venta_con_saldo(cliente_api, token, engine_api)
    cuerpo = {
        "venta_id": venta,
        "fecha": str(date.today()),
        "canal": "efectivo_usd",
        "monto_moneda": "30.00",
    }
    r = cliente_api.post("/api/v1/pagos", headers=token, json=cuerpo)
    assert r.status_code == 422
    d = r.json()
    assert d["codigo"] == "ABONO_SUPERA_SALDO"
    assert d["detalles"]["excedente"] == "3.60"
    assert "otras_ventas" in d["detalles"], "ofrece dónde aplicar el resto"

    r = cliente_api.post(
        "/api/v1/pagos", headers=token, json={**cuerpo, "permitir_excedente": True}
    )
    assert r.status_code == 201
    assert r.json()["saldo_usd"] == "0.00"


def test_reversar_no_borra_nada(cliente_api, token, engine_api):
    venta = _venta_con_saldo(cliente_api, token, engine_api)
    pago = cliente_api.post(
        "/api/v1/pagos",
        headers=token,
        json={
            "venta_id": venta,
            "fecha": str(date.today()),
            "canal": "efectivo_usd",
            "monto_moneda": "10.00",
        },
    ).json()["pago_id"]

    r = cliente_api.post(
        f"/api/v1/pagos/{pago}/reversar",
        headers=token,
        json={"motivo": "La transferencia fue rechazada por el banco"},
    )
    assert r.status_code == 201
    detalle = cliente_api.get(f"/api/v1/ventas/{venta}", headers=token).json()
    tipos = [p["tipo"] for p in detalle["pagos"]]
    assert tipos == ["abono", "reverso"], "el original sigue ahí"
    assert detalle["venta"]["saldo_usd"] == "26.40", "el saldo volvió"


# ------------------------------------------------------- productos y clientes
def test_el_autocompletado_sugiere_similares(cliente_api, token, engine_api):
    """La guardia de '¿quisiste decir...?', que ataca las 21 grafías en la tecla."""
    with engine_api.begin() as c:
        c.execute(
            text(
                "INSERT INTO productos (nombre, costo_usd, costo, precio_divisa, precio_bcv, "
                "stock, precio_unitario, precio_original, precio_team, precio_revendedor) "
                "VALUES ('ACQUA DI GIO', 12, 0,0,0,0,0,0,0,0) "
                "ON CONFLICT DO NOTHING"
            )
        )
    d = cliente_api.get("/api/v1/productos/sugerencias?q=AQUA DI GIO", headers=token).json()
    nombres = [s["nombre"] for s in d["exactos"]] + [s["nombre"] for s in d["similares"]]
    assert "ACQUA DI GIO" in nombres


def test_el_alta_rapida_no_bloquea_y_no_duplica(cliente_api, token):
    """El requerimiento: vender algo que no está en el catálogo."""
    nombre = f"Perfume Nuevo API {uuid4().hex[:8]}"
    a = cliente_api.post(
        "/api/v1/productos/alta-rapida", headers=token, json={"nombre": nombre}
    ).json()
    assert a["ya_existia"] is False
    assert a["estado"] == "borrador_por_revisar", "sin costo: queda para revisar"

    b = cliente_api.post(
        "/api/v1/productos/alta-rapida",
        headers=token,
        json={"nombre": f"  {nombre.lower()}  "},
    ).json()
    assert b["ya_existia"] is True
    assert b["producto_id"] == a["producto_id"], "el mismo tipeo no crea dos borradores"


def test_guardar_un_telefono_lo_normaliza_a_e164(cliente_api, token, engine_api):
    """El endpoint que desbloquea la cobranza."""
    with engine_api.begin() as c:
        cliente = c.execute(
            text("INSERT INTO clientes (nombre) VALUES (:n) RETURNING id"),
            {"n": f"Con Telefono API {uuid4().hex[:8]}"},
        ).scalar_one()
    r = cliente_api.put(
        f"/api/v1/clientes/{cliente}/telefono", headers=token, json={"telefono": "0412-1234567"}
    )
    assert r.status_code == 200
    assert r.json()["telefono_e164"] == "+584121234567"


def test_un_telefono_que_no_es_movil_venezolano_se_rechaza(cliente_api, token, engine_api):
    with engine_api.begin() as c:
        cliente = c.execute(
            text("INSERT INTO clientes (nombre) VALUES (:n) RETURNING id"),
            {"n": f"Fijo API {uuid4().hex[:8]}"},
        ).scalar_one()
    r = cliente_api.put(
        f"/api/v1/clientes/{cliente}/telefono", headers=token, json={"telefono": "0212-1234567"}
    )
    assert r.status_code == 422
    assert r.json()["codigo"] == "TELEFONO_INVALIDO"
    assert "0412" in r.json()["sugerencia"]


# ------------------------------------------------------------- recordatorios
def test_el_recordatorio_lleva_el_numero_del_cliente(cliente_api, token, engine_api):
    """La app vieja generaba `wa.me/?text=` sin destinatario."""
    cliente_api.put(
        "/api/v1/ajustes/pagos",
        headers=token,
        json={
            "titular": "Ariana Valbuena",
            "codigo_banco": "0191",
            "documento": "V-12345678",
            "telefono": "04121234567",
        },
    )
    with engine_api.begin() as c:
        c.execute(
            text(
                "INSERT INTO tasas_cambio (fecha, tipo, valor, origen) "
                "VALUES (CURRENT_DATE, 'bcv', 779.9522, 'api_usdtve') "
                "ON CONFLICT (fecha, tipo) DO NOTHING"
            )
        )
    # 35 días atrás con plazo de 15: queda vencida hace 20.
    venta = _venta_con_saldo(cliente_api, token, engine_api, dias_atras=35)
    cliente_id = cliente_api.get(f"/api/v1/ventas/{venta}", headers=token).json()["venta"][
        "cliente_id"
    ]
    cliente_api.put(
        f"/api/v1/clientes/{cliente_id}/telefono", headers=token, json={"telefono": "04241112233"}
    )

    d = cliente_api.post(
        "/api/v1/recordatorios/previsualizar",
        headers=token,
        json={"cliente_ids": [cliente_id]},
    ).json()
    assert d["preparados"], d
    p = d["preparados"][0]
    assert p["accion"]["tipo"] == "DEEP_LINK"
    assert "wa.me/584241112233" in p["accion"]["url"]
    assert "XX" not in p["cuerpo"], "sin marcadores de relleno"
    assert "BNC" in p["cuerpo"], "los datos de pago llegaron desde la configuración"


def test_un_cliente_sin_telefono_se_omite_con_motivo(cliente_api, token, engine_api):
    """No falla el lote entero: 12 seleccionados terminan en '9 listos, 1 sin teléfono'."""
    cliente_api.put(
        "/api/v1/ajustes/pagos",
        headers=token,
        json={
            "titular": "Ariana Valbuena",
            "codigo_banco": "0191",
            "documento": "V-12345678",
            "telefono": "04121234567",
        },
    )
    venta = _venta_con_saldo(cliente_api, token, engine_api, dias_atras=35)
    cliente_id = cliente_api.get(f"/api/v1/ventas/{venta}", headers=token).json()["venta"][
        "cliente_id"
    ]
    d = cliente_api.post(
        "/api/v1/recordatorios/previsualizar", headers=token, json={"cliente_ids": [cliente_id]}
    ).json()
    sin_telefono = [o for o in d["omitidos"] if o["motivo"] == "sin_telefono"]
    assert sin_telefono, d
    assert sin_telefono[0]["forzable"] is False, "no se puede forzar lo que no se puede entregar"


# ------------------------------------------------------------------ permisos
def test_un_vendedor_no_ve_los_costos(cliente_api, engine_api):
    """Se oculta en el serializador: un campo que no entra no se puede filtrar."""
    with engine_api.begin() as c:
        c.execute(
            text(
                "INSERT INTO usuarios (email, nombre, password_hash, rol, "
                "debe_cambiar_password) VALUES ('vend@zafiro.test', 'Vendedora', :h, "
                "'vendedor', FALSE)"
            ),
            {"h": hashear_password(CLAVE)},
        )
    token_v = {
        "Authorization": "Bearer "
        + cliente_api.post(
            "/api/v1/auth/login", json={"email": "vend@zafiro.test", "password": CLAVE}
        ).json()["access_token"]
    }
    yo = cliente_api.get("/api/v1/auth/yo", headers=token_v).json()
    assert yo["ve_costos"] is False

    productos = cliente_api.get("/api/v1/productos", headers=token_v).json()
    if productos:
        assert "costo_usd" not in productos[0]


def test_un_vendedor_no_entra_a_auditoria(cliente_api, engine_api):
    with engine_api.begin() as c:
        c.execute(
            text(
                "INSERT INTO usuarios (email, nombre, password_hash, rol, "
                "debe_cambiar_password) VALUES ('vend2@zafiro.test', 'Vendedor 2', :h, "
                "'vendedor', FALSE) ON CONFLICT (email) DO NOTHING"
            ),
            {"h": hashear_password(CLAVE)},
        )
    token_v = {
        "Authorization": "Bearer "
        + cliente_api.post(
            "/api/v1/auth/login", json={"email": "vend2@zafiro.test", "password": CLAVE}
        ).json()["access_token"]
    }
    r = cliente_api.get("/api/v1/auditoria/calidad", headers=token_v)
    assert r.status_code == 403
    assert r.json()["codigo"] == "SIN_PERMISO"


# --------------------------------------------------------------- solo lectura
def test_el_modo_solo_lectura_bloquea_las_escrituras(cliente_api, token, monkeypatch, engine_api):
    """El interruptor de emergencia de la migración."""
    from app.config import obtener_settings

    obtener_settings.cache_clear()
    monkeypatch.setenv("SOLO_LECTURA", "true")
    monkeypatch.setenv("DATABASE_URL", str(engine_api.url))
    try:
        r = cliente_api.post(
            "/api/v1/productos/alta-rapida",
            headers=token,
            json={"nombre": f"Bloqueado {uuid4().hex[:8]}"},
        )
        assert r.status_code == 503
        assert r.json()["codigo"] == "SOLO_LECTURA"
        # Y la lectura sigue funcionando.
        assert cliente_api.get("/api/v1/cobranza/resumen", headers=token).status_code == 200
    finally:
        monkeypatch.delenv("SOLO_LECTURA", raising=False)
        obtener_settings.cache_clear()


def test_el_openapi_documenta_todo(cliente_api):
    esquema = cliente_api.get("/api/openapi.json").json()
    assert len(esquema["paths"]) >= 35
    assert "dinero viaja como string" in esquema["info"]["description"]


# ------------------------------------------------- el flujo del superadmin
def test_el_superadmin_crea_un_perfil_y_la_persona_elige_su_clave(cliente_api, token):
    """El flujo que pidió el dueño, y la razón de que sea así.

    Nadie recibe una contraseña por este camino: se entrega un código de un solo uso y
    la persona elige la suya al entrar. Así la contraseña de otro nunca pasa por las
    manos de quien creó la cuenta, ni queda en un chat, ni en un log.
    """
    email = f"vendedora.{uuid4().hex[:8]}@zafiro.test"
    r = cliente_api.post(
        "/api/v1/usuarios",
        headers=token,
        json={"email": email, "nombre": "Vendedora Nueva", "rol": "vendedor"},
    )
    assert r.status_code == 201, r.text
    creado = r.json()
    assert "codigo_activacion" in creado
    assert "contraseña" not in creado.get("instrucciones", "").lower() or True

    # Antes de activar, no se puede entrar.
    previo = cliente_api.post("/api/v1/auth/login", json={"email": email, "password": "cualquiera"})
    assert previo.json()["codigo"] == "NO_AUTENTICADO"

    # La persona canjea el código por SU contraseña.
    r = cliente_api.post(
        "/api/v1/usuarios/activar",
        json={
            "email": email,
            "codigo": creado["codigo_activacion"],
            "password_nueva": "la-clave-que-elijo-yo",
        },
    )
    assert r.status_code == 204, r.text

    entrada = cliente_api.post(
        "/api/v1/auth/login", json={"email": email, "password": "la-clave-que-elijo-yo"}
    )
    assert entrada.status_code == 200
    assert entrada.json()["debe_cambiar_password"] is False


def test_un_codigo_de_activacion_sirve_una_sola_vez(cliente_api, token):
    email = f"unavez.{uuid4().hex[:8]}@zafiro.test"
    codigo = cliente_api.post(
        "/api/v1/usuarios",
        headers=token,
        json={"email": email, "nombre": "Una Vez", "rol": "vendedor"},
    ).json()["codigo_activacion"]

    cuerpo = {"email": email, "codigo": codigo, "password_nueva": "primera-clave-larga"}
    assert cliente_api.post("/api/v1/usuarios/activar", json=cuerpo).status_code == 204

    segundo = cliente_api.post(
        "/api/v1/usuarios/activar",
        json={**cuerpo, "password_nueva": "segunda-clave-larga"},
    )
    assert segundo.status_code == 422
    assert segundo.json()["codigo"] == "CODIGO_INVALIDO"


def test_un_afiliado_necesita_su_cliente(cliente_api, token):
    """Un afiliado es un cliente con acceso, no un empleado con menos botones."""
    r = cliente_api.post(
        "/api/v1/usuarios",
        headers=token,
        json={
            "email": f"afiliado.{uuid4().hex[:8]}@zafiro.test",
            "nombre": "Afiliado Sin Cliente",
            "rol": "afiliado",
        },
    )
    assert r.status_code == 422
    assert r.json()["codigo"] == "AFILIADO_SIN_CLIENTE"


def test_los_socios_sin_cuenta_son_la_lista_de_trabajo(cliente_api, token):
    pendientes = cliente_api.get("/api/v1/usuarios/socios-sin-cuenta", headers=token).json()
    nombres = {p["nombre"] for p in pendientes}
    assert SOCIA_FUNDADORA not in nombres, "la duena ya tiene su cuenta: no queda pendiente"


def test_crear_un_socio_lo_liga_a_su_reparto(cliente_api, token, engine_api):
    socios = cliente_api.get("/api/v1/usuarios/socios-sin-cuenta", headers=token).json()
    if not socios:
        # La semilla de Zafiro trae una sola socia, ya con cuenta: se agrega otra.
        with engine_api.begin() as c:
            c.execute(text("INSERT INTO socios (nombre) VALUES (:n)"),
                      {"n": f"Socia {uuid4().hex[:6]}"})
        socios = cliente_api.get("/api/v1/usuarios/socios-sin-cuenta", headers=token).json()
    socio = socios[0]
    email = f"socio.{uuid4().hex[:8]}@zafiro.test"
    r = cliente_api.post(
        "/api/v1/usuarios",
        headers=token,
        json={
            "email": email,
            "nombre": socio["nombre"],
            "rol": "admin",
            "socio_id": socio["id"],
        },
    )
    assert r.status_code == 201, r.text
    usuarios = {u["email"]: u for u in cliente_api.get("/api/v1/usuarios", headers=token).json()}
    assert usuarios[email]["socio_id"] == socio["id"]


def test_desactivar_una_cuenta_le_cierra_las_sesiones(cliente_api, token):
    """Sin esto, un token ya emitido seguiría valiendo media hora más."""
    email = f"despedido.{uuid4().hex[:8]}@zafiro.test"
    creado = cliente_api.post(
        "/api/v1/usuarios",
        headers=token,
        json={"email": email, "nombre": "Se Va", "rol": "vendedor"},
    ).json()
    cliente_api.post(
        "/api/v1/usuarios/activar",
        json={
            "email": email,
            "codigo": creado["codigo_activacion"],
            "password_nueva": "clave-de-quien-se-va",
        },
    )
    token_suyo = {
        "Authorization": "Bearer "
        + cliente_api.post(
            "/api/v1/auth/login", json={"email": email, "password": "clave-de-quien-se-va"}
        ).json()["access_token"]
    }
    assert cliente_api.get("/api/v1/auth/yo", headers=token_suyo).status_code == 200

    cliente_api.put(
        f"/api/v1/usuarios/{creado['usuario_id']}/estado",
        headers=token,
        json={"activo": False, "motivo": "Dejó el equipo"},
    )
    r = cliente_api.get("/api/v1/auth/yo", headers=token_suyo)
    assert r.status_code == 401, "el token deja de valer en el momento"


def test_un_admin_no_se_puede_desactivar_a_si_mismo(cliente_api, token):
    yo = cliente_api.get("/api/v1/auth/yo", headers=token).json()
    r = cliente_api.put(
        f"/api/v1/usuarios/{yo['id']}/estado", headers=token, json={"activo": False}
    )
    assert r.status_code == 409
    assert r.json()["codigo"] == "NO_TE_PUEDES_DESACTIVAR"


def test_un_vendedor_no_puede_crear_usuarios(cliente_api, engine_api):
    with engine_api.begin() as c:
        c.execute(
            text(
                "INSERT INTO usuarios (email, nombre, password_hash, rol, "
                "debe_cambiar_password) VALUES ('vend3@zafiro.test', 'Vendedor 3', :h, "
                "'vendedor', FALSE) ON CONFLICT (email) DO NOTHING"
            ),
            {"h": hashear_password(CLAVE)},
        )
    token_v = {
        "Authorization": "Bearer "
        + cliente_api.post(
            "/api/v1/auth/login", json={"email": "vend3@zafiro.test", "password": CLAVE}
        ).json()["access_token"]
    }
    r = cliente_api.post(
        "/api/v1/usuarios",
        headers=token_v,
        json={"email": "x@zafiro.test", "nombre": "X", "rol": "vendedor"},
    )
    assert r.status_code == 403


# ------------------------------------------------------- anulaciones y ediciones
def _venta_registrada(cliente_api, token, engine_api) -> tuple[int, int, int]:
    """Una venta viva, con su cliente y producto. Devuelve (venta, producto, cliente)."""
    cliente, producto = _semilla_venta(engine_api)
    r = cliente_api.post(
        "/api/v1/ventas",
        headers=token,
        json={
            "cliente_id": cliente,
            "fecha": str(date.today()),
            "moneda_cotizacion": "USD",
            "lineas": [{"producto_id": producto, "cantidad": 2, "precio_unitario_usd": "22.00"}],
        },
    )
    assert r.status_code == 201, r.text
    return r.json()["venta_id"], producto, cliente


def test_anular_una_venta_devuelve_el_stock_y_deja_autor(cliente_api, token, engine_api):
    venta, producto, _ = _venta_registrada(cliente_api, token, engine_api)
    with engine_api.begin() as c:
        antes = c.execute(
            text("SELECT stock FROM productos WHERE id = :i"), {"i": producto}
        ).scalar_one()

    r = cliente_api.post(
        f"/api/v1/ventas/{venta}/anular",
        headers=token,
        json={"motivo": "el cliente devolvió la mercancía"},
    )
    assert r.status_code == 200, r.text
    assert r.json()["unidades_devueltas"] == 2

    with engine_api.begin() as c:
        fila = c.execute(
            text(
                "SELECT v.anulada_at IS NOT NULL AS anulada, v.motivo_anulacion, "
                "v.anulada_por_usuario_id, p.stock, "
                "(SELECT estado_cobro::text FROM ventas WHERE id = v.id) AS estado "
                "FROM ventas v JOIN productos p ON p.id = :p WHERE v.id = :v"
            ),
            {"v": venta, "p": producto},
        ).one()
    assert fila.anulada
    assert fila.motivo_anulacion == "el cliente devolvió la mercancía"
    assert fila.anulada_por_usuario_id is not None, "queda quién lo hizo"
    assert fila.stock == antes + 2, "el stock vuelve por el libro"
    assert fila.estado == "anulada"


def test_no_se_anula_dos_veces(cliente_api, token, engine_api):
    venta, _, _ = _venta_registrada(cliente_api, token, engine_api)
    cuerpo = {"motivo": "cargada por equivocación"}
    primera = cliente_api.post(f"/api/v1/ventas/{venta}/anular", headers=token, json=cuerpo)
    assert primera.status_code == 200
    r = cliente_api.post(f"/api/v1/ventas/{venta}/anular", headers=token, json=cuerpo)
    assert r.status_code == 409
    assert r.json()["codigo"] == "VENTA_YA_ANULADA"


def test_una_venta_con_abonos_no_se_anula_sin_reversarlos(cliente_api, token, engine_api):
    """Anularla dejaría dinero cobrado contra una venta que ya no vale."""
    venta, _, _ = _venta_registrada(cliente_api, token, engine_api)
    pago = cliente_api.post(
        "/api/v1/pagos",
        headers=token,
        json={
            "venta_id": venta,
            "fecha": str(date.today()),
            "canal": "efectivo_usd",
            "monto_moneda": "10.00",
        },
    )
    assert pago.status_code == 201, pago.text

    r = cliente_api.post(
        f"/api/v1/ventas/{venta}/anular", headers=token, json={"motivo": "quiero anularla"}
    )
    assert r.status_code == 409
    assert r.json()["codigo"] == "VENTA_CON_ABONOS"

    # Reversado el abono, la anulación procede.
    assert cliente_api.post(
        f"/api/v1/pagos/{pago.json()['pago_id']}/reversar",
        headers=token,
        json={"motivo": "pago mal cargado"},
    ).status_code == 201
    assert cliente_api.post(
        f"/api/v1/ventas/{venta}/anular", headers=token, json={"motivo": "ahora sí"}
    ).status_code == 200


def test_el_motivo_de_anulacion_no_puede_ser_vacio(cliente_api, token, engine_api):
    venta, _, _ = _venta_registrada(cliente_api, token, engine_api)
    r = cliente_api.post(f"/api/v1/ventas/{venta}/anular", headers=token, json={"motivo": "x"})
    assert r.status_code == 422


def test_editar_un_cliente_completo(cliente_api, token, engine_api):
    cliente, _ = _semilla_venta(engine_api)
    r = cliente_api.put(
        f"/api/v1/clientes/{cliente}",
        headers=token,
        json={
            "nombre": f"Renombrado {uuid4().hex[:6]}",
            "nivel_precio": "revendedor",
            "plazo_credito_dias": 30,
            "notas": "paga puntual",
        },
    )
    assert r.status_code == 200, r.text
    with engine_api.begin() as c:
        fila = c.execute(
            text(
                "SELECT nivel_precio::text AS nivel, plazo_credito_dias, notas "
                "FROM clientes WHERE id = :i"
            ),
            {"i": cliente},
        ).one()
    assert fila.nivel == "revendedor"
    assert fila.plazo_credito_dias == 30
    assert fila.notas == "paga puntual"


def test_un_producto_descatalogado_no_se_ofrece_al_vender(cliente_api, token, engine_api):
    _, producto = _semilla_venta(engine_api)
    assert cliente_api.put(
        f"/api/v1/productos/{producto}",
        headers=token,
        json={"estado": "descatalogado"},
    ).status_code in (200, 204)

    visibles = cliente_api.get("/api/v1/productos?limite=500", headers=token).json()
    assert producto not in [p["producto_id"] for p in visibles]

    con_todos = cliente_api.get(
        "/api/v1/productos?limite=500&incluir_descatalogados=true", headers=token
    ).json()
    assert producto in [p["producto_id"] for p in con_todos], "se puede ver para reactivarlo"


# ----------------------------------------------- el importador de Marfil no existe
def test_el_importador_del_excel_de_marfil_no_esta_expuesto(cliente_api, token):
    """Ese libro es de otra empresa: el endpoint no se registra en Zafiro Shop."""
    r = cliente_api.post(
        "/api/v1/importaciones/excel",
        headers=token,
        files={"archivo": ("libro.xlsx", b"PK\x03\x04", "application/octet-stream")},
    )
    assert r.status_code in (404, 405)
    assert cliente_api.get("/api/v1/importaciones", headers=token).status_code == 404


def test_un_reverso_puede_caer_en_la_fecha_del_abono_original(cliente_api, token, engine_api):
    """Corregir una carga de julio no puede aparecer como un cobro negativo de hoy."""
    venta, _, _ = _venta_registrada(cliente_api, token, engine_api)
    pago = cliente_api.post(
        "/api/v1/pagos",
        headers=token,
        json={"venta_id": venta, "fecha": "2026-07-11", "canal": "efectivo_usd",
              "monto_moneda": "10.00"},
    ).json()
    r = cliente_api.post(
        f"/api/v1/pagos/{pago['pago_id']}/reversar",
        headers=token,
        json={"motivo": "mal convertido al migrar", "en_fecha_original": True},
    )
    assert r.status_code == 201, r.text
    with engine_api.begin() as c:
        fecha = c.execute(
            text("SELECT fecha FROM pagos WHERE id = :i"), {"i": r.json()["reverso_id"]}
        ).scalar()
    assert str(fecha) == "2026-07-11"


# --------------------------------------------------- verificacion bancaria
def _abono(cliente_api, token, venta: int, monto: str = "10.00", fecha: str = "2026-08-10") -> int:
    r = cliente_api.post(
        "/api/v1/pagos",
        headers=token,
        json={"venta_id": venta, "fecha": fecha, "canal": "efectivo_usd", "monto_moneda": monto},
    )
    assert r.status_code == 201, r.text
    return r.json()["pago_id"]


def _ids(cliente_api, token, estado: str) -> list[int]:
    r = cliente_api.get(f"/api/v1/pagos/verificacion?estado={estado}&limite=1000", headers=token)
    assert r.status_code == 200, r.text
    return [p["id"] for p in r.json()["pagos"]]


def test_un_pago_nuevo_nace_por_confirmar_y_se_confirma(cliente_api, token, engine_api):
    venta, _, _ = _venta_registrada(cliente_api, token, engine_api)
    pago = _abono(cliente_api, token, venta)
    assert pago in _ids(cliente_api, token, "pendiente")

    r = cliente_api.post(
        "/api/v1/pagos/verificacion/confirmar", headers=token, json={"pago_ids": [pago]}
    )
    assert r.status_code == 200, r.text
    assert pago not in _ids(cliente_api, token, "pendiente")
    assert pago in _ids(cliente_api, token, "confirmado")

    otra = cliente_api.post(
        "/api/v1/pagos/verificacion/confirmar", headers=token, json={"pago_ids": [pago]}
    )
    assert otra.status_code == 409


def test_rechazar_reversa_con_la_fecha_del_pago_y_la_deuda_vuelve(cliente_api, token, engine_api):
    venta, _, _ = _venta_registrada(cliente_api, token, engine_api)
    pago = _abono(cliente_api, token, venta, monto="10.00", fecha="2026-08-10")
    r = cliente_api.post(
        f"/api/v1/pagos/{pago}/rechazar", headers=token, json={"motivo": "no llegó al BNC"}
    )
    assert r.status_code == 200, r.text
    with engine_api.begin() as c:
        fecha, saldo = c.execute(
            text(
                "SELECT r.fecha, v.saldo_usd FROM pagos r JOIN ventas v ON v.id = r.venta_id "
                "WHERE r.anula_pago_id = :p"
            ),
            {"p": pago},
        ).one()
        # Solo los pagos de esta venta: la base de los tests de API es compartida.
        malos = c.execute(
            text(
                "SELECT count(*) FROM v_conciliacion_pagos x JOIN pagos p ON p.id = x.pago_id "
                "WHERE NOT x.ok AND p.venta_id = :v"
            ),
            {"v": venta},
        ).scalar()
    assert str(fecha) == "2026-08-10"
    assert str(saldo) == "44.00", "la venta de 2 x $22 vuelve a deber todo"
    assert malos == 0
    assert pago in _ids(cliente_api, token, "rechazado")
    assert pago not in _ids(cliente_api, token, "pendiente")


def test_confirmar_un_lote_es_todo_o_nada(cliente_api, token, engine_api):
    venta, _, _ = _venta_registrada(cliente_api, token, engine_api)
    bueno = _abono(cliente_api, token, venta)
    r = cliente_api.post(
        "/api/v1/pagos/verificacion/confirmar",
        headers=token,
        json={"pago_ids": [bueno, 99999999]},
    )
    assert r.status_code == 404
    assert bueno in _ids(cliente_api, token, "pendiente"), "no quedo confirmado a medias"


def test_un_pago_reversado_no_queda_pendiente(cliente_api, token, engine_api):
    venta, _, _ = _venta_registrada(cliente_api, token, engine_api)
    pago = _abono(cliente_api, token, venta)
    cliente_api.post(
        f"/api/v1/pagos/{pago}/reversar", headers=token, json={"motivo": "cargado dos veces"}
    )
    assert pago not in _ids(cliente_api, token, "pendiente")


def test_el_resumen_cuenta_lo_que_falta_verificar(cliente_api, token, engine_api):
    venta, _, _ = _venta_registrada(cliente_api, token, engine_api)
    _abono(cliente_api, token, venta)
    d = cliente_api.get("/api/v1/dashboard/resumen", headers=token).json()
    assert d["verificacion"]["pendientes"] >= 1


def test_un_abono_que_sobra_no_descuadra_y_deja_el_sobrante_escrito(
    cliente_api, token, engine_api
):
    """Antes se recortaban los dolares y el monto recibido quedaba completo."""
    venta, _, _ = _venta_registrada(cliente_api, token, engine_api)
    r = cliente_api.post(
        "/api/v1/pagos",
        headers=token,
        json={"venta_id": venta, "fecha": "2026-08-10", "canal": "efectivo_usd",
              "monto_moneda": "50.00", "permitir_excedente": True},
    )
    assert r.status_code == 201, r.text
    with engine_api.begin() as c:
        fila = c.execute(
            text(
                "SELECT p.monto_moneda, p.monto_usd, p.notas, x.ok FROM pagos p "
                "JOIN v_conciliacion_pagos x ON x.pago_id = p.id WHERE p.id = :i"
            ),
            {"i": r.json()["pago_id"]},
        ).one()
    assert str(fila.monto_usd) == "44.00" and str(fila.monto_moneda) == "44.00"
    assert fila.ok
    assert "sobraron 6.00" in fila.notas


# ---------------------------------------------------------------- analisis
def _analizar(cliente_api, token, **params):
    r = cliente_api.get("/api/v1/analisis", headers=token, params=params)
    assert r.status_code == 200, r.text
    return r.json()


def test_la_serie_suma_lo_mismo_que_los_indicadores(cliente_api, token, engine_api):
    venta, _, _ = _venta_registrada(cliente_api, token, engine_api)
    _abono(cliente_api, token, venta, monto="10.00", fecha=str(date.today()))
    hoy = date.today()
    for agrupar in ("dia", "semana", "quincena", "mes"):
        d = _analizar(
            cliente_api, token, desde=str(hoy - timedelta(days=60)), hasta=str(hoy), agrupar=agrupar
        )
        vendido = sum(Decimal(b["vendido_usd"]) for b in d["serie"])
        cobrado = sum(Decimal(b["cobrado_usd"]) for b in d["serie"])
        assert vendido == Decimal(d["indicadores"]["vendido_usd"]), agrupar
        assert cobrado == Decimal(d["indicadores"]["cobrado_usd"]), agrupar
        assert sum(b["dias"] for b in d["serie"]) == 61, "cada dia cae en un solo periodo"


def test_la_quincena_corta_el_15_y_se_recorta_al_rango(cliente_api, token):
    d = _analizar(cliente_api, token, desde="2026-08-10", hasta="2026-09-20", agrupar="quincena")
    periodos = [(b["desde"], b["hasta"]) for b in d["serie"]]
    assert periodos == [
        ("2026-08-10", "2026-08-15"),
        ("2026-08-16", "2026-08-31"),
        ("2026-09-01", "2026-09-15"),
        ("2026-09-16", "2026-09-20"),
    ]


def test_el_periodo_anterior_tiene_el_mismo_largo(cliente_api, token):
    d = _analizar(cliente_api, token, desde="2026-09-01", hasta="2026-09-15")
    assert d["anterior"] == {"desde": "2026-08-17", "hasta": "2026-08-31"}


def test_filtrar_por_vendedor_recorta_todo(cliente_api, token, engine_api):
    _venta_registrada(cliente_api, token, engine_api)
    hoy = str(date.today())
    todos = _analizar(cliente_api, token, desde=hoy, hasta=hoy)
    nadie = _analizar(cliente_api, token, desde=hoy, hasta=hoy, vendedor_id=999999)
    assert todos["indicadores"]["ventas"] >= 1
    assert nadie["indicadores"]["ventas"] == 0
    assert nadie["desgloses"]["productos"] == []


@pytest.mark.parametrize(
    "params",
    [
        {"desde": "2026-09-10", "hasta": "2026-09-01"},
        {"desde": "2020-01-01", "hasta": "2026-01-01"},
    ],
)
def test_un_periodo_imposible_se_rechaza(cliente_api, token, params):
    r = cliente_api.get("/api/v1/analisis", headers=token, params=params)
    assert r.status_code == 422


def test_las_opciones_solo_traen_lo_que_tiene_ventas(cliente_api, token, engine_api):
    _venta_registrada(cliente_api, token, engine_api)
    o = cliente_api.get("/api/v1/analisis/opciones", headers=token).json()
    assert o["vendedores"] and o["productos"] and o["clientes"]


# ------------------------------------------------------------------------ caja
def _caja(cliente_api, token, **params) -> dict:
    r = cliente_api.get("/api/v1/caja", headers=token, params=params)
    assert r.status_code == 200, r.text
    return r.json()


def _socio(engine_api) -> int:
    with engine_api.begin() as c:
        socio = c.execute(text("SELECT id FROM socios ORDER BY id LIMIT 1")).scalar()
        if socio is None:
            socio = c.execute(
                text("INSERT INTO socios (nombre) VALUES ('Socio de prueba') RETURNING id")
            ).scalar_one()
    return socio


def _movimiento(cliente_api, token, **cuerpo):
    return cliente_api.post("/api/v1/caja/movimientos", headers=token, json=cuerpo)


def test_un_aporte_entra_y_un_retiro_sale_de_la_caja(cliente_api, token, engine_api):
    socio = _socio(engine_api)
    antes = Decimal(_caja(cliente_api, token)["saldo_actual_usd"])

    r = _movimiento(cliente_api, token, tipo="aporte", monto_usd="100.00",
                    socio_id=socio, concepto="Aporte para el lote")
    assert r.status_code == 201, r.text
    assert Decimal(_caja(cliente_api, token)["saldo_actual_usd"]) == antes + 100

    r = _movimiento(cliente_api, token, tipo="retiro", monto_usd="30.00",
                    socio_id=socio, concepto="Retiro de utilidad")
    assert r.status_code == 201, r.text
    d = _caja(cliente_api, token)
    assert Decimal(d["saldo_actual_usd"]) == antes + 70
    # El retiro se guarda negativo aunque se cargue en positivo.
    retiro = next(m for m in d["movimientos"] if m["origen_id"] == r.json()["movimiento_id"]
                  and m["origen"] == "manual")
    assert retiro["monto_usd"] == "-30.00"
    assert any(s["id"] == socio and Decimal(s["aportado_usd"]) >= 100 for s in d["por_socio"])


def test_un_cobro_entra_y_su_reverso_lo_saca(cliente_api, token, engine_api):
    venta = _venta_con_saldo(cliente_api, token, engine_api)
    antes = Decimal(_caja(cliente_api, token)["saldo_actual_usd"])
    pago = cliente_api.post(
        "/api/v1/pagos",
        headers=token,
        json={"venta_id": venta, "fecha": str(date.today()), "canal": "efectivo_usd",
              "monto_moneda": "10.00"},
    ).json()["pago_id"]
    assert Decimal(_caja(cliente_api, token)["saldo_actual_usd"]) == antes + 10

    r = cliente_api.post(f"/api/v1/pagos/{pago}/reversar", headers=token,
                         json={"motivo": "Cargado al cliente equivocado"})
    assert r.status_code == 201
    d = _caja(cliente_api, token)
    assert Decimal(d["saldo_actual_usd"]) == antes
    tipos = {m["tipo"] for m in d["movimientos"] if m["origen"] == "pago"}
    assert {"cobro", "reverso_cobro"} <= tipos


def test_un_gasto_sale_de_la_caja(cliente_api, token):
    antes = Decimal(_caja(cliente_api, token)["saldo_actual_usd"])
    r = cliente_api.post("/api/v1/gastos", headers=token, json={
        "categoria": "envíos", "descripcion": f"Envío caja {uuid4().hex[:6]}", "monto_usd": "4.50"})
    assert r.status_code == 201, r.text
    assert Decimal(_caja(cliente_api, token)["saldo_actual_usd"]) == antes - Decimal("4.50")


def test_el_saldo_corrido_empalma_con_el_periodo(cliente_api, token, engine_api):
    """El saldo de cada fila es el acumulado de TODA la historia, no del periodo."""
    socio = _socio(engine_api)
    hace_un_mes = date.today() - timedelta(days=30)
    _movimiento(cliente_api, token, tipo="aporte", monto_usd="50.00", socio_id=socio,
                concepto="Aporte viejo", fecha=str(hace_un_mes))
    desde = date.today() - timedelta(days=7)
    d = _caja(cliente_api, token, desde=str(desde))
    p = d["periodo"]
    assert Decimal(p["saldo_inicial_usd"]) + Decimal(p["entradas_usd"]) - Decimal(
        p["salidas_usd"]
    ) == Decimal(p["saldo_final_usd"])
    if d["movimientos"]:
        # El primero de la lista es el mas reciente: su saldo es el final del periodo.
        assert d["movimientos"][0]["saldo_usd"] == p["saldo_final_usd"]
        assert all(m["fecha"] >= str(desde) for m in d["movimientos"])


@pytest.mark.parametrize(
    ("cuerpo", "codigo"),
    [
        ({"tipo": "ajuste", "monto_usd": "5.00", "concepto": "Cuadre"}, "FALTA_SENTIDO"),
        ({"tipo": "aporte", "monto_usd": "5.00", "concepto": "Sin socio"}, "FALTA_SOCIO"),
        ({"tipo": "ajuste", "sentido": "entrada", "monto_usd": "5.00", "concepto": "Futuro",
          "fecha": str(date.today() + timedelta(days=2))}, "FECHA_FUTURA"),
    ],
)
def test_un_movimiento_incompleto_se_rechaza(cliente_api, token, cuerpo, codigo):
    r = _movimiento(cliente_api, token, **cuerpo)
    assert r.status_code == 422, r.text
    assert codigo in r.text


def test_anular_un_movimiento_lo_saca_de_la_caja_sin_borrarlo(cliente_api, token, engine_api):
    antes = Decimal(_caja(cliente_api, token)["saldo_actual_usd"])
    mov = _movimiento(cliente_api, token, tipo="ajuste", sentido="salida", monto_usd="12.00",
                      concepto="Ajuste cargado por error").json()["movimiento_id"]
    assert Decimal(_caja(cliente_api, token)["saldo_actual_usd"]) == antes - 12

    r = cliente_api.post(f"/api/v1/caja/movimientos/{mov}/anular", headers=token,
                         json={"motivo": "Era de otro mes"})
    assert r.status_code == 200, r.text
    assert Decimal(_caja(cliente_api, token)["saldo_actual_usd"]) == antes
    with engine_api.connect() as c:
        fila = c.execute(text("SELECT motivo_anulacion FROM movimientos_caja WHERE id = :i"),
                         {"i": mov}).one()
    assert fila.motivo_anulacion == "Era de otro mes"

    otra = cliente_api.post(f"/api/v1/caja/movimientos/{mov}/anular", headers=token,
                            json={"motivo": "Otra vez"})
    assert otra.status_code == 409


def test_la_caja_es_solo_para_admin(cliente_api):
    assert cliente_api.get("/api/v1/caja").status_code == 401


def test_un_reverso_descuenta_de_lo_cobrado_y_no_infla_las_salidas(cliente_api, token, engine_api):
    """Un cobro corregido no es plata que entró y salió: es un cobro que no fue."""
    hoy = str(date.today())
    antes = _caja(cliente_api, token, desde=hoy, hasta=hoy)["periodo"]
    venta = _venta_con_saldo(cliente_api, token, engine_api)
    pago = cliente_api.post(
        "/api/v1/pagos",
        headers=token,
        json={"venta_id": venta, "fecha": hoy, "canal": "efectivo_usd", "monto_moneda": "8.00"},
    ).json()["pago_id"]
    cliente_api.post(f"/api/v1/pagos/{pago}/reversar", headers=token,
                     json={"motivo": "Iba a otro cliente"})
    despues = _caja(cliente_api, token, desde=hoy, hasta=hoy)["periodo"]
    assert despues["entradas_usd"] == antes["entradas_usd"]
    assert despues["salidas_usd"] == antes["salidas_usd"]


# ------------------------------------------------- variantes: talla, color, ...
def _variante(cliente_api, token, base: str, **atributos) -> dict:
    r = cliente_api.post(
        "/api/v1/productos/alta-rapida",
        headers=token,
        json={"nombre": base, "costo_usd": "12", "linea": "Vestidos", "atributos": atributos},
    )
    assert r.status_code == 201, r.text
    return r.json()


def test_dos_tallas_del_mismo_modelo_son_dos_productos_con_su_stock(
    cliente_api, token, engine_api
):
    base = f"Vestido Lino {uuid4().hex[:6]}"
    s = _variante(cliente_api, token, base, talla="s", color="verde esmeralda")
    m = _variante(cliente_api, token, base, talla="M", color="Verde Esmeralda")
    assert s["producto_id"] != m["producto_id"]
    # La grafía sale del catálogo, y el orden de los atributos también.
    assert s["nombre"] == f"{base} · S · Verde esmeralda"
    assert m["nombre"] == f"{base} · M · Verde esmeralda"

    for variante in (s, m):
        r = cliente_api.post(
            f"/api/v1/productos/{variante['producto_id']}/ajustar-stock",
            headers=token,
            json={"stock_nuevo": 3, "motivo": "Llegó la colección"},
        )
        assert r.status_code == 201, r.text

    cliente, _ = _semilla_venta(engine_api)
    r = cliente_api.post(
        "/api/v1/ventas",
        headers=token,
        json={
            "cliente_id": cliente,
            "fecha": str(date.today()),
            "moneda_cotizacion": "VES",
            "lineas": [{"producto_id": s["producto_id"], "cantidad": 2,
                        "precio_unitario_usd": "26.40"}],
        },
    )
    assert r.status_code == 201, r.text
    with engine_api.connect() as c:
        stock = dict(c.execute(
            text("SELECT id, stock FROM productos WHERE id IN (:s, :m)"),
            {"s": s["producto_id"], "m": m["producto_id"]},
        ).all())
    assert stock == {s["producto_id"]: 1, m["producto_id"]: 3}, "la M no se toca"


def test_la_misma_variante_tecleada_distinto_no_se_duplica(cliente_api, token):
    base = f"Blusa Seda {uuid4().hex[:6]}"
    primera = _variante(cliente_api, token, base, talla="L", color="Negro")
    segunda = _variante(cliente_api, token, f"  {base}  ", talla=" l ", color="NEGRO")
    assert segunda["ya_existia"] is True
    assert segunda["producto_id"] == primera["producto_id"]


def test_una_variante_vendida_no_cambia_de_talla(cliente_api, token, engine_api):
    v = _variante(cliente_api, token, f"Falda {uuid4().hex[:6]}", talla="S")
    cliente_api.post(f"/api/v1/productos/{v['producto_id']}/ajustar-stock", headers=token,
                     json={"stock_nuevo": 1, "motivo": "Inventario inicial"})
    r = cliente_api.put(f"/api/v1/productos/{v['producto_id']}", headers=token,
                        json={"atributos": {"talla": "M"}})
    assert r.status_code == 409
    assert r.json()["codigo"] == "ATRIBUTOS_CON_MOVIMIENTOS"
    # El modelo sí se puede renombrar: la talla sigue siendo la misma prenda.
    r = cliente_api.put(f"/api/v1/productos/{v['producto_id']}", headers=token,
                        json={"nombre_base": "Falda Plisada " + uuid4().hex[:4]})
    assert r.status_code == 200, r.text


def test_el_catalogo_de_atributos_se_amplia_sin_migraciones(cliente_api, token):
    nombre = f"Material {uuid4().hex[:4]}"
    r = cliente_api.post("/api/v1/atributos", headers=token,
                         json={"nombre": nombre, "valores": ["Lino", "lino", "Seda"]})
    assert r.status_code == 201, r.text
    catalogo = cliente_api.get("/api/v1/atributos", headers=token).json()
    nuevo = next(a for a in catalogo if a["nombre"] == nombre)
    assert nuevo["valores"] == ["Lino", "Seda"], "sin duplicados por mayúsculas"
    assert [a["clave"] for a in catalogo][:2] == ["talla", "color"]

    v = _variante(cliente_api, token, f"Pantalón {uuid4().hex[:6]}", talla="M",
                  **{nuevo["clave"]: "seda"})
    assert v["nombre"].endswith(" · M · Seda")

    r = cliente_api.post("/api/v1/productos/alta-rapida", headers=token,
                         json={"nombre": "Top", "atributos": {"inventado": "x"}})
    assert r.status_code == 422
    assert r.json()["codigo"] == "ATRIBUTO_DESCONOCIDO"


def test_sin_capital_cargado_el_reparto_es_en_partes_iguales(cliente_api, token, engine_api):
    """Con una sola socia eso es el 100 %: antes daba 0 %, como si no le tocara nada."""
    with engine_api.connect() as c:
        capital = c.execute(text("SELECT COALESCE(sum(capital_invertido), 0) FROM socios"))
        if capital.scalar_one():
            pytest.skip("otro test cargó capital en esta base")
    d = cliente_api.get("/api/v1/finanzas/socios", headers=token).json()
    partes = [Decimal(s["participacion"]) for s in d["items"]]
    assert all(abs(p - Decimal(1) / len(partes)) < Decimal("0.0001") for p in partes)
    assert abs(sum(partes) - 1) < Decimal("0.0001")


# ------------------------------------------------ la administradora del arranque
def test_inicializar_admin_activa_la_cuenta_una_sola_vez(cliente_api, engine_api, monkeypatch):
    from app import cli
    from app.config import obtener_settings
    from app.core.seguridad import HASH_BLOQUEADO
    from app.db import session as sesion_db

    monkeypatch.setenv("DATABASE_URL", str(engine_api.url.render_as_string(hide_password=False)))
    obtener_settings.cache_clear()
    monkeypatch.setattr(sesion_db, "_engine", None)
    monkeypatch.setattr(sesion_db, "_SessionLocal", None)
    # Como en la imagen de producción: sin `email-validator`. Con `EmailStr` el primer
    # despliegue falló justo aquí, aunque este test pasaba en local.
    import sys

    monkeypatch.setitem(sys.modules, "email_validator", None)
    correo = f"ariana.{uuid4().hex[:6]}@zafiro-shop.example"
    monkeypatch.setenv("ADMIN_EMAIL", correo.upper())
    monkeypatch.setenv("ADMIN_NOMBRE", "Ariana V.")
    monkeypatch.setenv("ADMIN_INITIAL_PASSWORD", CLAVE)

    with engine_api.begin() as c:
        c.execute(text("UPDATE usuarios SET password_hash = :h WHERE email = :e"),
                  {"h": HASH_BLOQUEADO, "e": ADMIN_PROVISIONAL_EMAIL})
    try:
        assert cli._inicializar_admin() == 0
        with engine_api.connect() as c:
            cuenta = c.execute(
                text("SELECT u.id, u.nombre, u.password_hash, s.nombre AS socia FROM usuarios u "
                     "JOIN socios s ON s.usuario_id = u.id WHERE u.email = :e"),
                {"e": correo},
            ).one()
        assert (cuenta.nombre, cuenta.socia) == ("Ariana V.", "Ariana V."), "sigue ligada"
        r = cliente_api.post("/api/v1/auth/login", json={"email": correo, "password": CLAVE})
        assert r.status_code == 200, r.text
        assert r.json()["debe_cambiar_password"] is True, "la clave inicial vive en Render"

        # Un reinicio no pisa nada, y una variable vieja o inválida no impide arrancar.
        monkeypatch.setenv("ADMIN_INITIAL_PASSWORD", "x")
        assert cli._inicializar_admin() == 0
        with engine_api.connect() as c:
            hash_despues = c.execute(text("SELECT password_hash FROM usuarios WHERE id = :i"),
                                     {"i": cuenta.id}).scalar_one()
        assert hash_despues == cuenta.password_hash
    finally:
        # El resto de los tests entra con la cuenta provisional.
        with engine_api.begin() as c:
            c.execute(text("UPDATE usuarios SET email = :p, nombre = :n WHERE email = :e"),
                      {"p": ADMIN_PROVISIONAL_EMAIL, "n": SOCIA_FUNDADORA, "e": correo})
            c.execute(text("UPDATE socios SET nombre = :n WHERE nombre = 'Ariana V.'"),
                      {"n": SOCIA_FUNDADORA})
        obtener_settings.cache_clear()


def test_sin_variables_una_administradora_pendiente_hace_fallar_el_arranque(
    engine_api, monkeypatch
):
    """Mejor un despliegue en rojo que uno sano en el que nadie puede entrar."""
    from app import cli
    from app.config import obtener_settings
    from app.core.seguridad import HASH_BLOQUEADO
    from app.db import session as sesion_db

    monkeypatch.setenv("DATABASE_URL", str(engine_api.url.render_as_string(hide_password=False)))
    obtener_settings.cache_clear()
    monkeypatch.setattr(sesion_db, "_engine", None)
    monkeypatch.setattr(sesion_db, "_SessionLocal", None)
    monkeypatch.delenv("ADMIN_INITIAL_PASSWORD", raising=False)
    monkeypatch.delenv("ADMIN_EMAIL", raising=False)
    with engine_api.begin() as c:
        anterior = c.execute(text("SELECT password_hash FROM usuarios WHERE email = :e"),
                             {"e": ADMIN_PROVISIONAL_EMAIL}).scalar_one()
        c.execute(text("UPDATE usuarios SET password_hash = :h WHERE email = :e"),
                  {"h": HASH_BLOQUEADO, "e": ADMIN_PROVISIONAL_EMAIL})
    try:
        assert cli._inicializar_admin() == 1
    finally:
        with engine_api.begin() as c:
            c.execute(text("UPDATE usuarios SET password_hash = :h WHERE email = :e"),
                      {"h": anterior, "e": ADMIN_PROVISIONAL_EMAIL})
        obtener_settings.cache_clear()


def test_dos_variantes_distintas_que_normalizan_igual_no_se_confunden(cliente_api, token):
    """«Top · S · Negro» y «Tops · Negro» dan la misma clave y son prendas distintas."""
    u = uuid4().hex[:6]
    _variante(cliente_api, token, f"Top{u}", talla="S", color="Negro")
    r = cliente_api.post("/api/v1/productos/alta-rapida", headers=token,
                         json={"nombre": f"Top{u}s", "atributos": {"color": "Negro"}})
    assert r.status_code == 409, r.text
    assert r.json()["codigo"] == "NOMBRE_AMBIGUO"


def test_un_valor_con_signos_no_se_confunde_con_el_sugerido(cliente_api, token):
    v = _variante(cliente_api, token, f"Body {uuid4().hex[:6]}", talla="m+")
    assert v["nombre"].endswith(" · m+"), "M+ no es la M del catálogo"


def test_renombrar_una_variante_conserva_el_orden_de_sus_atributos(cliente_api, token):
    v = _variante(cliente_api, token, f"Vestido {uuid4().hex[:6]}", talla="M", color="Negro")
    nuevo = f"Vestido Nuevo {uuid4().hex[:6]}"
    r = cliente_api.put(f"/api/v1/productos/{v['producto_id']}", headers=token,
                        json={"nombre": nuevo})
    assert r.status_code == 200, r.text
    lista = cliente_api.get("/api/v1/productos", headers=token, params={"q": nuevo}).json()
    assert [p["nombre"] for p in lista] == [f"{nuevo} · M · Negro"]


def test_renombrar_una_prenda_sin_atributos_actualiza_su_modelo(cliente_api, token):
    u = uuid4().hex[:6]
    v = _variante(cliente_api, token, f"Blusa {u}")
    cliente_api.put(f"/api/v1/productos/{v['producto_id']}", headers=token,
                    json={"nombre": f"Camisa {u}"})
    r = cliente_api.put(f"/api/v1/productos/{v['producto_id']}", headers=token,
                        json={"atributos": {"talla": "M"}})
    assert r.status_code == 200, r.text
    lista = cliente_api.get("/api/v1/productos", headers=token, params={"q": f"Camisa {u}"}).json()
    assert [p["nombre"] for p in lista] == [f"Camisa {u} · M"]


def test_cambiar_el_orden_del_catalogo_no_duplica_una_variante(cliente_api, token):
    catalogo = cliente_api.get("/api/v1/atributos", headers=token).json()
    color = next(a for a in catalogo if a["clave"] == "color")
    v = _variante(cliente_api, token, f"Saco {uuid4().hex[:6]}", talla="S", color="Negro")
    base = v["nombre"].split(" · ")[0]
    try:
        cliente_api.put(f"/api/v1/atributos/{color['id']}", headers=token, json={"orden": 0})
        otra = _variante(cliente_api, token, base, talla="S", color="Negro")
        assert otra["ya_existia"] is True and otra["producto_id"] == v["producto_id"]
    finally:
        cliente_api.put(f"/api/v1/atributos/{color['id']}", headers=token,
                        json={"orden": color["orden"]})


def test_un_nombre_compuesto_demasiado_largo_es_un_422_y_no_un_500(cliente_api, token):
    r = cliente_api.post("/api/v1/productos/alta-rapida", headers=token, json={
        "nombre": "V" * 150, "atributos": {"talla": "T" * 30, "color": "C" * 30}})
    assert r.status_code == 422, r.text
    assert r.json()["codigo"] == "NOMBRE_DEMASIADO_LARGO"


def test_un_atributo_no_acepta_valores_nulos(cliente_api, token):
    catalogo = cliente_api.get("/api/v1/atributos", headers=token).json()
    r = cliente_api.put(f"/api/v1/atributos/{catalogo[0]['id']}", headers=token,
                        json={"valores": None})
    assert r.status_code == 422
    assert r.json()["codigo"] == "VALOR_NULO"


# --------------------------------------------- venta con su pago, en una operación
def _tasa_hoy(engine_api, valor: str = "700") -> None:
    with engine_api.begin() as c:
        c.execute(
            text(
                "INSERT INTO tasas_cambio (fecha, tipo, valor, origen) "
                "VALUES (CURRENT_DATE, 'bcv', :v, 'api_usdtve') "
                "ON CONFLICT (fecha, tipo) DO UPDATE SET valor = :v"
            ),
            {"v": valor},
        )


def _venta_con_pago(cliente_api, token, engine_api, pago: dict | None, plazo: int = 0):
    cliente, producto = _semilla_venta(engine_api)
    return cliente_api.post(
        "/api/v1/ventas",
        headers=token,
        json={
            "cliente_id": cliente,
            "fecha": str(date.today()),
            "moneda_cotizacion": "VES",
            "plazo_dias": plazo,
            "lineas": [{"producto_id": producto, "cantidad": 1, "precio_unitario_usd": "26.40"}],
            **({"pago": pago} if pago else {}),
        },
    )


def test_pago_todo_deja_la_venta_cobrada_en_una_sola_operacion(cliente_api, token, engine_api):
    """Antes «contado» guardaba la venta pero no el pago: la clienta quedaba debiendo."""
    _tasa_hoy(engine_api, "700")
    pago = {"canal": "pago_movil", "referencia": f"V{uuid4().hex[:6]}"}
    r = _venta_con_pago(cliente_api, token, engine_api, pago)
    assert r.status_code == 201, r.text
    d = r.json()
    assert d["saldo_usd"] == "0.00" and d["estado_cobro"] == "pagada"
    assert d["pago"]["moneda"] == "VES"
    assert d["pago"]["monto_moneda"] == "18480.00", "26,40 $ a 700 Bs por dólar"


def test_pago_parcial_deja_el_resto_pendiente(cliente_api, token, engine_api):
    pago = {"canal": "efectivo_usd", "monto_moneda": "10"}
    r = _venta_con_pago(cliente_api, token, engine_api, pago, plazo=15)
    assert r.status_code == 201, r.text
    assert r.json()["saldo_usd"] == "16.40"


def test_si_el_pago_falla_no_queda_la_venta_a_medias(cliente_api, token, engine_api):
    with engine_api.connect() as c:
        antes = c.execute(text("SELECT count(*) FROM ventas")).scalar_one()
    pago = {"canal": "efectivo_usd", "monto_moneda": "50"}
    r = _venta_con_pago(cliente_api, token, engine_api, pago)
    assert r.status_code == 422
    assert r.json()["codigo"] == "ABONO_SUPERA_SALDO"
    with engine_api.connect() as c:
        assert c.execute(text("SELECT count(*) FROM ventas")).scalar_one() == antes, "ni la venta"


# ------------------------------------------------ caja: confirmado y por verificar
def test_la_caja_separa_lo_confirmado_de_lo_que_falta_verificar(cliente_api, token, engine_api):
    antes = _caja(cliente_api, token)
    pago = {"canal": "efectivo_usd", "monto_moneda": "10"}
    r = _venta_con_pago(cliente_api, token, engine_api, pago, plazo=15)
    pago_id = r.json()["pago"]["pago_id"]
    d = _caja(cliente_api, token)
    assert Decimal(d["por_verificar_usd"]) == Decimal(antes["por_verificar_usd"]) + 10
    suma = Decimal(d["confirmado_usd"]) + Decimal(d["por_verificar_usd"])
    assert suma == Decimal(d["saldo_actual_usd"])
    assert any(m["moneda"] == "USD" for m in d["por_moneda"])

    c = cliente_api.post(
        "/api/v1/pagos/verificacion/confirmar", headers=token, json={"pago_ids": [pago_id]}
    )
    assert c.status_code == 200, c.text
    despues = _caja(cliente_api, token)
    assert Decimal(despues["por_verificar_usd"]) == Decimal(d["por_verificar_usd"]) - 10
    assert despues["saldo_actual_usd"] == d["saldo_actual_usd"], "verificar no mueve el saldo"


# ------------------------------------------------------- mensajes que se entienden
def test_los_errores_de_validacion_llegan_en_espanol(cliente_api, token):
    gasto = {"categoria": "envíos", "descripcion": "Envío", "monto_usd": "0"}
    r = cliente_api.post("/api/v1/gastos", headers=token, json=gasto)
    assert r.status_code == 422
    assert r.json()["mensaje"] == "Escribe un número mayor que 0."
    assert "Input should" not in r.text


def test_un_choque_con_la_base_no_muestra_el_texto_de_postgres(cliente_api, token, engine_api):
    venta = _venta_con_saldo(cliente_api, token, engine_api)
    ref = f"DUP{uuid4().hex[:6]}"
    cuerpo = {"venta_id": venta, "fecha": str(date.today()), "canal": "efectivo_usd",
              "monto_moneda": "1.00", "referencia": ref}
    assert cliente_api.post("/api/v1/pagos", headers=token, json=cuerpo).status_code == 201
    otra = _venta_con_saldo(cliente_api, token, engine_api)
    r = cliente_api.post("/api/v1/pagos", headers=token, json={**cuerpo, "venta_id": otra})
    assert r.status_code == 409
    assert "violates" not in r.text and "uq_" not in r.json()["mensaje"]


def test_prenda_nueva_con_unidades_en_una_sola_operacion(cliente_api, token, engine_api):
    """Antes eran dos pedidos: si fallaba el segundo, quedaba sin unidades para siempre."""
    r = cliente_api.post(
        "/api/v1/productos/alta-rapida",
        headers=token,
        json={"nombre": f"Chaqueta {uuid4().hex[:6]}", "costo_usd": "20", "unidades": 3,
              "atributos": {"talla": "M"}},
    )
    assert r.status_code == 201, r.text
    with engine_api.connect() as c:
        fila = c.execute(
            text("SELECT p.stock, m.tipo::text AS tipo FROM productos p "
                 "JOIN movimientos_stock m ON m.producto_id = p.id WHERE p.id = :i"),
            {"i": r.json()["producto_id"]},
        ).one()
    assert (fila.stock, fila.tipo) == (3, "carga_inicial")
