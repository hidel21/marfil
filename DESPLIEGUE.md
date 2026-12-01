# Despliegue de Zafiro Shop

Zafiro Shop corre igual que Marfil, pero **con su propia base y su propio servicio**:

```text
Navegador ──HTTPS──> Render «zafiro-shop» (Next estático + FastAPI) ──TLS──> Neon «zafiro-shop»
```

Se despliega desde la rama `zafiro`. Al arrancar, el contenedor:

1. aplica todas las migraciones (`alembic upgrade head`), que en una base vacía crean
   todas las tablas, la socia Ariana Valbuena, los atributos Talla y Color y la
   configuración inicial;
2. activa una sola vez la cuenta de la administradora con `ADMIN_EMAIL`,
   `ADMIN_NOMBRE` y `ADMIN_INITIAL_PASSWORD` (`python -m app.cli inicializar-admin`).
   En los reinicios siguientes no toca nada;
3. levanta la app.

No hay que correr nada a mano: las tablas «se suben solas» en el primer despliegue.

> **Lo más importante de toda esta guía:** el `DATABASE_URL` de Zafiro tiene que ser el
> del proyecto de Neon **de Zafiro**. Si se pega el de Marfil, el primer arranque
> migraría y sembraría la base de la otra empresa.

## 1. Crear la base en Neon

1. En [Neon](https://console.neon.tech/), **New project** (no una rama ni una base dentro
   del proyecto de Marfil). Nombre: `zafiro-shop`.
2. Región: la de EE. UU. Este más cercana a `virginia` de Render.
3. En **Connect**, elige la conexión **directa** (no la *pooled*) y copia la cadena con
   `sslmode=require`. El backend convierte solo `postgresql://` a
   `postgresql+psycopg://`.
4. No crees tablas a mano. La base tiene que estar vacía.

## 2. Crear el servicio en Render

Opción recomendada, con el blueprint del repositorio:

1. En [Render](https://dashboard.render.com/), **New → Blueprint**.
2. Elige el repositorio y la rama **`zafiro`**. Render lee `render.yaml` y propone el
   servicio `zafiro-shop`.
3. Completa las variables que el blueprint deja en blanco:

| Variable | Valor |
|---|---|
| `DATABASE_URL` | La cadena de Neon del paso 1 |
| `ADMIN_EMAIL` | El correo real de Ariana |
| `ADMIN_INITIAL_PASSWORD` | Una clave inicial larga (mínimo 8 caracteres). Ariana la cambia al entrar |

`ADMIN_NOMBRE`, `JWT_SECRET`, `JOB_SECRET` y el resto ya vienen en el blueprint.

4. **Apply**. El primer build tarda unos minutos (compila el frontend y descarga las
   fuentes Cormorant Garamond y Jost).
5. Si Render le asigna una URL distinta de `https://zafiro-shop.onrender.com`, corrige
   `CORS_ORIGENES` en el panel con la URL real y vuelve a desplegar.

## 3. Comprobar que quedó bien

- `https://<tu-url>/api/salud` responde `"ok": true` y `"revision_db": "0017"`.
- En el log del primer arranque aparece `Administradora activada: <correo>`. En los
  siguientes, `Administradora ya inicializada.`
- Ariana entra en `/login` con su correo y la clave inicial.

## 4. Primeros pasos de Ariana

1. **Ajustes → Mi contraseña**: cambiar la clave inicial.
2. **Ajustes → Datos de pago**: banco, documento y teléfono. Sin esto no salen los
   recordatorios de cobro.
3. **Ajustes → Política de precios**: la semilla trae los márgenes de Marfil (+70 % en
   divisa, +120 % a tasa BCV). Hay que poner los de la tienda.
4. **Ajustes → Atributos de producto**: revisar tallas y colores, y agregar los que
   falten.
5. **Socios → capital**: cargar el capital invertido, si se quiere ver el reparto por
   capital (con una sola socia le corresponde el 100 % de todos modos).

## Lo que esta rama NO trae (a propósito)

- **El importador del Excel de Marfil.** Ni la API, ni la pantalla, ni el workflow: ese
  libro es de otra empresa.
- **Los workflows de respaldo y operación diaria** (`backup.yml`, `cron.yml`). Usaban los
  secretos de Marfil, y GitHub solo ejecuta los programados desde la rama por defecto,
  así que en `zafiro` no correrían igual. Las tasas no los necesitan: la app las trae
  sola cuando hacen falta.

## Respaldos

Hoy Zafiro no tiene respaldo automático. Hasta resolverlo:

- Neon guarda un historial corto para restaurar en el plan gratuito; revísalo en el
  panel del proyecto.
- Para tener respaldos programados como Marfil hay que, o pasar Zafiro a un
  repositorio propio (donde su `backup.yml` corra desde su rama por defecto, con sus
  propios secretos), o agregar ese workflow en `main` apuntando a secretos
  `ZAFIRO_*` separados. En los dos casos, la cuenta de GitHub tiene que tener la
  facturación al día: hoy está bloqueada y no corre ningún workflow.

## Rama o repositorio propio

Empezar en la rama `zafiro` es suficiente para desplegar. Si Zafiro va a vivir
independiente (otra dueña, otros accesos), conviene moverlo a un repositorio propio:

- el historial de esta rama incluye el de Marfil, con sus datos y su código;
- los secretos, los permisos y los workflows programados quedan separados de verdad;
- la revisión `0002` es distinta en cada rama: **nunca hay que mezclar `zafiro` con
  `main` ni intercambiar bases entre ellas.**

## Verificación local

```bash
cd backend
ruff check .
pytest -q

cd ../frontend
npm ci
npm run check
```
