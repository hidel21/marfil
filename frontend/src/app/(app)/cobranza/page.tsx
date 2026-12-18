"use client";

import clsx from "clsx";
import Link from "next/link";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ChevronDown, ChevronUp, MessageSquare, PhoneOff, Search, Wallet } from "lucide-react";
import { Dinero } from "@/components/dinero";
import {
  Aviso,
  Boton,
  Cargando,
  ErrorCarga,
  Input,
  Insignia,
  Opciones,
  Tarjeta,
  Titulo,
  Vacio,
} from "@/components/ui";
import {
  useAnularVenta,
  useCobranza,
  usePagosDeVenta,
  useResumenCobranza,
  useReversarPago,
} from "@/hooks/datos";
import { FalloApi } from "@/lib/api";
import { etiquetaCanal } from "@/lib/canales";
import { contar, fecha, relativo, telefonoLegible } from "@/lib/formato";
import { usd } from "@/lib/dinero";
import { ETIQUETA_SEMAFORO, EXPLICACION_SEMAFORO, TONO_SEMAFORO } from "@/lib/semaforo";
import type { ClienteEnCobranza, VentaEnCobranza } from "@/lib/tipos";

/**
 * Por cobrar: quién te debe, desde cuándo y cómo recordarle.
 *
 * Va por CLIENTE y no por venta: el recordatorio se le manda a una persona, y mandarle
 * cuatro mensajes por sus cuatro compras es cómo se pierde un cliente.
 *
 * En tarjetas y no en tabla: la tabla de nueve columnas obligaba a desplazarse de
 * lado en el teléfono, que es donde la dueña la mira.
 */

type Filtro = "todas" | "atraso" | "pronto";

export default function PorCobrar() {
  const [buscar, setBuscar] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("todas");
  const [abierta, setAbierta] = useState<number | null>(null);

  const resumen = useResumenCobranza();
  const clientes = useCobranza({ incluir_socios: true });

  const todas = useMemo(() => clientes.data ?? [], [clientes.data]);
  const filas = useMemo(() => {
    const q = buscar.trim().toLowerCase();
    return todas.filter((c) => {
      if (q && !c.cliente.toLowerCase().includes(q)) return false;
      if (filtro === "atraso") return c.dias_mora_maximo > 0;
      if (filtro === "pronto") return c.ventas.some((v) => v.semaforo === "por_vencer");
      return true;
    });
  }, [todas, buscar, filtro]);

  const sinTelefono = todas.filter((c) => !c.puede_notificar);
  const recordables = filas.filter((c) => c.puede_notificar);
  const totalDeuda = todas.reduce((a, c) => a + Number(c.deuda_usd), 0);
  const conAtraso = todas.filter((c) => c.dias_mora_maximo > 0);

  return (
    <>
      <Titulo
        detalle="Quién te debe, desde cuándo y cómo recordarle."
        accion={
          <Link href="/abonos/nuevo">
            <Boton>
              <Wallet className="size-4" />
              Registrar pago
            </Boton>
          </Link>
        }
      >
        Por cobrar
      </Titulo>

      {clientes.isError ? (
        <ErrorCarga que="quién te debe" onReintentar={() => clientes.refetch()} />
      ) : clientes.isLoading ? (
        <Cargando que="Buscando quién te debe" />
      ) : todas.length === 0 ? (
        <Vacio titulo="Nadie te debe nada" detalle="Las ventas que queden pendientes van a aparecer aquí." />
      ) : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-3">
            <Tarjeta>
              <p className="text-sm text-texto-suave">Te deben en total</p>
              <p className="marca-titulo mt-1 text-3xl"><Dinero valor={totalDeuda.toFixed(2)} /></p>
              <p className="mt-1 text-sm text-texto-suave">{contar(todas.length, "cliente", "clientes")}</p>
            </Tarjeta>
            <Tarjeta>
              <p className="text-sm text-texto-suave">Con atraso</p>
              <p className="marca-titulo mt-1 text-3xl">{conAtraso.length}</p>
              <p className="mt-1 text-sm text-texto-suave">
                <Dinero valor={conAtraso.reduce((a, c) => a + Number(c.deuda_usd), 0).toFixed(2)} />
              </p>
            </Tarjeta>
            {resumen.data?.metricas?.[0] && (
              <Tarjeta className="col-span-2 lg:col-span-1">
                <p className="text-sm text-texto-suave">{resumen.data.metricas[0].etiqueta}</p>
                <p className="marca-titulo mt-1 text-3xl">
                  {resumen.data.metricas[0].es_monto ? <Dinero valor={resumen.data.metricas[0].valor} /> : resumen.data.metricas[0].valor}
                </p>
              </Tarjeta>
            )}
          </div>

          {sinTelefono.length > 0 && (
            <div className="mb-5">
              <Aviso
                tono="ambar"
                titulo={`${contar(sinTelefono.length, "cliente", "clientes")} sin teléfono`}
                accion={
                  <Link href="/clientes?sin_telefono=1&con_deuda=1">
                    <Boton variante="secundario">Agregar teléfonos</Boton>
                  </Link>
                }
              >
                Sin su teléfono no se le puede recordar por WhatsApp.
              </Aviso>
            </div>
          )}

          <div className="mb-4 space-y-3">
            <label className="relative block">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-texto-suave" />
              <Input
                value={buscar}
                onChange={(e) => setBuscar(e.target.value)}
                placeholder="Buscar cliente por nombre"
                className="pl-10"
                aria-label="Buscar cliente"
              />
            </label>
            <Opciones<Filtro>
              valor={filtro}
              onCambiar={setFiltro}
              columnas={3}
              opciones={[
                { valor: "todas", etiqueta: `Todas (${todas.length})` },
                { valor: "atraso", etiqueta: `Con atraso (${conAtraso.length})` },
                {
                  valor: "pronto",
                  etiqueta: `Vencen pronto (${todas.filter((c) => c.ventas.some((v) => v.semaforo === "por_vencer")).length})`,
                },
              ]}
            />
            {recordables.length > 1 && (
              <Link href={`/recordatorios/lote?clientes=${recordables.map((c) => c.cliente_id).join(",")}`}>
                <Boton variante="secundario" className="w-full sm:w-auto">
                  <MessageSquare className="size-4" />
                  Recordar a {contar(recordables.length, "cliente", "clientes")} de esta lista
                </Boton>
              </Link>
            )}
          </div>

          {filas.length === 0 ? (
            <Vacio
              titulo={buscar ? `No encontramos a «${buscar}»` : "Nadie en este filtro"}
              detalle={buscar ? "Revisa cómo escribiste el nombre." : "Prueba con «Todas»."}
            />
          ) : (
            <div className="space-y-3">
              {filas.map((c) => (
                <TarjetaClienta
                  key={c.cliente_id}
                  clienta={c}
                  abierta={abierta === c.cliente_id}
                  onAbrir={() => setAbierta(abierta === c.cliente_id ? null : c.cliente_id)}
                />
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
}

function TarjetaClienta({
  clienta: c,
  abierta,
  onAbrir,
}: {
  clienta: ClienteEnCobranza;
  abierta: boolean;
  onAbrir: () => void;
}) {
  return (
    <Tarjeta className="p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-base font-semibold">{c.cliente}</p>
          <p className="text-sm text-texto-suave">
            {contar(c.ventas_abiertas, "compra pendiente", "compras pendientes")}
            {c.dias_mora_maximo > 0
              ? ` · atrasada ${c.dias_mora_maximo} días`
              : c.vencimiento_mas_viejo
                ? ` · paga el ${fecha(c.vencimiento_mas_viejo)}`
                : ""}
          </p>
          <p className="text-xs text-texto-suave">
            Último pago: {c.ultimo_abono_fecha ? relativo(c.ultimo_abono_fecha) : "nunca"}
            {c.ultimo_recordatorio_at && ` · último recordatorio: ${relativo(c.ultimo_recordatorio_at)}`}
          </p>
        </div>
        <div className="text-right">
          <p className="marca-titulo text-2xl"><Dinero valor={c.deuda_usd} /></p>
          <Insignia tono={TONO_SEMAFORO[c.semaforo]} titulo={EXPLICACION_SEMAFORO[c.semaforo]}>
            {ETIQUETA_SEMAFORO[c.semaforo]}
          </Insignia>
        </div>
      </div>

      <div className="mt-3 grid gap-2 sm:flex sm:flex-wrap">
        <Link href={`/abonos/nuevo?cliente=${c.cliente_id}`} className="sm:flex-none">
          <Boton className="w-full">
            <Wallet className="size-4" />
            Registrar pago
          </Boton>
        </Link>
        {c.puede_notificar ? (
          <Link href={`/recordatorios/lote?clientes=${c.cliente_id}`}>
            <Boton variante="secundario" className="w-full">
              <MessageSquare className="size-4" />
              Recordar por WhatsApp
            </Boton>
          </Link>
        ) : (
          <Link href="/clientes?sin_telefono=1&con_deuda=1">
            <Boton variante="secundario" className="w-full">
              <PhoneOff className="size-4" />
              Agregar su teléfono
            </Boton>
          </Link>
        )}
        <Boton variante="fantasma" onClick={onAbrir} aria-expanded={abierta}>
          {abierta ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
          {abierta ? "Ocultar compras" : "Ver sus compras"}
        </Boton>
      </div>

      {c.puede_notificar && <p className="mt-2 text-xs text-texto-suave">Teléfono {telefonoLegible(c.telefono_e164)}</p>}

      {abierta && (
        <div className="mt-3 space-y-3 border-t border-borde pt-3">
          {c.ventas.map((v) => (
            <Compra key={v.venta_id} venta={v} clienteId={c.cliente_id} />
          ))}
        </div>
      )}
    </Tarjeta>
  );
}

function Compra({ venta: v, clienteId }: { venta: VentaEnCobranza; clienteId: number }) {
  const [verPagos, setVerPagos] = useState(false);
  return (
    <div className="rounded-xl border border-borde bg-fondo/50 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium">{v.producto ?? "Compra"}</p>
          <p className="text-xs text-texto-suave">
            Compró el {fecha(v.fecha)} ·{" "}
            {v.dias_mora > 0 ? `atrasada ${v.dias_mora} días` : `paga el ${fecha(v.fecha_vencimiento)}`}
          </p>
        </div>
        <p className="text-sm">
          debe <strong><Dinero valor={v.saldo_usd} /></strong> de <Dinero valor={v.total_usd} />
        </p>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <Link href={`/abonos/nuevo?cliente=${clienteId}&venta=${v.venta_id}`}>
          <Boton variante="secundario">Registrar pago de esta compra</Boton>
        </Link>
        <Boton variante="fantasma" onClick={() => setVerPagos(!verPagos)}>
          {verPagos ? "Ocultar pagos" : `Ver pagos (${v.cantidad_abonos})`}
        </Boton>
        <AnularVenta ventaId={v.venta_id} producto={v.producto ?? "esta compra"} />
      </div>
      {verPagos && <PagosDeCompra ventaId={v.venta_id} />}
    </div>
  );
}

/**
 * Anular una venta: dos pasos y una explicación de lo que pasa.
 *
 * El primer toque solo abre la confirmación. El motivo es obligatorio en el servidor:
 * es lo que después explica por qué un mes tuvo menos ventas de las que se recordaban.
 */
function AnularVenta({ ventaId, producto }: { ventaId: number; producto: string }) {
  const [abierto, setAbierto] = useState(false);
  const [motivo, setMotivo] = useState("");
  const anular = useAnularVenta();

  async function confirmar() {
    try {
      const r = await anular.mutateAsync({ id: ventaId, motivo: motivo.trim() });
      toast.success("Venta anulada", {
        description:
          r.unidades_devueltas > 0
            ? `${contar(r.unidades_devueltas, "producto volvió", "productos volvieron")} al inventario.`
            : undefined,
      });
      setAbierto(false);
      setMotivo("");
    } catch (err) {
      const fallo = err instanceof FalloApi ? err : null;
      toast.error(fallo?.mensaje ?? "No pudimos anular la venta", { description: fallo?.sugerencia, duration: 12_000 });
    }
  }

  if (!abierto) {
    return (
      <Boton variante="fantasma" className="text-texto-suave" onClick={() => setAbierto(true)}>
        Anular venta
      </Boton>
    );
  }

  return (
    <div className="w-full space-y-2 rounded-xl border border-critico/30 bg-critico-suave p-3 text-sm text-critico">
      <p className="font-medium">¿Anular la venta de {producto}?</p>
      <p>Deja de contar como deuda y los productos vuelven al inventario. Si ya tiene pagos, primero hay que anularlos.</p>
      <Input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="¿Por qué la anulas? Ej. la devolvió" autoFocus />
      <div className="flex flex-wrap gap-2">
        <Boton variante="peligro" onClick={confirmar} disabled={motivo.trim().length < 5 || anular.isPending}>
          {anular.isPending ? "Anulando…" : "Sí, anular la venta"}
        </Boton>
        <Boton variante="secundario" onClick={() => { setAbierto(false); setMotivo(""); }}>
          No, dejarla
        </Boton>
      </div>
    </div>
  );
}

/**
 * Los pagos de una compra, para anular el que se cargó mal.
 *
 * Anular no borra el pago —el libro es inmutable— sino que agrega uno en contra: el
 * par queda visible y un pago ya anulado no se puede anular otra vez, así que ni se
 * ofrece. Por qué se anula se pregunta sin respuesta marcada: decide la fecha del
 * movimiento en contra, y elegirla de antemano era decidir por ella.
 */
function PagosDeCompra({ ventaId }: { ventaId: number }) {
  const pagos = usePagosDeVenta(ventaId);
  const reversar = useReversarPago();
  const [anulando, setAnulando] = useState<number | null>(null);
  const [motivo, setMotivo] = useState("");
  const [porque, setPorque] = useState<"error" | "devolucion" | "">("");

  const anulados = new Set((pagos.data ?? []).filter((p) => p.tipo === "reverso").map((p) => p.anula_pago_id));
  const lista = (pagos.data ?? []).filter((p) => p.tipo === "abono");

  async function confirmar(id: number) {
    try {
      await reversar.mutateAsync({ id, motivo: motivo.trim(), enFechaOriginal: porque === "error" });
      toast.success("Pago anulado", { description: "La deuda de esa compra vuelve a como estaba." });
      setAnulando(null);
      setMotivo("");
      setPorque("");
    } catch (err) {
      const fallo = err instanceof FalloApi ? err : null;
      toast.error(fallo?.mensaje ?? "No pudimos anular el pago", { description: fallo?.sugerencia, duration: 12_000 });
    }
  }

  if (pagos.isError) return <ErrorCarga que="los pagos" onReintentar={() => pagos.refetch()} />;
  if (pagos.isLoading) return <Cargando que="Cargando pagos" />;
  if (!lista.length) return <p className="mt-2 text-sm text-texto-suave">Todavía no tiene pagos.</p>;

  return (
    <div className="mt-3 space-y-2">
      {lista.map((p) => {
        const anulado = anulados.has(p.id);
        return (
          <div key={p.id} className={clsx("rounded-xl border border-borde bg-white p-3 text-sm", anulado && "opacity-70")}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong><Dinero valor={p.monto_usd} /></strong> · {fecha(p.fecha)} · {etiquetaCanal(p.canal)}
                {p.referencia && ` · ref. ${p.referencia}`}
              </span>
              {anulado ? (
                <Insignia tono="neutro">Pago anulado</Insignia>
              ) : anulando !== p.id ? (
                <Boton variante="fantasma" className="text-texto-suave" onClick={() => { setAnulando(p.id); setPorque(""); setMotivo(""); }}>
                  Anular este pago de {usd(p.monto_usd)}
                </Boton>
              ) : null}
            </div>
            {anulando === p.id && (
              <div className="mt-3 space-y-2">
                <p className="font-medium">¿Por qué lo anulas?</p>
                <Opciones<"error" | "devolucion">
                  valor={porque}
                  onCambiar={setPorque}
                  opciones={[
                    { valor: "error", etiqueta: "Lo cargué mal", detalle: "Monto o cliente equivocados" },
                    { valor: "devolucion", etiqueta: "Le devolví la plata hoy", detalle: "Una devolución real" },
                  ]}
                />
                <Input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Cuéntalo en pocas palabras. Ej. era de otro cliente" />
                <div className="flex flex-wrap gap-2">
                  <Boton
                    variante="peligro"
                    onClick={() => confirmar(p.id)}
                    disabled={!porque || motivo.trim().length < 5 || reversar.isPending}
                  >
                    Sí, anular el pago
                  </Boton>
                  <Boton variante="secundario" onClick={() => setAnulando(null)}>No, dejarlo</Boton>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
