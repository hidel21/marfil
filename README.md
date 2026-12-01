# Zafiro Shop

Sistema de gestión de Zafiro Shop, tienda de moda femenina: ventas al contado y a
crédito, cobranza, abonos con su verificación bancaria, caja, compras, gastos,
inventario por talla y color, recordatorios por WhatsApp, finanzas y auditoría.

Es la rama `zafiro` del sistema Marfil, adaptada a otra empresa: su marca (gema
champán sobre esmeralda, Cormorant Garamond y Jost), una sola dueña (Ariana Valbuena),
prendas con atributos administrables y su propia base de datos.

## Piezas

| Carpeta | Qué es |
|---|---|
| `backend/` | API FastAPI + SQLAlchemy, migraciones Alembic (Postgres) |
| `frontend/` | Next.js exportado como sitio estático, servido por la misma API |
| `scripts/generar_manual.py` | Genera `docs/Manual-Zafiro-Shop.pdf` |
| `scripts/generar_marca.py` | Genera los PNG de la gema (ícono, recibos, manual) |

## Ejecución local

```bash
python3 -m venv .venv && source .venv/bin/activate
pip install -e './backend[dev]'

export DATABASE_URL="postgresql://usuario:clave@localhost:5432/zafiro"
export ADMIN_EMAIL="ariana@ejemplo.com" ADMIN_INITIAL_PASSWORD="una-clave-larga"
cd backend
alembic upgrade head
python -m app.cli inicializar-admin
uvicorn app.main:app --reload

cd ../frontend && npm ci && npm run dev
```

`DATABASE_URL` se lee solo de la variable de entorno o de `.env`. A diferencia de
Marfil, no hay respaldo en `.streamlit/secrets.toml`.

## Despliegue

Render + Neon, cada uno con su propio proyecto. Paso a paso en
[DESPLIEGUE.md](DESPLIEGUE.md).
