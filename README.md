# Cuadra, por Hideldev

Sistema de inventario y ventas para comercios, con **lectura de códigos QR y de barras**
desde la cámara del teléfono o de la computadora, o con una lectora USB o Bluetooth.

Se llamó «Hideldev Stock» hasta el 21/12/2026: por eso la rama, el servicio de Render,
los nombres de paquete y las claves del navegador conservan `hideldev-stock`.

Es la rama `hideldev-stock` del sistema Marfil, construida sobre la rama `zafiro`:
hereda ventas al contado y a crédito, cobranza, caja, compras, gastos, finanzas y
auditoría, y agrega el escáner, las etiquetas imprimibles y el modo de demostración.

## Lo nuevo de esta rama

| Pantalla | Qué hace |
|---|---|
| **Escanear productos** (`/inventario/escanear`) | Cada lectura suma una unidad a una lista; al confirmar, todo entra al inventario en un solo movimiento. Un código desconocido abre el alta del producto con el código ya cargado, o permite asignarlo a uno existente. Modo «Consultar» para ver precio y existencias sin tocar nada. |
| **Etiquetas con código** (`/inventario/etiquetas`) | Imprime EAN-13, UPC, Code 128 o QR de cada producto. A lo que no tiene código le asigna un QR interno (`HS-000123`). Sirve también como hoja de prueba del escáner. |

Detalles que importan:

- **Formatos:** QR, EAN-13, EAN-8, UPC-A, UPC-E, Code 128, Code 39, Code 93, ITF,
  Codabar y Data Matrix. Usa `BarcodeDetector` nativo si el navegador lo trae y, si
  no, ZXing en WebAssembly. Los `.wasm` se sirven desde la propia app, sin CDN.
- **El mismo producto, aunque la lectora lo entregue distinto:** los EAN/UPC válidos
  se guardan como GTIN-14 (`app/services/codigos.py`).
- **Nunca se cuenta dos veces:** la misma etiqueta quieta frente a la cámara no suma,
  y cada envío lleva una clave de idempotencia (un reintento devuelve lo ya guardado).
- **La cámara exige HTTPS** (o `localhost`). Render lo da.

## Piezas

| Carpeta | Qué es |
|---|---|
| `backend/` | API FastAPI + SQLAlchemy, migraciones Alembic (Postgres) |
| `backend/app/demo.py` | Siembra y reinicio de la instalación de demostración |
| `frontend/` | Next.js exportado como sitio estático, servido por la misma API |

## Ejecución local

```bash
python3 -m venv .venv && source .venv/bin/activate
pip install -e './backend[dev]'

export DATABASE_URL="postgresql://usuario:clave@localhost:5432/hideldev_stock"
export ADMIN_EMAIL="admin@ejemplo.com" ADMIN_INITIAL_PASSWORD="una-clave-larga"
# Opcional, para tener datos de ejemplo y la cuenta demo:
export DEMO=true DEMO_EMAIL="demo@ejemplo.com" DEMO_PASSWORD="otra-clave-larga"
cd backend
alembic upgrade head
python -m app.cli inicializar-admin
python -m app.cli sembrar-demo
uvicorn app.main:app --reload

cd ../frontend && npm ci && npm run dev
```

## Despliegue

Render + Neon, con base y servicio propios. Paso a paso en [DESPLIEGUE.md](DESPLIEGUE.md).
