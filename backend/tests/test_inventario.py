"""El escáner, la cuenta demo y la rotación de sesiones.

Los de la API escriben con commit en la base `_api`, como `test_api.py`: cada test usa
nombres y códigos propios para no depender del orden. La siembra y el reinicio de la
demo corren en una base aparte, porque `reiniciar-demo` borra el esquema entero.
"""

from __future__ import annotations

import os
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.core.identidad import ADMIN_PROVISIONAL_EMAIL
from app.core.seguridad import hashear_password, hashear_refresh_token
from app.services.codigos import canonizar, digito_control_valido, expandir_upc_e

CLAVE = "clave-de-prueba-1234"


# ------------------------------------------------------------------ normalización
def test_ean_y_upc_del_mismo_producto_son_el_mismo_codigo():
    assert canonizar("036000291452").canonico == canonizar("0036000291452").canonico
    assert canonizar("036000291452").canonico == "00036000291452"
    assert canonizar("4006381333931").es_gtin


def test_upc_e_se_expande_a_su_upc_a():
    assert expandir_upc_e("04252614") == "042100005264"
    assert canonizar("04252614", "upc_e").canonico == canonizar("042100005264").canonico


def test_lo_que_no_es_gtin_se_guarda_tal_cual():
    # Dígito de control inválido: no se rellena (podría ser un código interno).
    assert canonizar("4006381333932").canonico == "4006381333932"
    assert not canonizar("4006381333932").es_gtin
    # QR: mayúsculas y espacios internos son parte del dato; los bordes no.
    assert canonizar("  HS-Cafe 500\r\n").canonico == "HS-Cafe 500"
    # Nunca se quitan ceros a un código que no es GTIN.
    assert canonizar("00012").canonico == "00012"


def test_codigo_vacio_o_enorme_se_rechaza():
    with pytest.raises(ValueError):
        canonizar(" \t\n")
    with pytest.raises(ValueError):
        canonizar("x" * 300)
    assert digito_control_valido("2000000000015")


# ------------------------------------------------------------------------ API
@pytest.fixture
def cliente_api(engine_api, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", str(engine_api.url))
    from app.main import crear_app

    return TestClient(crear_app())


@pytest.fixture
def token(cliente_api, engine_api):
    with engine_api.begin() as c:
        c.execute(
            text(
                "UPDATE usuarios SET password_hash = :h, debe_cambiar_password = FALSE "
                "WHERE email = :e"
            ),
            {"h": hashear_password(CLAVE), "e": ADMIN_PROVISIONAL_EMAIL},
        )
    r = cliente_api.post(
        "/api/v1/auth/login", json={"email": ADMIN_PROVISIONAL_EMAIL, "password": CLAVE}
    )
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def _ean_nuevo() -> str:
    """Un EAN-13 válido y único por test (prefijo 29, uso interno)."""
    cuerpo = "29" + str(uuid4().int)[:10]
    suma = sum(int(d) * (1 if i % 2 == 0 else 3) for i, d in enumerate(cuerpo))
    return cuerpo + str((10 - suma % 10) % 10)


def _alta(cliente_api, token, codigo, nombre=None, unidades=5, clave=None):
    return cliente_api.post(
        "/api/v1/inventario/productos",
        headers=token,
        json={
            "clave": str(clave or uuid4()),
            "codigo": codigo,
            "simbologia": "ean_13",
            "nombre": nombre or f"Producto {uuid4().hex[:8]}",
            "costo_usd": "1.50",
            "linea": "Pruebas",
            "unidades": unidades,
        },
    )


def test_codigo_desconocido_ofrece_crear(cliente_api, token):
    r = cliente_api.get(
        "/api/v1/inventario/por-codigo", params={"codigo": _ean_nuevo()}, headers=token
    )
    assert r.status_code == 200
    assert r.json()["encontrado"] is False
    assert r.json()["puede_crear"] is True


def test_qr_con_barras_y_numeral_viaja_entero(cliente_api, token):
    r = cliente_api.get(
        "/api/v1/inventario/por-codigo",
        params={"codigo": "https://x.example/p?id=1#a"},
        headers=token,
    )
    assert r.status_code == 200
    assert r.json()["codigo"] == "https://x.example/p?id=1#a"


def test_alta_con_codigo_crea_producto_codigo_y_unidades(cliente_api, token, engine_api):
    ean = _ean_nuevo()
    r = _alta(cliente_api, token, ean, unidades=7)
    assert r.status_code == 201, r.text
    producto_id = r.json()["producto_id"]

    # Se encuentra también con el mismo código escrito como GTIN-14.
    r = cliente_api.get(
        "/api/v1/inventario/por-codigo", params={"codigo": ean.zfill(14)}, headers=token
    )
    datos = r.json()
    assert datos["encontrado"] and datos["producto"]["producto_id"] == producto_id
    assert datos["producto"]["stock"] == 7
    with engine_api.connect() as c:
        tipo = c.execute(
            text("SELECT tipo::text FROM movimientos_stock WHERE producto_id = :p"),
            {"p": producto_id},
        ).scalar_one()
    assert tipo == "carga_inicial"


def test_alta_repetida_con_la_misma_clave_no_duplica(cliente_api, token):
    ean, clave, nombre = _ean_nuevo(), uuid4(), f"Idem {uuid4().hex[:8]}"
    primero = _alta(cliente_api, token, ean, nombre=nombre, clave=clave)
    segundo = _alta(cliente_api, token, ean, nombre=nombre, clave=clave)
    assert primero.status_code == segundo.status_code == 201
    assert segundo.json()["repetido"] is True
    assert segundo.json()["producto_id"] == primero.json()["producto_id"]

    distinto = _alta(cliente_api, token, ean, nombre=nombre, unidades=99, clave=clave)
    assert distinto.status_code == 409
    assert distinto.json()["codigo"] == "LOTE_DISTINTO"


def test_un_codigo_no_puede_ser_de_dos_productos(cliente_api, token):
    ean = _ean_nuevo()
    assert _alta(cliente_api, token, ean).status_code == 201
    r = _alta(cliente_api, token, ean)
    assert r.status_code == 409
    assert r.json()["codigo"] == "CODIGO_EXISTE"
    assert r.json()["detalles"]["producto_id"]


def test_entrada_agrupa_suma_y_no_se_cuenta_dos_veces(cliente_api, token, engine_api):
    a = _alta(cliente_api, token, _ean_nuevo(), unidades=2).json()["producto_id"]
    b = _alta(cliente_api, token, _ean_nuevo(), unidades=0).json()["producto_id"]
    cuerpo = {
        "clave": str(uuid4()),
        "lineas": [
            {"producto_id": a, "cantidad": 3},
            {"producto_id": b, "cantidad": 4},
            {"producto_id": a, "cantidad": 1},
        ],
        "nota": "Llegó el pedido",
    }
    r = cliente_api.post("/api/v1/inventario/entradas", headers=token, json=cuerpo)
    assert r.status_code == 201, r.text
    assert r.json()["unidades"] == 8
    r2 = cliente_api.post("/api/v1/inventario/entradas", headers=token, json=cuerpo)
    assert r2.json()["repetido"] is True

    with engine_api.connect() as c:
        stocks = dict(
            c.execute(
                text("SELECT id, stock FROM productos WHERE id IN (:a, :b)"), {"a": a, "b": b}
            ).all()
        )
        movs = c.execute(
            text(
                "SELECT tipo::text, cantidad, saldo_despues, referencia_tabla "
                "FROM movimientos_stock WHERE producto_id = :a ORDER BY id"
            ),
            {"a": a},
        ).all()
    assert stocks == {a: 6, b: 4}
    assert movs[-1] == ("ajuste", 4, 6, "lotes_escaneo")


def test_entrada_con_producto_inexistente_no_guarda_nada(cliente_api, token, engine_api):
    a = _alta(cliente_api, token, _ean_nuevo(), unidades=1).json()["producto_id"]
    r = cliente_api.post(
        "/api/v1/inventario/entradas",
        headers=token,
        json={
            "clave": str(uuid4()),
            "lineas": [
                {"producto_id": a, "cantidad": 2},
                {"producto_id": 99_999_999, "cantidad": 1},
            ],
        },
    )
    assert r.status_code == 404
    with engine_api.connect() as c:
        assert c.execute(text("SELECT stock FROM productos WHERE id = :a"), {"a": a}).scalar() == 1


def test_asociar_codigo_a_producto_existente(cliente_api, token):
    a = _alta(cliente_api, token, _ean_nuevo()).json()["producto_id"]
    b = _alta(cliente_api, token, _ean_nuevo()).json()["producto_id"]
    qr = f"HS-{uuid4().hex[:10]}"
    r = cliente_api.post(
        "/api/v1/inventario/codigos",
        headers=token,
        json={"producto_id": a, "codigo": qr, "simbologia": "qr_code"},
    )
    assert r.status_code == 201 and r.json()["ya_estaba"] is False
    again = cliente_api.post(
        "/api/v1/inventario/codigos", headers=token, json={"producto_id": a, "codigo": qr}
    )
    assert again.json()["ya_estaba"] is True
    ajeno = cliente_api.post(
        "/api/v1/inventario/codigos", headers=token, json={"producto_id": b, "codigo": qr}
    )
    assert ajeno.status_code == 409
    codigos = cliente_api.get(f"/api/v1/inventario/productos/{a}/codigos", headers=token).json()
    assert {c["codigo_leido"] for c in codigos} >= {qr}


def test_fusionar_lleva_los_codigos_al_sobreviviente(cliente_api, token):
    ean_perdedor = _ean_nuevo()
    perdedor = _alta(cliente_api, token, ean_perdedor).json()["producto_id"]
    destino = _alta(cliente_api, token, _ean_nuevo()).json()["producto_id"]
    r = cliente_api.post(
        f"/api/v1/productos/{perdedor}/fusionar",
        headers=token,
        json={"destino_id": destino, "motivo": "duplicado de prueba"},
    )
    assert r.status_code == 204, r.text
    r = cliente_api.get(
        "/api/v1/inventario/por-codigo", params={"codigo": ean_perdedor}, headers=token
    )
    assert r.json()["producto"]["producto_id"] == destino


def test_etiquetas_y_lotes_responden(cliente_api, token):
    _alta(cliente_api, token, _ean_nuevo())
    etiquetas = cliente_api.get("/api/v1/inventario/etiquetas", headers=token)
    assert etiquetas.status_code == 200 and etiquetas.json()
    lotes = cliente_api.get("/api/v1/inventario/lotes", headers=token)
    assert lotes.status_code == 200 and lotes.json()


# --------------------------------------------------------------- cuenta demo
@pytest.fixture
def token_demo(cliente_api, engine_api):
    email = f"demo-{uuid4().hex[:8]}@hideldev.example"
    with engine_api.begin() as c:
        c.execute(
            text(
                "INSERT INTO usuarios (email, nombre, password_hash, rol, "
                "debe_cambiar_password, es_demo) VALUES (:e, 'Demo', :h, 'admin', FALSE, TRUE)"
            ),
            {"e": email, "h": hashear_password(CLAVE)},
        )
    r = cliente_api.post("/api/v1/auth/login", json={"email": email, "password": CLAVE})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def test_la_cuenta_demo_usa_el_escaner_pero_no_toca_lo_delicado(cliente_api, token_demo):
    yo = cliente_api.get("/api/v1/auth/yo", headers=token_demo).json()
    assert yo["es_demo"] is True and yo["rol"] == "admin"
    assert _alta(cliente_api, token_demo, _ean_nuevo()).status_code == 201

    bloqueados = [
        cliente_api.post(
            "/api/v1/auth/cambiar-password",
            headers=token_demo,
            json={"password_actual": CLAVE, "password_nueva": "otra-clave-larga-123"},
        ),
        cliente_api.post(
            "/api/v1/usuarios",
            headers=token_demo,
            json={"email": f"x{uuid4().hex[:6]}@ejemplo.com", "nombre": "X", "rol": "vendedor"},
        ),
        cliente_api.put(
            "/api/v1/ajustes/pagos",
            headers=token_demo,
            json={
                "titular": "Alguien",
                "codigo_banco": "0102",
                "documento": "V-12345678",
                "telefono": "04141234567",
            },
        ),
    ]
    for r in bloqueados:
        assert r.status_code == 403, r.text
        assert r.json()["codigo"] == "SIN_PERMISO"


# ----------------------------------------------------------- rotación de sesión
def test_reuso_de_un_token_viejo_cierra_la_familia(cliente_api, token, engine_api):
    login = cliente_api.post(
        "/api/v1/auth/login", json={"email": ADMIN_PROVISIONAL_EMAIL, "password": CLAVE}
    )
    viejo = login.cookies.get("zafiro_refresh")

    def refrescar(tok):
        # Sin la jarra de cookies del cliente: se manda exactamente el token indicado.
        cliente_api.cookies.clear()
        return cliente_api.post("/api/v1/auth/refresh", headers={"Cookie": f"zafiro_refresh={tok}"})

    rotado = refrescar(viejo)
    assert rotado.status_code == 200
    nuevo = rotado.cookies.get("zafiro_refresh")

    # Dentro de la gracia (otra pestaña que renovó a la vez): 401, pero sin cerrar nada.
    gracia = refrescar(viejo)
    assert gracia.status_code == 401
    with engine_api.connect() as c:
        assert c.execute(
            text("SELECT revocado_at IS NULL FROM refresh_tokens WHERE token_hash = :h"),
            {"h": hashear_refresh_token(nuevo)},
        ).scalar()

    # Dentro de la gracia pero desde OTRO navegador: no hay gracia, es un robo.
    cliente_api.cookies.clear()
    ajeno = cliente_api.post(
        "/api/v1/auth/refresh",
        headers={"Cookie": f"zafiro_refresh={viejo}", "User-Agent": "otro-navegador/1.0"},
    )
    assert ajeno.status_code == 401
    with engine_api.connect() as c:
        assert c.execute(
            text("SELECT revocado_at IS NOT NULL FROM refresh_tokens WHERE token_hash = :h"),
            {"h": hashear_refresh_token(nuevo)},
        ).scalar()


def test_reuso_pasada_la_gracia_cierra_la_familia(cliente_api, token, engine_api):
    login = cliente_api.post(
        "/api/v1/auth/login", json={"email": ADMIN_PROVISIONAL_EMAIL, "password": CLAVE}
    )
    viejo = login.cookies.get("zafiro_refresh")
    cliente_api.cookies.clear()
    rotado = cliente_api.post("/api/v1/auth/refresh", headers={"Cookie": f"zafiro_refresh={viejo}"})
    nuevo = rotado.cookies.get("zafiro_refresh")

    def refrescar(tok):
        cliente_api.cookies.clear()
        return cliente_api.post("/api/v1/auth/refresh", headers={"Cookie": f"zafiro_refresh={tok}"})

    # Pasada la gracia, reusar el viejo es un robo: se revoca también el nuevo.
    with engine_api.begin() as c:
        c.execute(
            text("UPDATE refresh_tokens SET revocado_at = :t WHERE token_hash = :h"),
            {"t": datetime.now(UTC) - timedelta(minutes=5), "h": hashear_refresh_token(viejo)},
        )
    robo = refrescar(viejo)
    assert robo.status_code == 401
    with engine_api.connect() as c:
        assert c.execute(
            text("SELECT revocado_at IS NOT NULL FROM refresh_tokens WHERE token_hash = :h"),
            {"h": hashear_refresh_token(nuevo)},
        ).scalar()


# ------------------------------------------------------- siembra y reinicio demo
@pytest.fixture
def base_demo(monkeypatch):
    from app.config import obtener_settings
    from app.db import session as sesion_mod
    from tests.conftest import BASE_TEST, _construir_base, _tirar_base

    anterior = os.environ.get("DATABASE_URL")
    nombre = f"{BASE_TEST}_demo"
    eng = _construir_base(nombre)
    # `_construir_base` fija DATABASE_URL a mano; se repone antes de que monkeypatch
    # anote el valor "original" que restaurará al final.
    if anterior is not None:
        os.environ["DATABASE_URL"] = anterior
    monkeypatch.setattr(sesion_mod, "_engine", None)
    monkeypatch.setattr(sesion_mod, "_SessionLocal", None)
    monkeypatch.setenv("DATABASE_URL", str(eng.url.render_as_string(hide_password=False)))
    monkeypatch.setenv("DEMO_EMAIL", "demo@hideldev.example")
    monkeypatch.setenv("DEMO_PASSWORD", "demo-clave-larga")
    monkeypatch.setenv("ADMIN_EMAIL", "admin@hideldev.example")
    monkeypatch.setenv("ADMIN_INITIAL_PASSWORD", "admin-clave-larga")
    obtener_settings.cache_clear()
    try:
        yield eng
    finally:
        if sesion_mod._engine is not None:
            sesion_mod._engine.dispose()
        eng.dispose()
        obtener_settings.cache_clear()
        _tirar_base(nombre)


def test_sembrar_y_reiniciar_la_demo(base_demo, monkeypatch):
    from app import demo

    monkeypatch.delenv("DEMO", raising=False)
    assert demo.sembrar() == 0  # sin DEMO no hace nada
    assert demo.reiniciar() == 1
    monkeypatch.setenv("DEMO", "true")
    assert demo.reiniciar() == 1  # sin la marca no borra
    monkeypatch.delenv("DEMO_PASSWORD")
    assert demo.reiniciar() == 1  # sin lo necesario para reconstruir, tampoco
    monkeypatch.setenv("DEMO_PASSWORD", "demo-clave-larga")

    assert demo.sembrar() == 0
    with base_demo.connect() as c:
        productos, codigos, demo_ok = c.execute(
            text(
                "SELECT (SELECT count(*) FROM productos), (SELECT count(*) FROM "
                "productos_codigos), (SELECT es_demo AND NOT debe_cambiar_password "
                "FROM usuarios WHERE email = 'demo@hideldev.example')"
            )
        ).one()
        descuadrados = c.execute(
            text(
                "SELECT count(*) FROM productos p WHERE p.stock <> "
                "(SELECT sum(cantidad) FROM movimientos_stock m WHERE m.producto_id = p.id)"
            )
        ).scalar()
        ventas, dias, pagadas, con_saldo, vencidas = c.execute(
            text(
                "SELECT count(*), count(DISTINCT fecha), "
                "count(*) FILTER (WHERE saldo_usd = 0), count(*) FILTER (WHERE saldo_usd > 0), "
                "count(*) FILTER (WHERE saldo_usd > 0 AND fecha_vencimiento < CURRENT_DATE) "
                "FROM ventas"
            )
        ).one()
        bajo_minimo = (
            c.execute(
                text(
                    "SELECT nombre FROM productos WHERE stock < stock_minimo AND nombre IN "
                    "('Jugo de naranja 1 L', 'Aceite vegetal 1 L', 'Lavaplatos líquido 750 ml')"
                )
            )
            .scalars()
            .all()
        )
        cruzaron = c.execute(
            text(
                "SELECT count(*) FROM productos p WHERE p.stock < p.stock_minimo AND "
                "EXISTS (SELECT 1 FROM venta_items i WHERE i.producto_id = p.id)"
            )
        ).scalar()
        stock_cafe = c.execute(
            text("SELECT stock FROM productos WHERE nombre = 'Café molido 500 g'")
        ).scalar()
        por_verificar, fondo = c.execute(
            text(
                "SELECT (SELECT count(*) FROM pagos p WHERE NOT EXISTS "
                "(SELECT 1 FROM verificaciones_pago v WHERE v.pago_id = p.id)), "
                "(SELECT sum(monto_usd) FROM movimientos_caja WHERE tipo = 'ajuste')"
            )
        ).one()
        sembrada_el = c.execute(
            text("SELECT valor FROM configuracion WHERE clave = 'demo_sembrada_el'")
        ).scalar()
    assert productos == len(demo.CATALOGO)
    assert codigos == len(demo.CATALOGO) - len(demo.SIN_CODIGO) + 3
    assert demo_ok is True
    # Un mes de ventas de ejemplo, con el stock cuadrado contra el kárdex: unas pagadas,
    # otras con saldo (y algunas ya vencidas, para que Cobranza tenga qué mostrar).
    assert descuadrados == 0
    assert ventas >= 40 and dias == demo.DIAS_DE_HISTORIA
    assert pagadas > 0 and con_saldo > 0 and vencidas > 0
    # Las alertas de stock siguen: los que empiezan bajo mínimo no se venden, y lo que
    # se vende nunca baja del mínimo.
    assert len(bajo_minimo) == 3 and cruzaron == 0
    assert stock_cafe == 14  # el del catálogo es el de hoy, después del mes de ventas
    assert por_verificar == demo.PAGOS_POR_VERIFICAR
    assert fondo == Decimal(demo.FONDO_INICIAL_USD)
    assert sembrada_el == demo.hoy_local().isoformat()
    assert demo.sembrar() == 0  # segunda vez: no duplica

    # Con un salto de línea al final (como lo deja un cuadro de texto) y en un arranque
    # posterior, la clave queda sincronizada y sin los bordes.
    from app.core.seguridad import verificar_y_actualizar

    monkeypatch.setenv("DEMO_PASSWORD", "  OtraClaveDemo1\n")
    assert demo.sembrar() == 0
    with base_demo.connect() as c:
        h = c.execute(
            text("SELECT password_hash FROM usuarios WHERE email = 'demo@hideldev.example'")
        ).scalar()
    assert verificar_y_actualizar("OtraClaveDemo1", h)[0]
    monkeypatch.setenv("DEMO_PASSWORD", "demo-clave-larga")

    # Se ensucia y se reinicia: vuelve al estado sembrado.
    with base_demo.begin() as c:
        c.execute(text("UPDATE productos SET stock_minimo = 999"))
    assert demo.reiniciar() == 0
    with base_demo.connect() as c:
        assert c.execute(text("SELECT max(stock_minimo) FROM productos")).scalar() < 999
        assert c.execute(text("SELECT count(*) FROM productos")).scalar() == len(demo.CATALOGO)
        assert c.execute(text("SELECT count(*) FROM ventas")).scalar() == ventas


def test_la_demo_se_reconstruye_al_cambiar_el_dia(base_demo, monkeypatch):
    from app import demo
    from app.cli import _inicializar_admin
    from app.core.seguridad import hashear_password, verificar_y_actualizar

    monkeypatch.setenv("DEMO", "true")
    assert _inicializar_admin() == 0  # como el arranque, antes de preparar la demo
    assert demo.preparar() == 0  # base nueva: siembra
    with base_demo.begin() as c:
        c.execute(text("UPDATE productos SET stock_minimo = 999"))
        # La administración ya cambió su clave inicial: el reinicio no se la devuelve.
        c.execute(
            text(
                "UPDATE usuarios SET password_hash = :h, debe_cambiar_password = FALSE "
                "WHERE email = 'admin@hideldev.example'"
            ),
            {"h": hashear_password("la-clave-nueva-de-hidel")},
        )
    assert demo.le_toca_reiniciar() is False
    assert demo.preparar() == 0  # mismo día: no borra nada
    with base_demo.connect() as c:
        assert c.execute(text("SELECT min(stock_minimo) FROM productos")).scalar() == 999

    # Al día siguiente (o una demo sembrada antes de que existiera la fecha) toca.
    with base_demo.begin() as c:
        c.execute(text("DELETE FROM configuracion WHERE clave = 'demo_sembrada_el'"))
        c.execute(
            text(
                "INSERT INTO captacion.prospectos (nombre, correo, whatsapp, negocio, "
                "tipo_negocio, pais, acepta_contacto) VALUES ('Ana', 'ana@ejemplo.com', "
                "'+584141234567', 'Bodega', 'Otro', 'Venezuela', TRUE)"
            )
        )
    assert demo.le_toca_reiniciar() is True
    demo.reiniciar_si_toca()  # el trabajo nocturno
    assert demo.le_toca_reiniciar() is False
    with base_demo.connect() as c:
        assert c.execute(text("SELECT max(stock_minimo) FROM productos")).scalar() < 999
        h, cambiar = c.execute(
            text(
                "SELECT password_hash, debe_cambiar_password FROM usuarios "
                "WHERE email = 'admin@hideldev.example'"
            )
        ).one()
    assert verificar_y_actualizar("la-clave-nueva-de-hidel", h)[0]
    assert cambiar is False
    # Los interesados sobreviven al reinicio: viven fuera del esquema que se borra.
    with base_demo.connect() as c:
        assert c.execute(text("SELECT count(*) FROM captacion.prospectos")).scalar() == 1

    # Sin DEMO, o en una base sin la marca, nunca toca.
    monkeypatch.delenv("DEMO")
    assert demo.le_toca_reiniciar() is False
    assert demo.preparar() == 0


def test_la_demo_no_toca_precios_tasas_ni_fusiona(cliente_api, token, token_demo):
    a = _alta(cliente_api, token, _ean_nuevo()).json()["producto_id"]
    b = _alta(cliente_api, token, _ean_nuevo()).json()["producto_id"]
    respuestas = [
        cliente_api.post(
            "/api/v1/ajustes/politica",
            headers=token_demo,
            json={
                "clave": "GANANCIA_DIVISA",
                "valor": "-1",
                "desde": "2026-12-01",
                "motivo": "sabotaje",
            },
        ),
        cliente_api.post(
            "/api/v1/ajustes/tasas",
            headers=token_demo,
            json={"fecha": "2026-12-01", "fuente": "bcv", "valor": "1", "motivo": "sabotaje"},
        ),
        cliente_api.post(
            f"/api/v1/productos/{a}/fusionar",
            headers=token_demo,
            json={"destino_id": b, "motivo": "sabotaje"},
        ),
    ]
    for r in respuestas:
        assert r.status_code == 403, r.text


# ------------------------------------------------- «Probar la demo» desde el sitio
def _registro(**cambios) -> dict:
    datos = {
        "nombre": "Ana Pérez",
        "correo": f"ana-{uuid4().hex[:8]}@ejemplo.com",
        "whatsapp": "+58 414-123 4567",
        "negocio": "Bodega Ana",
        "tipo_negocio": "Bodega o abasto",
        "pais": "Venezuela",
        "acepta_contacto": True,
    }
    return {**datos, **cambios}


@pytest.fixture(autouse=True)
def _limites_limpios():
    """El límite de intentos vive en memoria: cada test empieza sin intentos previos."""
    from app.api.v1 import auth

    for limite in (auth._REGISTROS_POR_IP, auth._REGISTROS_TOTALES, auth._FICHAS_POR_IP):
        limite._marcas.clear()
    yield


def _marca_demo(engine_api, poner: bool) -> None:
    with engine_api.begin() as c:
        if poner:
            c.execute(
                text(
                    "INSERT INTO configuracion (clave, valor) VALUES ('modo_demo', 'true') "
                    "ON CONFLICT (clave) DO UPDATE SET valor = 'true'"
                )
            )
        else:
            c.execute(text("DELETE FROM configuracion WHERE clave = 'modo_demo'"))


def test_probar_la_demo_exige_las_dos_llaves(cliente_api, engine_api, token_demo, monkeypatch):
    """Sin DEMO=true o sin la marca modo_demo, nadie entra sin clave."""
    try:
        monkeypatch.delenv("DEMO", raising=False)
        _marca_demo(engine_api, True)
        assert cliente_api.get("/api/v1/auth/demo").json()["disponible"] is False
        assert cliente_api.post("/api/v1/auth/demo", json=_registro()).status_code == 404

        monkeypatch.setenv("DEMO", "true")
        _marca_demo(engine_api, False)
        assert cliente_api.get("/api/v1/auth/demo").json()["disponible"] is False
        r = cliente_api.post("/api/v1/auth/demo", json=_registro())
        assert r.status_code == 404
        assert r.json()["codigo"] == "DEMO_NO_DISPONIBLE"
        assert "set-cookie" not in r.headers
    finally:
        _marca_demo(engine_api, False)


def test_probar_la_demo_entra_a_la_cuenta_demo_y_nada_mas(
    cliente_api, engine_api, token_demo, monkeypatch
):
    monkeypatch.setenv("DEMO", "true")
    try:
        _marca_demo(engine_api, True)
        disponible = cliente_api.get("/api/v1/auth/demo").json()
        assert disponible["disponible"] is True and "Venezuela" in disponible["paises"]
        # Sin registro no se entra.
        sin_datos = cliente_api.post("/api/v1/auth/demo", json={})
        assert sin_datos.status_code == 422 and "set-cookie" not in sin_datos.headers
        r = cliente_api.post("/api/v1/auth/demo", json=_registro())
        assert r.status_code == 200, r.text
        assert r.json()["ficha"]
        assert "zafiro_refresh=" in r.headers["set-cookie"]
        cabecera = {"Authorization": f"Bearer {r.json()['access_token']}"}

        yo = cliente_api.get("/api/v1/auth/yo", headers=cabecera).json()
        assert yo["es_demo"] is True
        # Lo delicado sigue cerrado para la cuenta demo.
        assert (
            cliente_api.post(
                "/api/v1/auth/cambiar-password",
                json={"password_actual": CLAVE, "password_nueva": "otra-clave-larga-123"},
                headers=cabecera,
            ).status_code
            == 403
        )
    finally:
        _marca_demo(engine_api, False)


def test_probar_la_demo_nunca_entra_a_una_cuenta_que_no_es_demo(
    cliente_api, engine_api, monkeypatch
):
    """Con DEMO_EMAIL apuntando a la administradora, igual no entra: no es `es_demo`."""
    monkeypatch.setenv("DEMO", "true")
    monkeypatch.setenv("DEMO_EMAIL", ADMIN_PROVISIONAL_EMAIL)
    with engine_api.begin() as c:
        c.execute(text("UPDATE usuarios SET activo = FALSE WHERE es_demo"))
    try:
        _marca_demo(engine_api, True)
        r = cliente_api.post("/api/v1/auth/demo", json=_registro())
        assert r.status_code == 404, r.text
    finally:
        _marca_demo(engine_api, False)
        with engine_api.begin() as c:
            c.execute(text("UPDATE usuarios SET activo = TRUE WHERE es_demo"))


def test_probar_la_demo_rechaza_otro_sitio_y_no_sirve_para_activar(
    cliente_api, engine_api, token_demo, monkeypatch
):
    monkeypatch.setenv("DEMO", "true")
    try:
        _marca_demo(engine_api, True)
        ajeno = cliente_api.post(
            "/api/v1/auth/demo", json=_registro(), headers={"Origin": "https://otro.example"}
        )
        assert ajeno.status_code == 422 and ajeno.json()["codigo"] == "ORIGEN_NO_PERMITIDO"
        propio = cliente_api.post(
            "/api/v1/auth/demo", json=_registro(), headers={"Origin": "http://testserver"}
        )
        assert propio.status_code == 200, propio.text

        # Con User-Agent «activacion», el refresh no queda marcado como código de
        # activación, y la cuenta demo tampoco se activa por esa vía.
        r = cliente_api.post(
            "/api/v1/auth/demo", json=_registro(), headers={"User-Agent": "activacion"}
        )
        assert r.status_code == 200
        refresh = r.cookies.get("zafiro_refresh")
        email = cliente_api.get(
            "/api/v1/auth/yo", headers={"Authorization": f"Bearer {r.json()['access_token']}"}
        ).json()["email"]
        canje = cliente_api.post(
            "/api/v1/usuarios/activar",
            json={"email": email, "codigo": refresh, "password_nueva": "una-clave-nueva-123"},
        )
        assert refresh
        assert canje.status_code == 422, canje.text
        with engine_api.connect() as c:
            assert (
                c.execute(
                    text(
                        "SELECT count(*) FROM refresh_tokens t JOIN usuarios u "
                        "ON u.id = t.usuario_id WHERE u.es_demo AND t.user_agent = 'activacion'"
                    )
                ).scalar()
                == 0
            )
    finally:
        _marca_demo(engine_api, False)


def test_el_registro_da_una_ficha_para_volver_y_la_administracion_controla_el_acceso(
    cliente_api, engine_api, token, token_demo, monkeypatch
):
    monkeypatch.setenv("DEMO", "true")
    admin = token
    correo = f"luis-{uuid4().hex[:8]}@ejemplo.com"
    try:
        _marca_demo(engine_api, True)
        datos = _registro(
            correo=f"  {correo.upper()} ",
            nombre='=HYPERLINK("http://x")',
            origen="instagram",
        )
        r = cliente_api.post("/api/v1/auth/demo", json=datos)
        assert r.status_code == 200, r.text
        ficha = r.json()["ficha"]

        # Vuelve con la ficha, sin formulario; una ficha inventada no entra.
        otra = cliente_api.post("/api/v1/auth/demo", json={"ficha": ficha})
        assert otra.status_code == 200 and otra.json()["ficha"] is None
        falsa = cliente_api.post("/api/v1/auth/demo", json={"ficha": "inventada"})
        assert falsa.status_code == 409 and falsa.json()["codigo"] == "FICHA_INVALIDA"

        lista = cliente_api.get("/api/v1/interesados", headers=admin, params={"buscar": "luis"})
        assert lista.status_code == 200, lista.text
        (fila,) = [i for i in lista.json()["interesados"] if i["correo"] == correo]
        assert fila["entradas"] == 2 and fila["whatsapp"] == "+584141234567"
        assert fila["origen"] == "instagram" and fila["bloqueado"] is False
        with engine_api.connect() as c:
            guardadas = (
                c.execute(
                    text(
                        "SELECT f.ficha_hash FROM captacion.fichas f JOIN captacion.prospectos p "
                        "ON p.id = f.prospecto_id WHERE p.correo = :c"
                    ),
                    {"c": correo},
                )
                .scalars()
                .all()
            )
        assert len(guardadas) == 1 and ficha not in guardadas[0]  # solo el hash

        # Otro, con el mismo correo (no se verifica): no reescribe los datos de la
        # persona ni le quita su ficha; solo le da acceso a su propio navegador.
        intruso = cliente_api.post(
            "/api/v1/auth/demo",
            json=_registro(correo=correo, nombre="Otro Nombre", whatsapp="+56 9 1111 2222"),
        )
        assert intruso.status_code == 200 and intruso.json()["ficha"] not in (None, ficha)
        assert cliente_api.post("/api/v1/auth/demo", json={"ficha": ficha}).status_code == 200
        lista = cliente_api.get("/api/v1/interesados", headers=admin, params={"buscar": "luis"})
        (fila,) = [i for i in lista.json()["interesados"] if i["correo"] == correo]
        assert fila["nombre"] == '=HYPERLINK("http://x")' and fila["whatsapp"] == "+584141234567"
        assert fila["entradas"] == 4

        # El CSV no deja pasar fórmulas que escribió un visitante (tampoco en ancho
        # completo) y el WhatsApp sale en dígitos, sin apóstrofo.
        with engine_api.begin() as c:
            c.execute(
                text("UPDATE captacion.prospectos SET negocio = '＝1+1' WHERE correo = :c"),
                {"c": correo},
            )
        csv_ = cliente_api.get("/api/v1/interesados/exportar.csv", headers=admin)
        assert csv_.status_code == 200 and "'=HYPERLINK" in csv_.text
        assert "'＝1+1" in csv_.text and ",584141234567," in csv_.text

        # La cuenta demo (también admin) nunca ve a los interesados.
        demo = token_demo
        assert cliente_api.get("/api/v1/interesados", headers=demo).status_code == 403
        assert cliente_api.get("/api/v1/interesados/exportar.csv", headers=demo).status_code == 403
        assert (
            cliente_api.put(
                f"/api/v1/interesados/{fila['id']}", json={"bloqueado": False}, headers=demo
            ).status_code
            == 403
        )

        # Bloqueado: ni con la ficha, ni registrándose otra vez con el mismo correo, ni
        # siguiendo en la sesión que tenía abierta.
        abierta = cliente_api.post("/api/v1/auth/demo", json={"ficha": ficha})
        cookie_abierta = abierta.cookies.get("zafiro_refresh")
        # Antes de bloquear, esa sesión se renueva sin problema (y rota la cookie).
        cliente_api.cookies.clear()
        cliente_api.cookies.set("zafiro_refresh", cookie_abierta, path="/api/v1/auth")
        antes = cliente_api.post("/api/v1/auth/refresh")
        assert antes.status_code == 200, antes.text
        cookie_abierta = antes.cookies.get("zafiro_refresh")
        cliente_api.cookies.clear()
        b = cliente_api.put(
            f"/api/v1/interesados/{fila['id']}",
            json={"bloqueado": True, "notas": "spam"},
            headers=admin,
        )
        assert b.status_code == 200 and b.json()["bloqueado"] is True
        cliente_api.cookies.clear()
        cliente_api.cookies.set("zafiro_refresh", cookie_abierta, path="/api/v1/auth")
        renovar = cliente_api.post("/api/v1/auth/refresh")
        cliente_api.cookies.clear()
        assert renovar.status_code == 401
        assert cliente_api.post("/api/v1/auth/demo", json={"ficha": ficha}).status_code == 409
        otra_vez = cliente_api.post("/api/v1/auth/demo", json=_registro(correo=correo))
        assert otra_vez.status_code == 403
        cliente_api.put(
            f"/api/v1/interesados/{fila['id']}", json={"bloqueado": False}, headers=admin
        )
        assert (
            cliente_api.post("/api/v1/auth/demo", json=_registro(correo=correo)).status_code == 200
        )
    finally:
        _marca_demo(engine_api, False)
        with engine_api.begin() as c:
            c.execute(text("DELETE FROM captacion.prospectos WHERE correo LIKE '%@ejemplo.com'"))


def test_el_registro_valida_frena_bots_y_bucles(cliente_api, engine_api, token_demo, monkeypatch):
    monkeypatch.setenv("DEMO", "true")
    try:
        _marca_demo(engine_api, True)
        for campo, malo in (
            ("correo", "sin-arroba"),
            ("whatsapp", "123"),
            ("pais", "Narnia"),
            ("tipo_negocio", "Cualquiera"),
            ("acepta_contacto", False),
        ):
            r = cliente_api.post("/api/v1/auth/demo", json=_registro(**{campo: malo}))
            assert r.status_code == 422 and r.json()["campo"] == campo, (campo, r.text)

        # El campo trampa: no abre la demo ni guarda nada.
        trampa = _registro(sitio_web="http://spam.example")
        r = cliente_api.post("/api/v1/auth/demo", json=trampa)
        assert r.status_code == 422 and "set-cookie" not in r.headers
        with engine_api.connect() as c:
            assert not c.execute(
                text("SELECT 1 FROM captacion.prospectos WHERE correo = :c"),
                {"c": trampa["correo"]},
            ).scalar()

        # Los inválidos y el campo trampa no gastan cupo: un bucle de basura no deja
        # afuera a nadie. Uno de registros válidos desde la misma IP choca con el límite.
        for _ in range(10):
            assert cliente_api.post("/api/v1/auth/demo", json={}).status_code == 422
        codigos = [
            cliente_api.post(
                "/api/v1/auth/demo", json=_registro(), headers={"X-Forwarded-For": "203.0.113.9"}
            ).status_code
            for _ in range(7)
        ]
        assert codigos[:5] == [200] * 5 and codigos[5:] == [429, 429]
    finally:
        _marca_demo(engine_api, False)
        with engine_api.begin() as c:
            c.execute(text("DELETE FROM captacion.prospectos WHERE correo LIKE '%@ejemplo.com'"))


def test_interesados_pide_que_la_administracion_cambie_la_clave_inicial(
    cliente_api, engine_api, token
):
    with engine_api.begin() as c:
        c.execute(
            text("UPDATE usuarios SET debe_cambiar_password = TRUE WHERE email = :e"),
            {"e": ADMIN_PROVISIONAL_EMAIL},
        )
    try:
        r = cliente_api.get("/api/v1/interesados", headers=token)
        assert r.status_code == 403 and "contraseña inicial" in r.json()["mensaje"]
    finally:
        with engine_api.begin() as c:
            c.execute(
                text("UPDATE usuarios SET debe_cambiar_password = FALSE WHERE email = :e"),
                {"e": ADMIN_PROVISIONAL_EMAIL},
            )


def test_la_auditoria_nunca_muestra_hashes_y_la_demo_no_importa(cliente_api, token_demo):
    filas = cliente_api.get(
        "/api/v1/auditoria/actividad", params={"tabla": "usuarios"}, headers=token_demo
    ).json()
    assert filas, "la alta de la cuenta demo deja auditoría de usuarios"
    for f in filas:
        for lado in (f["antes"], f["despues"]):
            if isinstance(lado, dict) and "password_hash" in lado:
                assert lado["password_hash"] == "[oculto]"

    r = cliente_api.post(
        "/api/v1/importaciones/excel",
        headers=token_demo,
        files={"archivo": ("x.xlsx", b"no-es-excel", "application/octet-stream")},
    )
    # En esta rama el importador ni se registra (404); si algún día se registra, la
    # cuenta demo igual queda fuera (403).
    assert r.status_code in (403, 404)
