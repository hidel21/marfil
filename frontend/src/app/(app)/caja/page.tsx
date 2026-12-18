"use client";

import clsx from "clsx";
import Link from "next/link";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ArrowDownLeft, ArrowUpRight, BadgeCheck, Wallet } from "lucide-react";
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
  Vacio,
} from "@/components/ui";
import {
  useAnularMovimientoCaja,
  useCaja,
  useRegistrarMovimientoCaja,
  useSocios,
} from "@/hooks/datos";
import { FalloApi } from "@/lib/api";
import { CANALES_BS, CANALES_DIVISA, etiquetaCanal } from "@/lib/canales";
import { bs, usd } from "@/lib/dinero";
import { fecha, hoyLocal } from "@/lib/formato";
import type { MovimientoCaja } from "@/lib/tipos";

/**
 * Caja: cuánta plata tiene la tienda y por qué movimiento llegó a eso.
 *
 * Cobros, gastos y compras aparecen solos. Aquí solo se anota lo que no pasa por otra
 * pantalla: la plata que la dueña puso, la que sacó para ella y la que había al empezar.
 *
 * El número grande es el saldo **registrado** en dólares, no «lo que hay en caja»:
 * suma todas las monedas convertidas e incluye pagos que nadie comparó todavía con el
 * banco. Por eso se separa en «Confirmado» y «Por verificar».
 */

const NOMBRE_TIPO: Record<MovimientoCaja["tipo"], string> = {
  cobro: "Pago de cliente",
  reverso_cobro: "Pago anulado",
  gasto: "Gasto",
  compra: "Compra de mercancía",
  aporte: "Dinero que puse",
  retiro: "Dinero que saqué",
  ajuste: "Corrección del saldo",
};

/** USD incluye lo que se anotó sin moneda (lo que pusiste o sacaste, gastos sin monto en Bs). */
const NOMBRE_MONEDA: Record<string, string> = { VES: "En bolívares", USD: "En dólares (y lo anotado sin moneda)", USDT: "En USDT" };

type Periodo = "todo" | "mes" | "mes-ant";

function rango(periodo: Periodo): [string, string] {
  const hoy = hoyLocal();
  if (periodo === "todo") return ["", ""];
  const [a = 2026, m = 1] = hoy.split("-").map(Number);
  const desde = (anio: number, mes: number) => `${anio}-${String(mes).padStart(2, "0")}-01`;
  if (periodo === "mes") return [desde(a, m), hoy];
  const [ma, mm] = m === 1 ? [a - 1, 12] : [a, m - 1];
  const ultimo = new Date(Date.UTC(ma, mm, 0)).getUTCDate();
  return [desde(ma, mm), `${ma}-${String(mm).padStart(2, "0")}-${ultimo}`];
}

export default function Caja() {
  const [periodo, setPeriodo] = useState<Periodo>("todo");
  const [accion, setAccion] = useState<Accion | null>(null);
  const [desde, hasta] = rango(periodo);
  const filtros = useMemo(() => ({ ...(desde ? { desde } : {}), ...(hasta ? { hasta } : {}) }), [desde, hasta]);
  const caja = useCaja(filtros);
  const d = caja.data;

  const minimo = (d?.movimientos ?? []).reduce<number | null>((m, x) => {
    const s = Number(x.saldo_usd);
    return m === null || s < m ? s : m;
  }, null);

  return (
    <>
      <Titulo detalle="Sube con cada pago de tus clientes y baja con cada compra o gasto.">Caja</Titulo>

      {caja.isError ? (
        <ErrorCarga que="la caja" onReintentar={() => caja.refetch()} />
      ) : !d ? (
        <Cargando que="Cargando la caja" />
      ) : (
        <>
          <div className="mb-5 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <Tarjeta>
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-sm text-texto-suave">Saldo registrado (en dólares)</p>
                  <p className={clsx("marca-titulo mt-1 text-4xl", Number(d.saldo_actual_usd) < 0 && "text-critico")}>
                    <Dinero valor={d.saldo_actual_usd} cero="$0.00" />
                  </p>
                </div>
                <span className="grid size-11 place-items-center rounded-xl bg-marca-suave text-marca">
                  <Wallet className="size-5" />
                </span>
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-3 border-t border-borde pt-3 text-sm">
                <div>
                  <dt className="text-texto-suave">Confirmado</dt>
                  <dd className="font-semibold text-ok"><Dinero valor={d.confirmado_usd} cero="$0.00" /></dd>
                </div>
                <div>
                  <dt className="text-texto-suave">Por verificar</dt>
                  <dd className="font-semibold text-ambar"><Dinero valor={d.por_verificar_usd} cero="$0.00" /></dd>
                </div>
              </dl>
              {Number(d.por_verificar_usd) > 0 && (
                <Link href="/pagos/confirmar" className="mt-3 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-marca underline">
                  <BadgeCheck className="size-4" />
                  Revisar pagos por verificar en el banco
                </Link>
              )}
            </Tarjeta>

            <Tarjeta>
              <p className="mb-2 text-sm font-medium">¿Qué quieres anotar?</p>
              <div className="grid gap-2">
                <Boton variante="secundario" className="justify-start" onClick={() => setAccion("puse")}>
                  <ArrowDownLeft className="size-4 text-ok" /> Puse dinero en el negocio
                </Boton>
                <Boton variante="secundario" className="justify-start" onClick={() => setAccion("saque")}>
                  <ArrowUpRight className="size-4 text-critico" /> Saqué dinero para mí
                </Boton>
                <Boton variante="secundario" className="justify-start" onClick={() => setAccion("inicial")}>
                  <Wallet className="size-4 text-marca" /> Dinero que tenía al empezar
                </Boton>
              </div>
              <button type="button" onClick={() => setAccion("correccion")} className="mt-2 min-h-11 text-sm text-texto-suave underline">
                Corregir el saldo para que coincida con lo que hay
              </button>
            </Tarjeta>
          </div>

          {accion && <NuevoMovimiento key={accion} accion={accion} alCerrar={() => setAccion(null)} />}

          {minimo !== null && minimo < 0 && (
            <div className="mb-5">
              <Aviso tono="ambar" titulo="Hay más salidas que entradas anotadas">
                En algún momento salió más plata de la que había entrado (<Dinero valor={minimo.toFixed(2)} />{" "}
                en el peor punto). Revisa si falta anotar el dinero con el que empezaste o alguna vez que
                pusiste plata para comprar mercancía.
              </Aviso>
            </div>
          )}

          <Tarjeta className="mb-5 space-y-3">
            <Opciones<Periodo>
              valor={periodo}
              onCambiar={setPeriodo}
              columnas={3}
              opciones={[
                { valor: "todo", etiqueta: "Desde el principio" },
                { valor: "mes", etiqueta: "Este mes" },
                { valor: "mes-ant", etiqueta: "Mes pasado" },
              ]}
            />
            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <Cifra etiqueta="Había al inicio" valor={d.periodo.saldo_inicial_usd} />
              <Cifra etiqueta="Entró" valor={d.periodo.entradas_usd} tono="ok" />
              <Cifra etiqueta="Salió" valor={d.periodo.salidas_usd} tono="critico" />
              <Cifra etiqueta="Quedó al final" valor={d.periodo.saldo_final_usd} fuerte />
            </dl>
            {d.por_moneda.length > 1 && (
              <div className="border-t border-borde pt-3 text-sm">
                <p className="mb-1 text-texto-suave">Por moneda, en esa moneda:</p>
                <ul className="flex flex-wrap gap-x-5 gap-y-1">
                  {d.por_moneda.map((m) => (
                    <li key={m.moneda}>
                      {NOMBRE_MONEDA[m.moneda] ?? m.moneda}:{" "}
                      <strong className="tabular">{m.moneda === "VES" ? bs(m.neto) : usd(m.neto)}</strong>
                    </li>
                  ))}
                </ul>
                <p className="mt-1 text-xs text-texto-suave">
                  Es lo que entró menos lo que salió en cada una. Lo que anotaste en dólares sin decir la
                  moneda real cuenta como dólares, y no incluye cuando cambias bolívares por dólares.
                </p>
              </div>
            )}
          </Tarjeta>

          {!d.movimientos.length ? (
            <Vacio titulo="Todavía no hay movimientos" detalle="Los pagos de tus clientes, las compras y los gastos van a aparecer aquí." />
          ) : (
            <Movimientos movimientos={d.movimientos} />
          )}
          {d.truncado && (
            <p className="mt-2 text-sm text-texto-suave">
              Se muestran los {d.movimientos.length} más recientes. Elige «Este mes» para ver el resto.
            </p>
          )}
        </>
      )}
    </>
  );
}

function Cifra({ etiqueta, valor, tono, fuerte }: { etiqueta: string; valor: string; tono?: "ok" | "critico"; fuerte?: boolean }) {
  return (
    <div>
      <dt className="text-texto-suave">{etiqueta}</dt>
      <dd className={clsx("mt-1 tabular", fuerte ? "text-lg font-semibold" : "font-medium", tono === "ok" && "text-ok", tono === "critico" && "text-critico")}>
        <Dinero valor={valor} cero="$0.00" />
      </dd>
    </div>
  );
}

/** Un monto con signo: verde lo que entra, rojo lo que sale. */
function Monto({ valor }: { valor: string }) {
  const n = Number(valor);
  return (
    <span className={clsx("tabular font-semibold", n > 0 ? "text-ok" : n < 0 ? "text-critico" : "")}>
      {n > 0 ? "+" : ""}
      <Dinero valor={valor} />
    </span>
  );
}

function Movimientos({ movimientos }: { movimientos: MovimientoCaja[] }) {
  const anular = useAnularMovimientoCaja();
  const [anulando, setAnulando] = useState<{ id: number; motivo: string } | null>(null);

  async function confirmar() {
    if (!anulando) return;
    try {
      await anular.mutateAsync({ id: anulando.id, motivo: anulando.motivo.trim() });
      toast.success("Movimiento anulado", { description: "Deja de contar en la caja, pero queda registrado." });
      setAnulando(null);
    } catch (err) {
      toast.error(err instanceof FalloApi ? err.mensaje : "No pudimos anularlo");
    }
  }

  return (
    <Tarjeta className="divide-y divide-borde p-0">
      {movimientos.map((m) => (
        <div key={`${m.origen}-${m.origen_id}`} className={clsx("p-4", m.tipo === "reverso_cobro" && "bg-critico-suave/30")}>
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-2">
              {Number(m.monto_usd) >= 0 ? (
                <ArrowDownLeft className="mt-0.5 size-5 shrink-0 text-ok" aria-label="Entró" />
              ) : (
                <ArrowUpRight className="mt-0.5 size-5 shrink-0 text-critico" aria-label="Salió" />
              )}
              <div className="min-w-0">
                <p className="font-medium">{m.concepto}</p>
                <p className="text-sm text-texto-suave">
                  {fecha(m.fecha)} · {NOMBRE_TIPO[m.tipo] ?? m.tipo}
                  {m.canal && ` · ${etiquetaCanal(m.canal)}`}
                  {m.moneda === "VES" && ` · ${bs(m.monto_moneda)}`}
                </p>
              </div>
            </div>
            <div className="shrink-0 text-right">
              <Monto valor={m.monto_usd} />
              <p className="text-xs text-texto-suave">
                quedó <Dinero valor={m.saldo_usd} cero="$0.00" />
              </p>
            </div>
          </div>
          {m.origen === "manual" && anulando?.id !== m.origen_id && (
            <Boton variante="fantasma" className="mt-1 text-texto-suave" onClick={() => setAnulando({ id: m.origen_id, motivo: "" })}>
              Anular este movimiento
            </Boton>
          )}
          {m.origen === "manual" && anulando?.id === m.origen_id && (
            <div className="mt-2 space-y-2 rounded-xl border border-critico/30 bg-critico-suave p-3 text-sm text-critico">
              <p>Deja de contar en la caja, pero queda registrado. ¿Por qué lo anulas?</p>
              <Input autoFocus value={anulando.motivo} onChange={(e) => setAnulando({ ...anulando, motivo: e.target.value })} placeholder="Ej. lo anoté dos veces" />
              <div className="flex flex-wrap gap-2">
                <Boton variante="peligro" disabled={anulando.motivo.trim().length < 5 || anular.isPending} onClick={confirmar}>
                  Sí, anularlo
                </Boton>
                <Boton variante="secundario" onClick={() => setAnulando(null)}>No, dejarlo</Boton>
              </div>
            </div>
          )}
        </div>
      ))}
    </Tarjeta>
  );
}

type Accion = "puse" | "saque" | "inicial" | "correccion";

const TEXTO_ACCION: Record<Accion, { titulo: string; concepto: string; boton: string }> = {
  puse: { titulo: "Puse dinero en el negocio", concepto: "Dinero que puse en el negocio", boton: "Anotar dinero que puse" },
  saque: { titulo: "Saqué dinero para mí", concepto: "Dinero que saqué", boton: "Anotar dinero que saqué" },
  inicial: { titulo: "Dinero que tenía al empezar", concepto: "Dinero al empezar", boton: "Anotar dinero inicial" },
  correccion: { titulo: "Corregir el saldo", concepto: "Corrección del saldo", boton: "Anotar corrección" },
};

function NuevoMovimiento({ accion, alCerrar }: { accion: Accion; alCerrar: () => void }) {
  const registrar = useRegistrarMovimientoCaja();
  const socios = useSocios();
  const texto = TEXTO_ACCION[accion];
  const listaSocios = socios.data?.items ?? [];
  // Con un solo socio no hay nada que elegir: es ese.
  const [socio, setSocio] = useState("");
  const socioElegido = socio || (listaSocios.length === 1 ? String(listaSocios[0]?.id ?? "") : "");
  const [sentido, setSentido] = useState<"entrada" | "salida" | "">("");
  const [fechaMov, setFechaMov] = useState(hoyLocal());
  const [monto, setMonto] = useState("");
  const [canal, setCanal] = useState("");
  const [nota, setNota] = useState("");

  const conSocia = accion === "puse" || accion === "saque";
  const listo =
    Number(monto) > 0 && (!conSocia || Boolean(socioElegido)) && (accion !== "correccion" || Boolean(sentido)) && !registrar.isPending;

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (!listo) return;
    const sentidoFinal: "entrada" | "salida" = accion === "inicial" ? "entrada" : sentido === "salida" ? "salida" : "entrada";
    try {
      await registrar.mutateAsync({
        fecha: fechaMov,
        tipo: accion === "puse" ? "aporte" : accion === "saque" ? "retiro" : "ajuste",
        monto_usd: monto,
        concepto: texto.concepto,
        ...(conSocia ? { socio_id: Number(socioElegido) } : { sentido: sentidoFinal }),
        ...(canal ? { canal } : {}),
        ...(nota.trim() ? { notas: nota.trim() } : {}),
      });
      toast.success("Anotado en la caja");
      alCerrar();
    } catch (err) {
      const fallo = err instanceof FalloApi ? err : null;
      toast.error(fallo?.mensaje ?? "No pudimos anotarlo", { description: fallo?.sugerencia, duration: 12_000 });
    }
  }

  return (
    <Tarjeta className="mb-5">
      <form onSubmit={guardar} className="space-y-4">
        <p className="marca-titulo text-xl">{texto.titulo}</p>
        {accion === "correccion" && (
          <Opciones<"entrada" | "salida">
            valor={sentido}
            onCambiar={setSentido}
            opciones={[
              { valor: "entrada", etiqueta: "Hay más plata de la anotada", detalle: "Suma la diferencia" },
              { valor: "salida", etiqueta: "Hay menos plata de la anotada", detalle: "Resta la diferencia" },
            ]}
          />
        )}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Campo etiqueta={accion === "correccion" ? "Diferencia en dólares" : "Monto en dólares"} requerido>
            <Input type="number" inputMode="decimal" min="0.01" step="0.01" value={monto} onChange={(e) => setMonto(e.target.value)} autoFocus />
          </Campo>
          <Campo etiqueta="Fecha" ayuda="El día en que se movió la plata.">
            <Input type="date" value={fechaMov} max={hoyLocal()} onChange={(e) => setFechaMov(e.target.value)} />
          </Campo>
          {conSocia && listaSocios.length > 1 && (
            <Campo etiqueta="¿Quién?" requerido>
              <Select value={socioElegido} onChange={(e) => setSocio(e.target.value)}>
                <option value="">Elige…</option>
                {listaSocios.map((s) => (
                  <option key={s.id} value={s.id}>{s.nombre}</option>
                ))}
              </Select>
            </Campo>
          )}
          <Campo etiqueta="¿Por dónde?" ayuda="Opcional.">
            <Select value={canal} onChange={(e) => setCanal(e.target.value)}>
              <option value="">No lo sé / no importa</option>
              {[...CANALES_BS, ...CANALES_DIVISA]
                .filter((c) => !c.valor.startsWith("otro:"))
                .map((c) => (
                  <option key={c.valor} value={c.valor}>{c.etiqueta}</option>
                ))}
            </Select>
          </Campo>
        </div>
        <Campo etiqueta="Nota" ayuda="Opcional. Para qué fue, por ejemplo «para el pedido de diciembre».">
          <Input value={nota} onChange={(e) => setNota(e.target.value)} maxLength={1000} />
        </Campo>
        {conSocia && listaSocios.length === 0 && !socios.isLoading && (
          <Insignia tono="ambar">No hay socios cargados: agrégalo en Configuración → Socios.</Insignia>
        )}
        <div className="flex flex-wrap gap-2">
          <Boton type="submit" disabled={!listo}>{texto.boton}</Boton>
          <Boton type="button" variante="secundario" onClick={alCerrar}>Cancelar</Boton>
        </div>
      </form>
    </Tarjeta>
  );
}
