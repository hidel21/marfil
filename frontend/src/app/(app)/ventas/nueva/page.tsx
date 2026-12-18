"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Plus, ShieldAlert, Trash2, TriangleAlert, UserPlus } from "lucide-react";
import { ComboboxProducto } from "@/components/combobox-producto";
import { Dinero } from "@/components/dinero";
import {
  Aviso,
  Boton,
  Campo,
  Cargando,
  ErrorCarga,
  Input,
  Insignia,
  Opciones,
  Select,
  Tarjeta,
  Titulo,
} from "@/components/ui";
import {
  useClientes,
  useCotizar,
  useCrearCliente,
  useCrearVenta,
  useTasaSugerida,
} from "@/hooks/datos";
import { useSesion } from "@/hooks/sesion";
import { FalloApi } from "@/lib/api";
import { CANALES_BS, CANALES_DIVISA, canalReal, esCanalBs, monedaDeclarada } from "@/lib/canales";
import { bs, d, plano, usd } from "@/lib/dinero";
import { diasEntre, fecha, hoyLocal, sumarDias } from "@/lib/formato";
import type { Cotizacion, LineaCotizada } from "@/lib/tipos";

/**
 * Nueva venta, en el orden en que pasa en la tienda.
 *
 * 1. ¿Cómo te paga? — bolívares a tasa BCV o dólares/USDT. Decide el precio de cada
 *    producto, por eso va primero: antes se podían agregar productos sin haberlo elegido.
 * 2. Los productos, con el precio configurado ya puesto.
 * 3. El cliente, o uno nuevo ahí mismo.
 * 4. ¿Cómo queda la venta? — pagó todo, una parte o después.
 *
 * El punto 4 es el que más importaba: elegir «contado» guardaba la venta pero no el
 * pago, así que la dueña creía haber cobrado y el cliente aparecía debiendo. Ahora la
 * venta y su pago se guardan juntos, en una sola operación.
 *
 * El precio lo sigue revisando el backend en cada cambio (la misma función que valida
 * al guardar), así que la pantalla nunca muestra un número que la API acepte distinto.
 */

type Linea = {
  producto_id: number;
  nombre: string;
  cantidad: number;
  precio: string;
  /** Si lo tocó a mano, cambiar la moneda no se lo pisa. */
  editado: boolean;
  motivo?: string;
};

type Moneda = "VES" | "USD";
type Condicion = "todo" | "parte" | "despues";

const PLAZO_SUGERIDO = 15;

export default function NuevaVenta() {
  const router = useRouter();
  const { yo } = useSesion();
  const hoy = hoyLocal();

  const [moneda, setMoneda] = useState<Moneda | "">("");
  const [lineas, setLineas] = useState<Linea[]>([]);
  const [clienteId, setClienteId] = useState<number | null>(null);
  const [fechaVenta, setFechaVenta] = useState(hoy);
  const [condicion, setCondicion] = useState<Condicion>("todo");
  const [canal, setCanal] = useState("");
  const [montoParte, setMontoParte] = useState("");
  const [referencia, setReferencia] = useState("");
  const [fechaPromesa, setFechaPromesa] = useState(sumarDias(hoy, PLAZO_SUGERIDO));
  const [permitirSobreventa, setPermitirSobreventa] = useState(false);
  const [intentoGuardar, setIntentoGuardar] = useState(false);

  const clientes = useClientes();
  const cotizar = useCotizar();
  const crear = useCrearVenta();
  const tasa = useTasaSugerida(fechaVenta, "bcv");
  const [resultadoCotizacion, setResultadoCotizacion] = useState<{
    firma: string;
    valor: Cotizacion;
  } | null>(null);
  // Si la cotización falla, se dice y se ofrece reintentar: antes «Guardar» no hacía
  // nada y no había forma de saber por qué.
  const [errorCotizacion, setErrorCotizacion] = useState<string | null>(null);
  const [reintento, setReintento] = useState(0);

  const canalElegido = canal || (moneda === "USD" ? "efectivo_usd" : "pago_movil");
  const pagaEnBs = esCanalBs(canalElegido);
  const diasHastaPromesa = diasEntre(fechaVenta, fechaPromesa);
  const plazo = condicion === "todo" ? 0 : Math.max(0, diasHastaPromesa);

  // Lo que se cotiza no incluye el pago: escribir la referencia no tiene por qué
  // volver a preguntarle precios al servidor.
  const cuerpo = useMemo(
    () => ({
      cliente_id: clienteId,
      fecha: fechaVenta,
      moneda_cotizacion: moneda,
      permitir_sobreventa: permitirSobreventa,
      plazo_dias: plazo,
      autorizaciones: Object.fromEntries(
        lineas.map((l, i) => [i, l.motivo]).filter(([, m]) => Boolean(m)),
      ),
      lineas: lineas.map((l) => ({
        producto_id: l.producto_id,
        cantidad: l.cantidad,
        precio_unitario_usd: l.precio === "" ? "0" : l.precio,
      })),
    }),
    [clienteId, fechaVenta, moneda, lineas, permitirSobreventa, plazo],
  );

  const listoParaCotizar = Boolean(clienteId && moneda && lineas.length > 0);
  const firmaCuerpo = JSON.stringify(cuerpo);
  const cotizacion =
    listoParaCotizar && resultadoCotizacion?.firma === firmaCuerpo
      ? resultadoCotizacion.valor
      : null;

  useEffect(() => {
    if (!listoParaCotizar) return;
    const t = setTimeout(() => {
      cotizar.mutate(cuerpo, {
        onSuccess: (valor) => {
          setErrorCotizacion(null);
          setResultadoCotizacion({ firma: firmaCuerpo, valor });
          // Si cambió la moneda, los productos que nadie tocó toman el precio de la nueva.
          setLineas((prev) => {
            let cambio = false;
            const nuevas = prev.map((l, i) => {
              const politica = valor.lineas.find((x) => x.indice === i)?.precio_politica_usd;
              if (l.editado || !politica || plano(politica) === l.precio) return l;
              cambio = true;
              return { ...l, precio: plano(politica) };
            });
            return cambio ? nuevas : prev;
          });
        },
        onError: (err) => {
          setErrorCotizacion(err instanceof FalloApi ? err.mensaje : "No pudimos calcular el precio.");
          setResultadoCotizacion((anterior) => (anterior?.firma === firmaCuerpo ? null : anterior));
        },
      });
    }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firmaCuerpo, listoParaCotizar, reintento]);


  function agregar(p: { producto_id: number; nombre: string; precio_politica_usd: string | null }) {
    setLineas((prev) => [
      ...prev,
      {
        producto_id: p.producto_id,
        nombre: p.nombre,
        cantidad: 1,
        precio: p.precio_politica_usd ? plano(p.precio_politica_usd) : "",
        editado: false,
      },
    ]);
  }

  function actualizar(i: number, cambios: Partial<Linea>) {
    setLineas((prev) => prev.map((l, j) => (j === i ? { ...l, ...cambios } : l)));
  }

  const total = cotizacion ? d(cotizacion.total_usd) : null;
  const totalBs = total && tasa.data?.valor ? total.times(d(tasa.data.valor)) : null;
  const montoParteUsd =
    montoParte && pagaEnBs && tasa.data?.valor
      ? d(montoParte).div(d(tasa.data.valor))
      : montoParte
        ? d(montoParte)
        : null;

  // Lo que falta, en palabras: el botón dice qué hacer en vez de quedar gris sin más.
  const faltantes: string[] = [];
  if (!moneda) faltantes.push("Elige cómo te paga.");
  if (lineas.length === 0) faltantes.push("Agrega al menos un producto.");
  for (const l of lineas) {
    if (l.precio === "") faltantes.push(`Escribe cuánto vas a cobrar por ${l.nombre}.`);
  }
  if (!clienteId) faltantes.push("Elige el cliente.");
  if (condicion === "parte") {
    if (!montoParte || Number(montoParte) <= 0) faltantes.push("Escribe cuánto pagó.");
    else if (total && montoParteUsd && montoParteUsd.gte(total))
      faltantes.push("Lo que pagó cubre todo: elige «Pagó todo».");
  }
  if (condicion !== "todo" && diasHastaPromesa < 0)
    faltantes.push("La fecha en que va a pagar no puede ser anterior a la venta.");
  if (condicion !== "despues" && pagaEnBs && !tasa.data?.valor)
    faltantes.push("Falta la tasa BCV de ese día: elige otra fecha o que pague en dólares.");
  if (listoParaCotizar && !cotizacion)
    faltantes.push(errorCotizacion ? "No pudimos calcular el precio: toca «Recalcular»." : "Calculando el precio…");

  async function guardar() {
    setIntentoGuardar(true);
    if (faltantes.length || !cotizacion || cotizacion.bloqueada) return;
    const pago =
      condicion === "despues"
        ? undefined
        : {
            canal: canalReal(canalElegido),
            ...monedaDeclarada(canalElegido),
            ...(referencia.trim() ? { referencia: referencia.trim() } : {}),
            ...(condicion === "parte" ? { monto_moneda: montoParte } : {}),
          };
    try {
      const r = await crear.mutateAsync({ ...cuerpo, ...(pago ? { pago } : {}) });
      const debe = Number(r.saldo_usd as string);
      toast.success(
        debe > 0 ? "Venta guardada" : "Venta guardada y cobrada",
        {
          description:
            debe > 0
              ? `Queda debiendo ${usd(r.saldo_usd as string)}. Pagará el ${fecha(
                  r.fecha_vencimiento as string,
                )}.`
              : `Total ${usd(r.total_usd as string)}. No queda nada pendiente.`,
        },
      );
      router.push("/dashboard");
    } catch (err) {
      const fallo = err instanceof FalloApi ? err : null;
      toast.error(fallo?.mensaje ?? "No pudimos guardar la venta", {
        description: fallo?.sugerencia ?? "No se guardó nada. Revisa los datos e intenta otra vez.",
        duration: 12_000,
      });
    }
  }

  return (
    <>
      <Titulo detalle="Cuatro pasos: cómo te paga, qué se lleva, quién es y cómo queda el pago.">
        Nueva venta
      </Titulo>

      <div className="grid gap-5 lg:grid-cols-[1fr_21rem]">
        <div className="space-y-4">
          <Paso numero={1} titulo="¿Cómo te paga?">
            <Opciones<Moneda>
              valor={moneda}
              onCambiar={(m) => {
                setMoneda(m);
                setCanal("");
              }}
              opciones={[
                { valor: "VES", etiqueta: "En bolívares", detalle: "Pago móvil, transferencia o efectivo, a tasa BCV" },
                { valor: "USD", etiqueta: "En dólares o USDT", detalle: "Efectivo, Zelle, Binance o USDT" },
              ]}
            />
          </Paso>

          <Paso numero={2} titulo="¿Qué se lleva?">
            {!moneda ? (
              <p className="text-sm text-texto-suave">Primero elige cómo te paga: de eso depende el precio.</p>
            ) : (
              <>
                <ComboboxProducto moneda={moneda} onElegir={agregar} />
                {lineas.length === 0 && (
                  <p className="text-sm text-texto-suave">
                    Escribe el nombre del producto. Si todavía no está cargado, puedes crearlo aquí mismo.
                  </p>
                )}
                {lineas.map((l, i) => (
                  <LineaVenta
                    key={i}
                    linea={l}
                    cotizada={cotizacion?.lineas.find((x) => x.indice === i)}
                    esAdmin={yo?.rol === "admin"}
                    marcarFalta={intentoGuardar}
                    onCambiar={(c) => actualizar(i, c)}
                    onQuitar={() => setLineas((prev) => prev.filter((_, j) => j !== i))}
                  />
                ))}
                {lineas.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      document.querySelector<HTMLInputElement>("input[placeholder^='Escribe']")?.focus()
                    }
                    className="flex min-h-11 items-center gap-1 text-sm font-medium text-marca"
                  >
                    <Plus className="size-4" />
                    Agregar otro producto
                  </button>
                )}
              </>
            )}
          </Paso>

          <Paso numero={3} titulo="¿Quién compra?">
            <ElegirClienta
              clienteId={clienteId}
              onElegir={setClienteId}
              clientes={clientes}
            />
          </Paso>

          <Paso numero={4} titulo="¿Cómo queda esta venta?">
            <Opciones<Condicion>
              valor={condicion}
              onCambiar={setCondicion}
              columnas={3}
              opciones={[
                { valor: "todo", etiqueta: "Pagó todo", detalle: "Queda cobrada" },
                { valor: "parte", etiqueta: "Pagó una parte", detalle: "El resto queda pendiente" },
                { valor: "despues", etiqueta: "Paga después", detalle: "Queda debiendo todo" },
              ]}
            />

            {condicion !== "despues" && (
              <div className="grid gap-3 sm:grid-cols-2">
                <Campo etiqueta="¿Con qué pagó?" requerido>
                  <Select
                    value={canalElegido}
                    onChange={(e) => {
                      const nuevo = e.target.value;
                      setCanal(nuevo);
                      // El precio sigue a cómo paga: pago móvil es precio en bolívares, Zelle
                      // es precio en dólares. Si no, se cobraba el precio de la otra moneda.
                      const segun: Moneda = esCanalBs(nuevo) ? "VES" : "USD";
                      if (moneda && segun !== moneda) {
                        setMoneda(segun);
                        toast.info(
                          segun === "VES"
                            ? "Cambiamos a «En bolívares»: el precio se ajustó."
                            : "Cambiamos a «En dólares o USDT»: el precio se ajustó.",
                        );
                      }
                    }}
                  >
                    <optgroup label="En bolívares">
                      {CANALES_BS.map((c) => (
                        <option key={c.valor} value={c.valor}>{c.etiqueta}</option>
                      ))}
                    </optgroup>
                    <optgroup label="En dólares o USDT">
                      {CANALES_DIVISA.map((c) => (
                        <option key={c.valor} value={c.valor}>{c.etiqueta}</option>
                      ))}
                    </optgroup>
                  </Select>
                </Campo>
                {condicion === "parte" && (
                  <Campo
                    etiqueta={pagaEnBs ? "¿Cuánto pagó? (en bolívares)" : "¿Cuánto pagó? (en dólares)"}
                    requerido
                    error={intentoGuardar && !montoParte ? "Escribe cuánto pagó." : undefined}
                  >
                    <Input
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      min={0}
                      value={montoParte}
                      onChange={(e) => setMontoParte(e.target.value)}
                    />
                  </Campo>
                )}
                {pagaEnBs && (
                  <Campo etiqueta="Número de referencia" ayuda="Opcional. Sirve para buscar el pago en el banco.">
                    <Input value={referencia} onChange={(e) => setReferencia(e.target.value)} placeholder="Ej. 5863" />
                  </Campo>
                )}
              </div>
            )}

            {condicion !== "todo" && (
              <Campo
                etiqueta={condicion === "parte" ? "¿Cuándo paga el resto?" : "¿Cuándo pagará?"}
                ayuda={`El ${fecha(fechaPromesa)}: ${plazo === 0 ? "hoy mismo" : `en ${plazo} días`}.`}
              >
                <Input
                  type="date"
                  value={fechaPromesa}
                  min={fechaVenta}
                  onChange={(e) => setFechaPromesa(e.target.value)}
                />
              </Campo>
            )}

            <details className="text-sm">
              <summary className="cursor-pointer py-2 text-texto-suave">¿La venta fue otro día?</summary>
              <Campo etiqueta="Fecha de la venta">
                <Input type="date" value={fechaVenta} max={hoy} onChange={(e) => setFechaVenta(e.target.value)} />
              </Campo>
            </details>
          </Paso>
        </div>

        <div className="space-y-4 lg:sticky lg:top-6 lg:self-start">
          <Tarjeta>
            <p className="marca-titulo mb-3 text-lg">Resumen</p>
            {!listoParaCotizar ? (
              <p className="text-sm text-texto-suave">Aquí vas a ver el total apenas completes los pasos.</p>
            ) : cotizar.isPending && !cotizacion ? (
              <Cargando que="Calculando" />
            ) : cotizacion ? (
              <dl className="space-y-2 text-sm">
                <Fila etiqueta="Total">
                  <Dinero valor={cotizacion.total_usd} className="text-lg font-semibold" />
                </Fila>
                {moneda === "VES" && totalBs && (
                  <Fila etiqueta="En bolívares">
                    <span className="tabular">{bs(totalBs)}</span>
                  </Fila>
                )}
                {moneda === "VES" && tasa.data?.valor && (
                  <p className="text-xs text-texto-suave">
                    Tasa BCV del {fecha(fechaVenta)}: {bs(tasa.data.valor)} por $1
                  </p>
                )}
                <hr className="border-borde" />
                {condicion === "todo" && <Fila etiqueta="Queda debiendo"><span className="text-ok">Nada</span></Fila>}
                {condicion === "parte" && montoParteUsd && (
                  <Fila etiqueta="Queda debiendo">
                    <span className="tabular">{usd(d(cotizacion.total_usd).minus(montoParteUsd))}</span>
                  </Fila>
                )}
                {condicion !== "todo" && <Fila etiqueta="Pagará el">{fecha(fechaPromesa)}</Fila>}
                {yo?.ve_costos && cotizacion.ganancia_usd && (
                  <Fila etiqueta="Tu ganancia">
                    <Dinero valor={cotizacion.ganancia_usd} />
                  </Fila>
                )}
              </dl>
            ) : null}

            {cotizacion?.lineas.some((l) => l.sobreventa) && (
              <label className="mt-4 flex items-start gap-2 rounded-lg bg-ambar-suave p-3 text-sm text-ambar">
                <input
                  type="checkbox"
                  checked={permitirSobreventa}
                  onChange={(e) => setPermitirSobreventa(e.target.checked)}
                  className="mt-1 size-4"
                />
                <span>
                  No hay suficientes unidades cargadas. Márcalo si es una venta por encargo
                  y el producto llega después.
                </span>
              </label>
            )}

            {intentoGuardar && faltantes.length > 0 && (
              <ul className="mt-4 space-y-1 rounded-lg bg-critico-suave p-3 text-sm text-critico">
                {faltantes.map((f) => (
                  <li key={f}>• {f}</li>
                ))}
              </ul>
            )}
            {errorCotizacion && listoParaCotizar && !cotizacion && (
              <div className="mt-3">
                <Aviso
                  tono="critico"
                  titulo="No pudimos calcular el precio"
                  accion={<Boton variante="secundario" onClick={() => setReintento((n) => n + 1)}>Recalcular</Boton>}
                >
                  {errorCotizacion}
                </Aviso>
              </div>
            )}
            {cotizacion?.bloqueada && (
              <p className="mt-3 rounded-lg bg-critico-suave p-3 text-sm text-critico">
                Revisa el aviso de precio en los productos antes de guardar.
              </p>
            )}

            <Boton onClick={guardar} disabled={crear.isPending} className="mt-4 w-full">
              {crear.isPending
                ? "Guardando…"
                : condicion === "despues"
                  ? "Guardar venta"
                  : "Guardar venta y pago"}
            </Boton>
          </Tarjeta>
        </div>
      </div>
    </>
  );
}

function Paso({ numero, titulo, children }: { numero: number; titulo: string; children: React.ReactNode }) {
  return (
    <Tarjeta className="space-y-3">
      <p className="flex items-center gap-2 text-base font-semibold">
        <span className="grid size-7 place-items-center rounded-full bg-marca text-sm text-white">{numero}</span>
        {titulo}
      </p>
      {children}
    </Tarjeta>
  );
}

function Fila({ etiqueta, children }: { etiqueta: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-texto-suave">{etiqueta}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** Elegir el cliente, o crearlo sin salir de la venta. */
function ElegirClienta({
  clienteId,
  onElegir,
  clientes,
}: {
  clienteId: number | null;
  onElegir: (id: number | null) => void;
  clientes: ReturnType<typeof useClientes>;
}) {
  const crearCliente = useCrearCliente();
  const [nueva, setNueva] = useState(false);
  const [nombre, setNombre] = useState("");
  const [telefono, setTelefono] = useState("");

  async function crear() {
    try {
      const r = await crearCliente.mutateAsync({
        nombre: nombre.trim(),
        ...(telefono.trim() ? { telefono: telefono.trim() } : {}),
      });
      onElegir(r.cliente_id);
      toast.success(`${r.nombre} agregada`);
      setNueva(false);
      setNombre("");
      setTelefono("");
    } catch (err) {
      toast.error(err instanceof FalloApi ? err.mensaje : "No pudimos agregar el cliente");
    }
  }

  if (clientes.isError) return <ErrorCarga que="los clientes" onReintentar={() => clientes.refetch()} />;

  const elegida = (clientes.data ?? []).find((c) => c.id === clienteId);

  return (
    <div className="space-y-3">
      {!nueva && (
        <div className="flex flex-col gap-2 sm:flex-row">
          <Select
            value={clienteId ?? ""}
            onChange={(e) => onElegir(Number(e.target.value) || null)}
            className="flex-1"
          >
            <option value="">Elige el cliente…</option>
            {(clientes.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
                {Number(c.deuda_usd) > 0 && ` — debe ${usd(c.deuda_usd)}`}
              </option>
            ))}
          </Select>
          <Boton type="button" variante="secundario" onClick={() => setNueva(true)}>
            <UserPlus className="size-4" />
            Nuevo cliente
          </Boton>
        </div>
      )}

      {nueva && (
        <div className="grid gap-3 rounded-xl border border-borde p-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <Campo etiqueta="Nombre" requerido>
            <Input value={nombre} onChange={(e) => setNombre(e.target.value)} autoFocus placeholder="Ej. María Pérez" />
          </Campo>
          <Campo etiqueta="Teléfono" ayuda="Opcional. Para recordarle por WhatsApp.">
            <Input value={telefono} onChange={(e) => setTelefono(e.target.value)} inputMode="tel" placeholder="0414 123 4567" />
          </Campo>
          <div className="flex gap-2">
            <Boton type="button" onClick={crear} disabled={nombre.trim().length < 2 || crearCliente.isPending}>
              Agregar
            </Boton>
            <Boton type="button" variante="fantasma" onClick={() => setNueva(false)}>
              Cancelar
            </Boton>
          </div>
        </div>
      )}

      {/* La deuda ANTES de venderle: es lo que evita seguir dando crédito a quien ya debe. */}
      {elegida && Number(elegida.deuda_usd) > 0 && (
        <Aviso tono="ambar" titulo={`${elegida.nombre} ya debe ${usd(elegida.deuda_usd)}`}>
          Tiene {elegida.ventas_abiertas === 1 ? "una compra pendiente" : `${elegida.ventas_abiertas} compras pendientes`}
          {elegida.dias_mora_maximo > 0 && `, la más atrasada desde hace ${elegida.dias_mora_maximo} días`}.
        </Aviso>
      )}
    </div>
  );
}

/**
 * Un producto de la venta, con el aviso de precio.
 *
 * Si el precio se aleja del configurado, el panel ofrece las salidas en palabras simples
 * y exige elegir una: usar el precio configurado, cambiar cómo paga, o dejar el precio
 * con un motivo. Nada se prohíbe; lo que no se puede es hacerlo sin darse cuenta.
 */
function LineaVenta({
  linea,
  cotizada,
  esAdmin,
  marcarFalta,
  onCambiar,
  onQuitar,
}: {
  linea: Linea;
  cotizada: LineaCotizada | undefined;
  esAdmin: boolean;
  marcarFalta: boolean;
  onCambiar: (c: Partial<Linea>) => void;
  onQuitar: () => void;
}) {
  const bloqueantes = (cotizada?.advertencias ?? []).filter((a) => a.bloqueante);
  const avisos = (cotizada?.advertencias ?? []).filter((a) => !a.bloqueante);
  const sinPrecio = linea.precio === "";

  return (
    <div className="rounded-xl border border-borde p-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 basis-full sm:basis-auto sm:flex-1">
          <p className="text-sm font-medium">{linea.nombre}</p>
          {cotizada && (
            <p className="text-xs text-texto-suave">
              Quedan {cotizada.stock_resultante} después de esta venta
              {cotizada.precio_politica_usd && <> · precio configurado {usd(cotizada.precio_politica_usd)}</>}
            </p>
          )}
        </div>

        <label className="w-24">
          <span className="mb-1 block text-xs text-texto-suave">Cantidad</span>
          <Input
            type="number"
            inputMode="numeric"
            min={1}
            value={linea.cantidad}
            onChange={(e) => onCambiar({ cantidad: Math.max(1, Number(e.target.value)) })}
          />
        </label>

        <label className="w-32">
          <span className="mb-1 block text-xs text-texto-suave">Precio ($)</span>
          <Input
            type="number"
            inputMode="decimal"
            step="0.01"
            min={0}
            value={linea.precio}
            onChange={(e) => onCambiar({ precio: e.target.value, editado: true })}
            className={sinPrecio && marcarFalta ? "border-critico" : undefined}
          />
        </label>

        <div className="w-24 text-right">
          <span className="mb-1 block text-xs text-texto-suave">Subtotal</span>
          <span className="text-sm tabular">{sinPrecio ? "—" : usd(d(linea.precio).times(linea.cantidad))}</span>
        </div>

        <button
          type="button"
          onClick={onQuitar}
          className="grid size-11 place-items-center rounded-xl text-texto-suave hover:bg-fondo"
          aria-label={`Quitar ${linea.nombre}`}
        >
          <Trash2 className="size-5" />
        </button>
      </div>

      {sinPrecio && (
        <p className={`mt-2 text-sm ${marcarFalta ? "text-critico" : "text-texto-suave"}`}>
          Escribe cuánto vas a cobrar por este producto.
        </p>
      )}

      {!sinPrecio &&
        bloqueantes.map((a) => (
          <div key={a.codigo} className="mt-3 rounded-xl border border-critico/30 bg-critico-suave p-3 text-sm text-critico">
            <p className="flex items-center gap-1 font-medium">
              {a.exige_admin ? <ShieldAlert className="size-4" /> : <TriangleAlert className="size-4" />}
              {a.mensaje}
            </p>
            {a.sugerencia && <p className="mt-1 text-xs opacity-90">{a.sugerencia}</p>}

            <div className="mt-3 space-y-2">
              {a.detalles.precio_esperado && (
                <button
                  type="button"
                  onClick={() => onCambiar({ precio: String(a.detalles.precio_esperado), editado: false })}
                  className="block min-h-11 w-full rounded-xl border border-critico/40 px-3 py-2 text-left text-sm font-medium"
                >
                  Usar el precio configurado: {usd(String(a.detalles.precio_esperado))}
                </button>
              )}
              {a.detalles.moneda_sugerida && (
                <p className="rounded-xl border border-critico/40 px-3 py-2 text-sm">
                  O cambia arriba a{" "}
                  <strong>{a.detalles.moneda_sugerida === "USD" ? "«En dólares o USDT»" : "«En bolívares»"}</strong>.
                </p>
              )}
              {(!a.exige_admin || esAdmin) && (
                <label className="block">
                  <span className="mb-1 block text-sm">
                    O deja {usd(linea.precio)} y escribe por qué
                    {a.exige_admin && " (queda con tu nombre)"}
                  </span>
                  <Input
                    placeholder="Cliente frecuente, promoción, precio que le diste antes…"
                    value={linea.motivo ?? ""}
                    onChange={(e) => onCambiar({ motivo: e.target.value })}
                  />
                </label>
              )}
              {a.exige_admin && !esAdmin && (
                <p className="text-sm">Esto lo tiene que autorizar el administrador: venderlo así es perder dinero.</p>
              )}
            </div>
          </div>
        ))}

      {avisos.map((a) => (
        <div key={a.codigo} className="mt-2 flex items-start gap-2 text-xs text-texto-suave">
          <Insignia tono="neutro">aviso</Insignia>
          <span>
            {a.mensaje}
            {a.sugerencia && ` ${a.sugerencia}`}
          </span>
        </div>
      ))}
    </div>
  );
}
