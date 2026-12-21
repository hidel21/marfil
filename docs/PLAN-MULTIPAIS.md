# Plan técnico: Hideldev Stock multipaís

- Rama base: `hideldev-stock`, migración vigente `0018`.
- Países: Venezuela, Argentina, Perú, Colombia y Chile.
- Estado: **plan revisado** (21/12/2026), con la revisión independiente de Astra (GPT-6-Astra) incorporada; ver §7. Nada de esto está implementado.

## 1. Punto de partida

Hoy el sistema es venezolano por construcción. Esto es lo que lo ata y dónde está:

| Tema | Hoy | Dónde |
|---|---|---|
| Moneda contable | Todo en USD: ~50 columnas `*_usd` en ventas, venta_items, cuotas, pagos, compras, gastos, movimientos_caja y unas 18 vistas | `models/*.py`, `db/sql/vistas.sql`, migraciones 0004–0017 |
| Monedas | Enum Postgres `moneda` = USD, VES, USDT | `models/enums.py:45`, migración 0001 |
| Canales de pago | Enum `canal_pago` venezolano (pago móvil, Zelle, Binance…) y listas paralelas | `enums.py:51`, `services/pagos.py:33-49`, `frontend/src/lib/canales.ts` |
| Tasas | `tipo_tasa` = bcv, binance, usdt_ve, paralelo (más euro y euro_paralelo en la base); DolarAPI Venezuela y Binance P2P VES; `UNIQUE (fecha, tipo)` | `integrations/tasas/*`, `jobs/operativos.py`, `models/tasa.py:37` |
| Regla de tasa | CHECK: una moneda distinta de USD exige `tasa_aplicada > 1` | `models/pago.py:56`, 0005:431, `services/pagos.py:87` |
| Redondeo | Siempre 2 decimales (`cuantizar`, JSON con `%.2f`) | `core/dinero.py:25`, `api/respuestas.py:29-52`, `schemas/comun.py:22` |
| Conciliación | `round(monto_moneda / tasa, 2)` con tolerancia de 0,01 | `db/sql/vistas.sql:170-185` |
| Precios | GANANCIA_BCV / GANANCIA_DIVISA: toda moneda distinta de VES se trata como divisa | `services/precios.py:140-155`, vista `v_precio_vigente` (versión vigente en 0017) |
| Moneda original de compras y gastos | Columna `monto_bs`; `v_caja_movimientos` deduce VES si `monto_bs` no es NULL | `models/compra.py:121,138,162`, 0016:55-63 |
| Inmutabilidad del libro de pagos | `fn_pagos_inmutable` protege los campos **por nombre** (`'monto_usd'`…) | `db/sql/triggers_saldo.sql:18` |
| Cuotas | `fn_cuotas_suman_total`, CONSTRAINT TRIGGER DEFERRABLE INITIALLY DEFERRED | 0005:552-578 (fuera de `triggers_saldo.sql`) |
| Columnas generadas | `subtotal_usd`, `ganancia_usd`, `desviacion_pct` (venta_items); `diferencia_usd` (lotes); una en recordatorios | `models/venta.py:169-187`, `compra.py:86`, `recordatorio.py:172` |
| Teléfono | Solo +58 y operadoras venezolanas | `core/normalizacion.py:21-91`, `frontend/src/lib/formato.ts:55` |
| Datos de pago | Cédula/RIF, 22 bancos venezolanos, móvil 04xx | `api/v1/ajustes.py:21-80` |
| Zona horaria | `America/Caracas` en `config.py:37`, `formato.ts:68` y la semilla; las vistas usan `CURRENT_DATE` y la sesión no fija la zona | `db/session.py` |
| Impuestos | No existen (ni IVA ni IGTF) | — |
| Documento del cliente | No existe | `models/cliente.py` |
| Mensajes | Plantillas con «Bs.», «tasa BCV», «pago móvil» | `seeds/plantillas_mensaje.yaml`, `services/plantillas.py` |
| Frontend | `usd()` en `en-US` con `$`, `bs()` en `es-VE`; 25 a 30 archivos con BCV, Bs., pago móvil o Zelle | `frontend/src/lib/dinero.ts`; páginas de ventas, abonos, caja, gastos, compras, productos y ajustes |
| Capa Streamlit | Triggers de compatibilidad que escriben `'BCV'` y deducen VES; ventas y productos todavía escriben columnas legacy | `db/sql/compat_streamlit.sql`, `services/ventas.py:255-260`, `api/v1/productos.py:160` |

## 2. Fase 0: errores que ya existen

1. **Un pago por el canal USDT nunca se puede guardar.**
   - `services/pagos.py:206-208` lo registra con moneda `USDT` y tasa 1.
   - El CHECK `tasa_coherente_con_moneda` exige tasa > 1 para cualquier moneda distinta de USD.
   - Lo confirmé con la definición del CHECK en la base local, y Astra también lo confirmó.
   - Corrección: permitir cualquier tasa positiva y registrar el 1:1 de USDT como una política explícita, sin tratar USDT como si fuera USD. Hay que corregir también la validación manual `tasa_manual <= 1` de `pagos.py:87`.
   - Afecta también a `zafiro`.
2. **Los enums de Python no coinciden con la base.** `TipoTasa` no tiene `euro` ni `euro_paralelo`, y `OrigenTasa` no tiene `api_binance`. Los tres se agregaron en la migración 0011.
3. **La zona horaria de la sesión de Postgres no se fija.**
   - Las vistas calculan `CURRENT_DATE` en la zona del servidor de base de datos, no en la del negocio.
   - Corrección: fijarla por transacción con `set_config('TimeZone', …, true)` en el `after_begin` que ya existe en `db/session.py`, igual que las otras variables de contexto.

## 3. Decisiones de diseño

### D1. Moneda base por instalación, fijada al inicializar

Cada cliente tiene su propia base de datos, así que la moneda contable es una constante de cada instalación.

- **Qué moneda:** USD en Venezuela, como hoy. En los demás países ARS, PEN, COP o CLP, o USD si el negocio lo prefiere.
- **Cuándo se fija:** en `inicializar --pais XX`, **antes de cargar cualquier importe**. No basta con fijarla antes del primer movimiento, porque los productos ya traen costos y precios.
- **Dónde vive:** en `configuracion.moneda_base`. Un trigger impide modificarla o borrarla.
- **Instalaciones existentes** (la demo actual) quedan en USD, sin ninguna conversión.

### D1-bis. Renombrar `*_usd` a `*_base`

Una columna `saldo_usd` que guarda pesos chilenos es una fuente segura de errores. Se renombran con una migración dedicada, en una ventana de mantenimiento de cada instalación, y el backend y el frontend se despliegan juntos. No se hace escritura doble: las versiones viejas y nuevas no van a convivir.

Cuidados obligatorios en esa migración:

1. **`fn_pagos_inmutable`.** Hay que actualizar su lista de campos (`monto_base` y los campos nuevos del par de tasa), y una prueba debe demostrar que modificar cada uno de ellos se rechaza. Sin esto, el libro de pagos pierde la protección sin que nadie lo note.
2. **Funciones PL/pgSQL.** Un `RENAME` no reescribe sus cuerpos. Hay que reescribir `fn_recalcular_totales_venta`, `fn_recalcular_saldo_venta`, `fn_pagos_actualizan_saldo`, `fn_cuotas_suman_total` (0005) y `fn_recalcular_subtotal_lote`. `fn_cuotas_suman_total` debe conservar `CONSTRAINT TRIGGER DEFERRABLE INITIALLY DEFERRED`, y sus variables `numeric(14,2)` pasan a `numeric(18,2)`.
3. **Vistas.** Un `RENAME` tampoco cambia los nombres de las columnas que devuelven. Se recrean las **versiones vigentes**: la de caja viene de 0016 y la de precios de 0017.
4. **Ampliar `numeric(14,2)` a `numeric(18,2)`.**
   - Antes hay que retirar las vistas y las columnas generadas que dependen de esas columnas, incluida `desviacion_pct` aunque no termine en `_usd`, y reconstruirlas en orden.
   - Recrear una columna GENERATED STORED reescribe la tabla. Hay que medir el bloqueo con la versión real de Postgres.
5. **SQL compartido.** No se edita ningún archivo de `db/sql/` que carguen las migraciones viejas (0001, 0005 y 0006 los leen). Si se cambiaran, `alembic upgrade head` dejaría de funcionar al crear una base desde cero. Cada versión nueva va en un archivo nuevo, por ejemplo `triggers_saldo_v2.sql`.
6. Si la migración corre después de escribir datos en la misma transacción, primero hay que ejecutar `SET CONSTRAINTS ALL IMMEDIATE`.

### D2. Monedas como datos

- **Tabla `monedas`:** `codigo` (ISO 4217, más USDT), `nombre`, `simbolo`, `decimales` y `locale_formato`.
  - `decimales` es la precisión **contable**: CLP 0, y las demás 2.
  - El COP se queda con 2 decimales. Redondear el efectivo a pesos enteros es otra regla (ver D7-bis), no un cambio de precisión.
- **Migración del enum:** el enum `moneda` pasa a `varchar(8)` con FK a `monedas`, en este orden:
  1. sembrar todos los valores que ya existen;
  2. retirar las vistas dependientes;
  3. cambiar el tipo de las columnas;
  4. adaptar los defaults, los CHECK y los casts (`compat_streamlit.sql:85`, `pagos.py:112`);
  5. recrear las vistas;
  6. validar la FK;
  7. eliminar el tipo enum, al final.
- **Redondeo:** `cuantizar(valor, moneda)` redondea según `monedas.decimales`. El JSON deja de fijar 2 decimales y cada monto viaja con su moneda.

### D3. Tasas como pares explícitos

- **Tabla `tasas_cambio`:** pasa a `(fecha, tipo, moneda_de, moneda_a, valor)`, que se lee «1 `moneda_de` = `valor` `moneda_a`». El UNIQUE y las búsquedas incluyen el par.
- **Migración de las tasas históricas:** cada una según lo que significa. `bcv` y `paralelo` son USD→VES; `euro` y `euro_paralelo`, EUR→VES; `usdt_ve`, USDT→VES.
- **Pagos:** guardan `moneda`, `monto_moneda`, el par usado (`moneda_de`, `moneda_a`), `tasa_aplicada` y `tasa_id`. `convertir(monto, de, a, tasa)` decide si multiplica o divide según el par.
- **Validación:**
  - se mantiene un CHECK local `tasa_aplicada > 0`;
  - un trigger valida que, si `moneda = moneda_base`, la tasa sea 1; que el par coincida con la moneda del pago y con la base; y que `tasa_id` sea coherente.
  - Este cambio también corrige el error de USDT.
- **Conciliación:** `v_conciliacion_pagos` usa la misma dirección y la misma escala que los pagos, incluidos los reversos.
- **Tipos de tasa:** `tipo_tasa` deja de ser enum y pasa a la tabla `tipos_tasa` (`bcv`, `binance`, `paralelo`, `oficial_ar`, `blue_ar`, `mep_ar`, `referencial`…).

### D4. Canales de pago como datos

- **Tabla `canales_pago`:** `codigo`, `nombre`, `monedas_admitidas`, `activo` y `orden`.
  - Si el canal usa tasa **no** se guarda: se deduce comparando la moneda recibida con la moneda base.
  - Un canal se desactiva, nunca se borra, para no perder la historia.
- **Migración:** `canal_pago` pasa de enum a `varchar` con FK, con el mismo procedimiento que D2. `CANALES_EN_BOLIVARES` y `CANALES_EN_DIVISA` desaparecen.
- **Caja:** `movimientos_caja.canal` ya es `varchar(32)`; solo se le agrega la FK.

### D5. Paquete de país

Un módulo por país en `backend/app/paises/` (`ve.py`, `ar.py`, `pe.py`, `co.py`, `cl.py`). Cada uno define:

- moneda base sugerida y monedas aceptadas;
- zona horaria y locale (`es-VE`, `es-AR`, `es-PE`, `es-CO`, `es-CL`);
- prefijo telefónico, validado con la librería `phonenumbers`;
- documentos de identidad y su validador: RIF/cédula, CUIT/DNI, RUC/DNI, NIT/CC y RUT con dígito verificador;
- canales de pago iniciales, tipos de tasa y proveedor de tasas;
- impuestos, bancos para los datos de pago y plantillas de mensajes.

El paquete se aplica **una sola vez**, en `python -m app.cli inicializar --pais PE`. Desde ese momento todo vive en tablas, y el negocio lo ajusta desde Configuración.

### D6. Listas de precio por forma de pago

GANANCIA_BCV y GANANCIA_DIVISA se generalizan como listas de precio. Cada lista aplica un margen sobre el costo, o un recargo o descuento sobre el precio de lista, y cada canal apunta a una lista.

- **Venezuela:** «Bolívares» (margen de 120 %) y «Divisa» (70 %), igual que hoy.
- **Argentina:** «Efectivo» y «Tarjeta» con recargo.
- **Otros países:** una sola lista.

La venta guarda **la lista que se pactó al vender**. Si después se paga por otro canal, el precio no se recalcula. Un pago mixto (una parte en bolívares y otra en divisa) son varios abonos contra la misma venta, cada uno con su moneda; el precio ya quedó fijado por la lista pactada.

### D7. Impuestos

- Los precios incluyen el impuesto, como es normal en venta al público.
- Tabla `impuestos`. Cada línea de venta guarda una copia de la tasa y del monto del impuesto **del momento de la venta**.
- El IGTF venezolano es un cargo sobre el pago en divisa, no sobre la línea.

### D7-bis. Redondeo de efectivo

Se separa de la precisión contable. El negocio puede redondear el total a cobrar (por ejemplo, el efectivo en COP o CLP), y la diferencia queda registrada como ajuste de redondeo. No se trunca en silencio.

Las columnas generadas no pueden consultar `monedas.decimales`, porque una columna generada no puede leer otras tablas. Por eso los cálculos que dependen de la moneda (`subtotal`, `ganancia`) se hacen con triggers, o con una escala guardada en la propia fila. **No se usa una función marcada `IMMUTABLE` que lea la configuración.**

### D8. Moneda original de compras y gastos (antes de cualquier limpieza)

- `monto_bs` está en uso. Primero se migra a `moneda_original`, `monto_original` y el par de tasa en compras, pagos de compra y gastos.
- Después se cambia `v_caja_movimientos` para que lea esa moneda, en vez de deducirla de `monto_bs`.
- Los movimientos manuales de caja también registran su moneda.
- **Retirar la capa Streamlit y las columnas legacy es otro paso, posterior y separado del renombre.** Primero hay que quitar los escritores que quedan (`services/ventas.py:255-260`, `api/v1/productos.py:160`).
- En `zafiro` la capa Streamlit se queda.

### D9. Zona horaria y formatos

- La zona horaria se fija por transacción (ver fase 0).
- La API publica `/api/v1/configuracion/regional`, con país, moneda base, monedas, locale, zona y decimales.
- El frontend formatea con `Intl.NumberFormat(locale, { style: "currency", currency })` y deja de tener `America/Caracas` escrito.

### D10. Facturación electrónica

Una interfaz `EmisorComprobantes` (`emitir`, `anular`, `consultar_estado`) con un adaptador por país. Cada adaptador se implementa **solo cuando haya un cliente pagando en ese país**. Hasta entonces, el sistema es de control interno y convive con el facturador que el cliente ya usa.

## 4. Fases (orden revisado)

| Fase | Qué incluye | Riesgo | Resultado |
|---|---|---|---|
| 0 | Los 3 errores del §2 | Bajo | Los pagos en USDT funcionan; «hoy» es correcto en los reportes |
| 1 | D1 (moneda base en la configuración, fijada al inicializar) y D5 con la semilla mínima. Sin renombrar nada; solo se admiten instalaciones con base USD | Bajo | `inicializar --pais` existe; Venezuela no cambia |
| 2 | D2, D3 y D4: catálogos de monedas, pares de tasas y canales; CHECK → trigger | Medio | Monedas y canales configurables |
| 3 | Redondeo por moneda, D7-bis, conciliación con dirección y escala, y D8 (moneda original de compras y gastos) | Medio | Las cuentas cuadran con cualquier moneda |
| 4 | D1-bis: renombre a `*_base` y ampliación a `numeric(18,2)`, con todos los cuidados de D1-bis | **Alto** | Se habilitan instalaciones con base PEN, COP, CLP o ARS |
| 5 | D9 en el frontend y D6 (listas de precio) | Medio | El frontend formatea según el país; listas por forma de pago |
| 6 | Identidad local: teléfono, documento del cliente, datos de pago y plantillas por país; proveedor de tasas de Argentina (dolarapi.com: oficial, blue y MEP) | Bajo | **Habilitación por país**: Argentina, Perú, Colombia y Chile |
| 7 | Limpieza: retirar la capa Streamlit y las columnas legacy | Medio | Esquema limpio |
| 8 | D7, impuestos | Medio | Reportes con impuesto |
| 9 | D10, por país y a pedido | Alto | Comprobantes electrónicos |
| 10 | Aprovisionamiento automático: Neon, migraciones, semilla y servicio | Medio | Dar de alta un cliente en minutos |

Regla: **ninguna instalación muestra montos en una moneda distinta de la que tienen guardada.** Hasta la fase 4, solo se crean instalaciones con base USD.

## 5. Pruebas y criterio de aceptación

- **Hoy hay** 254 pruebas de backend (pytest con Postgres real; CI con Postgres 17) y 6 de frontend.
- **Pruebas por país:** un fixture `pais` hace que las pruebas de dinero (`test_core_dinero`, `test_precios`, `test_tasas`, y las de pagos y caja en `test_api`) corran para cada caso:
  - VE con base USD;
  - PE con base PEN y cobro en USD;
  - CL con base CLP sin decimales;
  - AR con la lista de recargo.
- **Casos obligatorios:**
  - crear una base desde cero (`alembic upgrade head` sin datos);
  - actualizar una base con datos;
  - COMMIT de cuotas (el trigger diferido);
  - reversos;
  - importes grandes (COP y ARS);
  - medianoche en la zona del negocio;
  - restaurar un respaldo;
  - **inmutabilidad de cada campo del libro de pagos después del renombre.**
- **Migración de la fase 4:** se prueba sobre una copia de la base demo. Totales, saldos y todas las vistas de conciliación tienen que dar lo mismo antes y después.

## 6. Lo que este plan no cambia

- La rama `zafiro` (Zafiro Shop). Los arreglos de la fase 0 se le pueden portar aparte.
- Una base de datos por cliente.
- La regla de que el libro de pagos solo admite agregados (`fn_pagos_inmutable`).

## 7. Revisión de Astra: qué se aceptó y qué no

| Hallazgo de Astra | Decisión |
|---|---|
| El renombre deja sin protección el libro de pagos (`fn_pagos_inmutable` usa nombres de campo) | **Aceptado.** Lo comprobé en `triggers_saldo.sql:18`. Es un cuidado obligatorio de D1-bis y tiene prueba propia |
| Renombrar directamente, con mantenimiento, sin escritura doble; la ampliación del tipo exige retirar las vistas y columnas generadas dependientes | **Aceptado** (D1-bis) |
| `fn_cuotas_suman_total` está en 0005; SQL compartido versionado; recrear las vistas vigentes (0016, 0017) | **Aceptado** (D1-bis, puntos 2, 3 y 5) |
| Fijar la moneda base al inicializar, no al primer movimiento; las instalaciones existentes quedan en USD | **Aceptado** (D1) |
| Quitar la regla de «siempre la moneda fuerte como `moneda_de`» | **Aceptado.** El par explícito basta |
| Guardar una tasa normalizada «base por unidad recibida» y siempre multiplicar | **Descartado.** Con monedas muy devaluadas el factor queda diminuto (1/300 o menos) y pierde precisión en `numeric(18,8)`. Se guarda el par original y `convertir` elige si multiplica o divide; el problema de la dirección lo resuelve el par |
| USDT: tasa positiva, 1:1 como política explícita y corregir la validación `<= 1` | **Aceptado** (fase 0) |
| D8 borraba `monto_bs`, que está en uso, y hay escritores legacy activos | **Aceptado.** D8 rehecho y la limpieza pasa a la fase 7 |
| Redondeo y conciliación antes de habilitar otra base; las columnas generadas no leen otras tablas; no fijar COP en 0 decimales | **Aceptado** (D2, D7-bis y fase 3) |
| La migración de los enums requiere sembrar valores, recrear vistas, adaptar los casts y validar la FK; si el canal usa tasa se deduce | **Aceptado** (D2 y D4) |
| Reordenar las fases, guardar la lista pactada en la venta, contemplar pagos mixtos, zona horaria por transacción | **Aceptado** (§4, D6 y fase 0) |
