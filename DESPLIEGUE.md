# Despliegue de Cuadra (demo)

```text
Navegador ──HTTPS──> Render «hideldev-stock-demo» (Next estático + FastAPI) ──TLS──> Neon «hideldev-stock-demo»
```

Se despliega desde la rama `hideldev-stock`. Al arrancar, el contenedor:

1. aplica las migraciones (`alembic upgrade head`): en una base vacía crea todas las
   tablas, la cuenta de administración bloqueada y la configuración inicial;
2. activa una sola vez la cuenta de administración con `ADMIN_EMAIL`, `ADMIN_NOMBRE`
   y `ADMIN_INITIAL_PASSWORD` (`python -m app.cli inicializar-admin`);
3. con `DEMO=true`, prepara la demo (`python -m app.cli preparar-demo`): la primera
   vez siembra el negocio ficticio «Comercial Demo» (24 productos con sus códigos, 5
   clientes, un mes de ventas y cobros de ejemplo) y la cuenta demo `DEMO_EMAIL` /
   `DEMO_PASSWORD`. Se niega si la base ya tiene productos o ventas. Si la demo es de
   otro día, la reconstruye (ver «Reinicio diario»);
4. levanta la app.

> **Lo más importante:** el `DATABASE_URL` tiene que ser el del proyecto de Neon **de
> la demo**. Nunca el de Marfil ni el de Zafiro.

## 1. Base en Neon

1. [Neon](https://console.neon.tech/) → **New project** (proyecto nuevo, no una rama de
   otro). Nombre: `hideldev-stock-demo`. Región: EE. UU. Este.
2. **Connect** → conexión **directa** (no *pooled*), con `sslmode=require`. Copiar la
   cadena.

## 2. Servicio en Render

1. [Render](https://dashboard.render.com/) → **New → Blueprint** → repositorio
   `marfil`, rama **`hideldev-stock`**. Render lee `render.yaml`.
2. Completar a mano (nunca van en el repositorio, que es público):

| Variable | Valor |
|---|---|
| `DATABASE_URL` | La cadena de Neon del paso 1 |
| `ADMIN_EMAIL` | Tu correo (la cuenta de administración real) |
| `ADMIN_INITIAL_PASSWORD` | Clave inicial larga; el sistema pide cambiarla al entrar |
| `DEMO_PASSWORD` | La clave de la cuenta demo, la que se comparte con los interesados |

3. **Apply**. Si la URL no es `https://hideldev-stock-demo.onrender.com`, corregir
   `CORS_ORIGENES` con la real y volver a desplegar.

## 3. Comprobar

- `https://<url>/api/salud` → `"ok": true` y `"revision_db": "0018"`.
- En el log: `Administración activada: …` y `Demo sembrada: 24 productos…`.
- Entrar con la cuenta demo, ir a **Escanear** desde el teléfono y escanear un código
  de **Etiquetas** abierto en la computadora.

## La cuenta demo

Es un administrador con `es_demo = true`: usa todo (escáner, ventas, reportes) salvo
cambiar su contraseña, crear o desactivar usuarios y cambiar los datos de cobro. La
regla vive en `app/api/deps.py` (`FueraDeDemo`) y se lee de la base en cada pedido.

**Cambiar su clave:** editar `DEMO_PASSWORD` en Render (Environment) y guardar. En
cada arranque la clave de la cuenta demo se sincroniza con esa variable, sin
espacios ni saltos de línea en los bordes.

**Volver a dejarla como nueva** (borra la base de la demo entera y la re-siembra).
Render Free no tiene consola, así que se corre desde una máquina con el `DATABASE_URL`
de Neon:

```bash
cd backend
DEMO=true DATABASE_URL="<cadena de Neon de la demo>" \
ADMIN_EMAIL=... ADMIN_INITIAL_PASSWORD=... DEMO_EMAIL=demo@hideldev.example DEMO_PASSWORD=... \
python -m app.cli reiniciar-demo
```

Solo funciona si la base tiene la marca `configuracion.modo_demo`, que pone
`sembrar-demo`: una base real nunca la tiene, así que no se puede borrar por error.

**Reinicio diario.** Los visitantes modifican la demo y sus ventas de ejemplo están
fechadas hacia atrás desde el día en que se sembró, así que se reconstruye sola una vez
al día (la fecha queda en `configuracion.demo_sembrada_el`):

- al arrancar, si la demo es de otro día (en Render Free el servicio se duerme sin
  visitas, así que casi siempre ocurre aquí);
- a las 4:00 (`ZONA_HORARIA`), si la app está despierta. Es un trabajo propio de la
  demo: no depende de `JOBS_HABILITADOS`.

El reinicio conserva la clave de la cuenta de administración si ya se cambió la
inicial. Necesita `ADMIN_EMAIL`, `ADMIN_INITIAL_PASSWORD` y `DEMO_PASSWORD` en el
entorno: si falta alguna, no borra nada y la demo sigue como estaba.

**Registro para entrar e «Interesados».** Para abrir la demo, el visitante deja
nombre, correo, WhatsApp, negocio, tipo de negocio y país, y acepta que lo contacten.
Su navegador recibe una ficha y las próximas visitas entran directo. La administración
(nunca la cuenta demo) los ve en **Interesados**: cuándo se registró, por dónde llegó
(`/demo?utm_source=instagram` queda como origen), cuántas veces entró, y puede
bloquear a alguien (le corta también la sesión abierta) o exportar un CSV.

- Viven en el esquema `captacion` de la base de la demo, que el reinicio diario no
  borra (migración 0019).
- Un registro con un correo que ya existe no cambia los datos de esa persona: el
  correo no se verifica.
- Límites: 5 registros válidos cada 10 minutos por IP y 60 en total; los formularios
  inválidos no gastan cupo. La IP sale del primer valor de `X-Forwarded-For`, que se
  puede falsear: el techo global es el que manda.
- Para ver Interesados, la administración tiene que haber cambiado la clave inicial.

## Hacia un SaaS con cobro mensual

Recomendación (revisada con Astra): **una base por cliente**, no una base compartida.
El sistema tiene triggers, vistas y auditoría que hoy suponen una sola empresa por
base; pasar a `tenant_id` + RLS obligaría a reescribir claves, vistas y auditoría.
Lo que ya queda preparado en esta rama:

- `configuracion.empresa_uuid`: identificador estable de cada instalación;
- la marca y el nombre del negocio son configuración, no código;
- semilla de identidad genérica y siembra de demo separada;
- servicios de inventario transaccionales y reutilizables (`app/services/inventario.py`).

Lo que falta para cobrar: un **registro central** (otra app, otra base) con empresas,
planes y suscripciones, que dé de alta una base de Neon por cliente, corra las
migraciones y los respaldos, y habilite o suspenda el acceso según el pago. Ese
registro no debe mezclarse con las cuentas por cobrar de cada negocio.

## Verificación local

```bash
cd backend && ruff check . && pytest -q
cd ../frontend && npm ci && npm run check
```
