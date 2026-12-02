"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Dinero } from "@/components/dinero";
import {
  Aviso,
  Boton,
  Campo,
  Cargando,
  ErrorCarga,
  Input,
  Select,
  Tarjeta,
  Titulo,
  Vacio,
} from "@/components/ui";
import { useCobranza, useRegistrarPago, useTasaSugerida } from "@/hooks/datos";
import { FalloApi } from "@/lib/api";
import { CANALES_BS, CANALES_DIVISA, canalReal, esCanalBs, monedaDeclarada } from "@/lib/canales";
import { bs, d, usd } from "@/lib/dinero";
import { fecha, hoyLocal } from "@/lib/formato";

/**
 * Registrar un pago, empezando por quien paga.
 *
 * Antes el formulario partía de una lista de ventas («V-2026-0012 — Vestido — debe
 * $20»): la dueña tenía que traducir a la clienta en una compra. Ahora elige a la
 * clienta, ve cuánto debe y en qué compras, y si tiene una sola se elige sola.
 *
 * Tres cosas que cambian respecto a la versión anterior:
 * - La tasa se muestra como un dato («Tasa BCV del 01/12: Bs 655,20 por $1») y no como
 *   un campo a llenar; cambiarla es una opción aparte.
 * - Cambiar la fecha borra la tasa escrita a mano: era de otro día.
 * - Un pago mayor que la deuda **ya no se acepta solo**. Antes el error marcaba la
 *   casilla de «saldo a favor» sin preguntar, y el sobrante terminaba en una nota.
 */

const TIPOS_TASA = [
  { valor: "bcv", etiqueta: "Dólar BCV" },
  { valor: "paralelo", etiqueta: "Dólar paralelo" },
  { valor: "usdt_ve", etiqueta: "USDT" },
];

export default function PaginaPago() {
  return (
    <Suspense fallback={<Cargando />}>
      <NuevoPago />
    </Suspense>
  );
}

function NuevoPago() {
  const router = useRouter();
  const params = useSearchParams();
  const hoy = hoyLocal();
  const campoMonto = useRef<HTMLInputElement>(null);

  const cobranza = useCobranza({ incluir_socios: true });
  const [clienteId, setClienteId] = useState<number | null>(Number(params.get("cliente")) || null);
  const [ventaId, setVentaId] = useState<number | null>(Number(params.get("venta")) || null);
  const [fechaPago, setFechaPago] = useState(hoy);
  const [canal, setCanal] = useState("pago_movil");
  const [monto, setMonto] = useState("");
  const [tipoTasa, setTipoTasa] = useState("bcv");
  const [tasaManual, setTasaManual] = useState("");
  const [otraTasa, setOtraTasa] = useState(false);
  const [referencia, setReferencia] = useState("");
  const [notas, setNotas] = useState("");
  const [aceptarSobrante, setAceptarSobrante] = useState(false);

  const tasa = useTasaSugerida(fechaPago, tipoTasa);
  const registrar = useRegistrarPago();

  const clientas = useMemo(
    () => [...(cobranza.data ?? [])].sort((a, b) => a.cliente.localeCompare(b.cliente)),
    [cobranza.data],
  );

  // Llegar con ?venta= (desde Por cobrar) elige también a la clienta.
  const clienta =
    clientas.find((c) => c.cliente_id === clienteId) ??
    (ventaId ? clientas.find((c) => c.ventas.some((v) => v.venta_id === ventaId)) : undefined);
  const compras = useMemo(() => clienta?.ventas ?? [], [clienta]);
  // Con una sola compra pendiente no hay nada que elegir... salvo que se haya pedido
  // una compra concreta (?venta=, desde Por cobrar) y esa ya no esté pendiente: ahí no
  // se elige otra por su cuenta, porque el pago terminaría aplicado a otra compra.
  const ventaPedidaPerdida = ventaId !== null && clienta !== undefined && !compras.some((v) => v.venta_id === ventaId);
  const venta =
    ventaId !== null
      ? compras.find((v) => v.venta_id === ventaId)
      : compras.length === 1
        ? compras[0]
        : undefined;
  const enBolivares = esCanalBs(canal);
  const tasaUsada = (otraTasa && tasaManual) || tasa.data?.valor || "";
  // A centavos, como lo calcula el servidor: así el aviso de «pagó de más» aparece
  // exactamente cuando el servidor lo rechazaría.
  const montoUsd =
    monto && enBolivares && tasaUsada && d(tasaUsada).gt(0)
      ? d(monto).div(d(tasaUsada)).toDecimalPlaces(2)
      : monto
        ? d(monto).toDecimalPlaces(2)
        : null;
  const sobra = venta && montoUsd ? montoUsd.minus(d(venta.saldo_usd)) : null;
  const haySobrante = Boolean(sobra && sobra.gt(0.005));
  const otrasCompras = compras.filter((v) => v.venta_id !== venta?.venta_id);

  const faltantes: string[] = [];
  if (!clienta) faltantes.push("Elige a la clienta.");
  else if (ventaPedidaPerdida) faltantes.push("Esa compra ya no está pendiente: elige otra.");
  else if (!venta) faltantes.push("Elige qué compra está pagando.");
  if (!monto || Number(monto) <= 0) faltantes.push("Escribe cuánto pagó.");
  if (enBolivares && !tasaUsada) faltantes.push("Falta la tasa de ese día: escribe la que usaste.");
  if (haySobrante && !aceptarSobrante) faltantes.push("Pagó más de lo que debe en esta compra: revisa el monto.");

  async function guardar() {
    if (faltantes.length || !venta) return;
    try {
      const r = await registrar.mutateAsync({
        venta_id: venta.venta_id,
        fecha: fechaPago,
        canal: canalReal(canal),
        ...monedaDeclarada(canal),
        monto_moneda: monto,
        ...(enBolivares ? { tipo_tasa: tipoTasa } : {}),
        ...(enBolivares && otraTasa && tasaManual ? { tasa_aplicada: tasaManual } : {}),
        ...(referencia.trim() ? { referencia: referencia.trim() } : {}),
        ...(notas.trim() ? { notas: notas.trim() } : {}),
        permitir_excedente: aceptarSobrante,
      });
      const debe = Number(r.saldo_usd as string);
      toast.success(`Pago de ${usd(r.monto_usd as string)} registrado`, {
        description:
          debe > 0
            ? `${clienta?.cliente} todavía debe ${usd(r.saldo_usd as string)} de esa compra.`
            : `${clienta?.cliente} terminó de pagar esa compra.`,
      });
      router.push("/cobranza");
    } catch (err) {
      const fallo = err instanceof FalloApi ? err : null;
      toast.error(fallo?.mensaje ?? "No pudimos registrar el pago", {
        description: fallo?.sugerencia ?? "No se guardó nada. Revisa los datos e intenta otra vez.",
        duration: 12_000,
      });
    }
  }

  if (cobranza.isError) {
    return (
      <>
        <Titulo>Registrar pago</Titulo>
        <ErrorCarga que="quién te debe" onReintentar={() => cobranza.refetch()} />
      </>
    );
  }
  if (cobranza.isLoading) return <Cargando que="Buscando quién te debe" />;
  if (!clientas.length) {
    return (
      <>
        <Titulo>Registrar pago</Titulo>
        <Vacio titulo="Nadie te debe nada" detalle="Cuando una clienta quede debiendo, aquí vas a poder registrar sus pagos." />
      </>
    );
  }

  return (
    <>
      <Titulo detalle="Elige a la clienta, la compra que está pagando y cuánto te pagó.">
        Registrar pago
      </Titulo>

      <div className="grid gap-5 lg:grid-cols-[1fr_19rem]">
        <div className="space-y-4">
          <Tarjeta className="space-y-3">
            <Campo etiqueta="¿Quién pagó?" requerido>
              <Select
                value={clienta?.cliente_id ?? ""}
                onChange={(e) => {
                  setClienteId(Number(e.target.value) || null);
                  setVentaId(null);
                  setAceptarSobrante(false);
                }}
              >
                <option value="">Elige a la clienta…</option>
                {clientas.map((c) => (
                  <option key={c.cliente_id} value={c.cliente_id}>
                    {c.cliente} — debe {usd(c.deuda_usd)}
                  </option>
                ))}
              </Select>
            </Campo>

            {ventaPedidaPerdida && (
              <Aviso tono="ambar" titulo="Esa compra ya no está pendiente">
                Puede que ya se haya pagado o anulado. Revisa abajo sus compras pendientes y elige la
                que te está pagando.
              </Aviso>
            )}

            {clienta && (compras.length > 1 || ventaPedidaPerdida) && (
              <div className="space-y-2">
                <p className="text-sm font-medium">¿Qué compra está pagando?</p>
                {compras.map((v) => (
                  <button
                    key={v.venta_id}
                    type="button"
                    onClick={() => {
                      setVentaId(v.venta_id);
                      setAceptarSobrante(false);
                    }}
                    className={`flex min-h-12 w-full items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left ${
                      v.venta_id === venta?.venta_id ? "border-marca bg-marca-suave ring-2 ring-marca/20" : "border-borde bg-white"
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="block text-sm font-medium">{v.producto ?? v.codigo}</span>
                      <span className="block text-xs text-texto-suave">
                        Compró el {fecha(v.fecha)} · {v.dias_mora > 0 ? `atrasada ${v.dias_mora} días` : `paga el ${fecha(v.fecha_vencimiento)}`}
                      </span>
                    </span>
                    <span className="shrink-0 text-sm font-semibold tabular">debe {usd(v.saldo_usd)}</span>
                  </button>
                ))}
              </div>
            )}
          </Tarjeta>

          {venta && (
            <Tarjeta className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Campo etiqueta="¿Con qué pagó?" requerido>
                  <Select
                    value={canal}
                    onChange={(e) => {
                      setCanal(e.target.value);
                      setTipoTasa("bcv");
                      setAceptarSobrante(false);
                      setOtraTasa(false);
                      setTasaManual("");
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

                <Campo
                  etiqueta={enBolivares ? "¿Cuánto pagó? (en bolívares)" : canal === "usdt" ? "¿Cuánto pagó? (en USDT)" : "¿Cuánto pagó? (en dólares)"}
                  requerido
                >
                  <Input
                    ref={campoMonto}
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min={0}
                    value={monto}
                    onChange={(e) => {
                      setMonto(e.target.value);
                      setAceptarSobrante(false);
                    }}
                  />
                </Campo>
              </div>

              {enBolivares && (
                <div className="rounded-xl bg-marca-suave p-3 text-sm text-marca">
                  {tasa.isLoading ? (
                    "Buscando la tasa del día…"
                  ) : otraTasa ? (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Campo etiqueta="Tipo de tasa">
                        <Select value={tipoTasa} onChange={(e) => { setTipoTasa(e.target.value); setTasaManual(""); setAceptarSobrante(false); }}>
                          {TIPOS_TASA.map((t) => (
                            <option key={t.valor} value={t.valor}>{t.etiqueta}</option>
                          ))}
                        </Select>
                      </Campo>
                      <Campo etiqueta="Bolívares por $1" ayuda="Si la acordaste con la clienta, escríbela aquí.">
                        <Input
                          type="number"
                          inputMode="decimal"
                          step="0.0001"
                          placeholder={tasa.data?.valor ?? ""}
                          value={tasaManual}
                          onChange={(e) => {
                            setTasaManual(e.target.value);
                            setAceptarSobrante(false);
                          }}
                        />
                      </Campo>
                    </div>
                  ) : tasa.data?.disponible ? (
                    <p>
                      {TIPOS_TASA.find((x) => x.valor === tipoTasa)?.etiqueta ?? "Tasa"} del {fecha(fechaPago)}: <strong>{bs(tasa.data.valor ?? "0")} por $1</strong>.{" "}
                      <button type="button" className="underline" onClick={() => setOtraTasa(true)}>
                        Usar otra tasa
                      </button>
                    </p>
                  ) : (
                    <p>
                      No encontramos la tasa {(TIPOS_TASA.find((x) => x.valor === tipoTasa)?.etiqueta ?? "").toLowerCase()} de ese día.{" "}
                      <button type="button" className="underline" onClick={() => setOtraTasa(true)}>
                        Escribe la que usaste
                      </button>
                    </p>
                  )}
                  {tasa.data?.es_respaldo && !otraTasa && (
                    <p className="mt-1 text-xs text-ambar">Es la última tasa conocida, no la de ese día: revísala.</p>
                  )}
                </div>
              )}

              {haySobrante && sobra && montoUsd && (
                <Aviso tono="ambar" titulo={`Pagó ${usd(sobra)} de más`}>
                  Recibiste {usd(montoUsd)} y esta compra tiene {usd(venta.saldo_usd)} pendientes.
                  {otrasCompras.length > 0 && " Puedes registrar solo lo que debe aquí y el resto en su otra compra."}
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Boton variante="secundario" onClick={() => campoMonto.current?.focus()}>
                      Corregir el monto
                    </Boton>
                  </div>
                  <label className="mt-3 flex items-start gap-2">
                    <input
                      type="checkbox"
                      checked={aceptarSobrante}
                      onChange={(e) => setAceptarSobrante(e.target.checked)}
                      className="mt-1 size-4"
                    />
                    <span>
                      Registrar {usd(venta.saldo_usd)} en esta compra y anotar los {usd(sobra)} restantes
                      a favor de {clienta?.cliente}.
                    </span>
                  </label>
                </Aviso>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <Campo etiqueta="Fecha del pago" ayuda="Si te pagó otro día, cámbiala.">
                  <Input
                    type="date"
                    value={fechaPago}
                    max={hoy}
                    onChange={(e) => {
                      setFechaPago(e.target.value);
                      setAceptarSobrante(false);
                      // La tasa escrita era de otro día.
                      setTasaManual("");
                    }}
                  />
                </Campo>
                <Campo
                  etiqueta="Número de referencia"
                  ayuda={enBolivares ? "Opcional. Sirve para buscar el pago en el banco." : "Opcional."}
                >
                  <Input
                    value={referencia}
                    onChange={(e) => setReferencia(e.target.value)}
                    placeholder={enBolivares ? "Ej. 5863" : "Recibo o nota"}
                  />
                </Campo>
              </div>

              <details>
                <summary className="cursor-pointer py-2 text-sm text-texto-suave">Agregar una nota</summary>
                <Campo
                  etiqueta="Nota"
                  ayuda="Si estás volviendo a cargar un pago que anulaste porque era de otra clienta, deja la referencia vacía y escríbela aquí."
                >
                  <Input value={notas} onChange={(e) => setNotas(e.target.value)} maxLength={1000} />
                </Campo>
              </details>
            </Tarjeta>
          )}
        </div>

        <Tarjeta className="lg:sticky lg:top-6 lg:self-start">
          <p className="marca-serif mb-3 text-lg">Resumen</p>
          {!venta ? (
            <p className="text-sm text-texto-suave">Elige a la clienta y la compra para ver cómo queda.</p>
          ) : (
            <dl className="space-y-2 text-sm">
              <Fila etiqueta="Clienta">{clienta?.cliente}</Fila>
              <Fila etiqueta="Compra">{venta.producto ?? venta.codigo}</Fila>
              <Fila etiqueta="Debe hoy"><Dinero valor={venta.saldo_usd} /></Fila>
              <hr className="border-borde" />
              <Fila etiqueta="Este pago">
                <span className="font-semibold tabular">{montoUsd ? usd(montoUsd) : "—"}</span>
              </Fila>
              {enBolivares && monto && tasaUsada && (
                <p className="text-xs text-texto-suave">{bs(monto)} a {bs(tasaUsada)} por $1</p>
              )}
              <Fila etiqueta="Quedará debiendo">
                <span className="tabular">
                  {montoUsd ? usd(haySobrante ? 0 : d(venta.saldo_usd).minus(montoUsd)) : "—"}
                </span>
              </Fila>
            </dl>
          )}

          {venta && faltantes.length > 0 && monto && (
            <ul className="mt-4 space-y-1 rounded-lg bg-ambar-suave p-3 text-sm text-ambar">
              {faltantes.map((f) => (
                <li key={f}>• {f}</li>
              ))}
            </ul>
          )}

          <Boton onClick={guardar} disabled={faltantes.length > 0 || registrar.isPending} className="mt-4 w-full">
            {registrar.isPending ? "Guardando…" : montoUsd ? `Registrar pago de ${usd(montoUsd)}` : "Registrar pago"}
          </Boton>
        </Tarjeta>
      </div>
    </>
  );
}

function Fila({ etiqueta, children }: { etiqueta: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-texto-suave">{etiqueta}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  );
}
