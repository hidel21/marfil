"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Plus, ReceiptText } from "lucide-react";
import { Dinero } from "@/components/dinero";
import { Boton, Campo, Cargando, ErrorCarga, Input, Opciones, Select, Tarjeta, Titulo, Vacio } from "@/components/ui";
import { useCategoriasGasto, useCrearGasto, useGastos, useTasaSugerida } from "@/hooks/datos";
import { FalloApi } from "@/lib/api";
import { CANALES_BS, CANALES_DIVISA, etiquetaCanal } from "@/lib/canales";
import { bs, d, usd } from "@/lib/dinero";
import { fecha, hoyLocal } from "@/lib/formato";

/**
 * Arranque para una tienda sin gastos todavía. Las que se usan de verdad salen del
 * backend, así que esta lista solo cubre el primer gasto y después queda de complemento.
 */
const CATEGORIAS_SUGERIDAS = ["publicidad", "envíos", "empaque", "transporte", "servicios", "local", "otros"];
const OTRA = "__otra__";

/**
 * Gastos: lo que cuesta mantener la tienda, aparte de comprar mercancía.
 *
 * Se puede anotar en bolívares: antes se elegía «pago móvil» pero el monto solo se
 * escribía en dólares, y la dueña tenía que hacer la cuenta a mano.
 */
export default function Gastos() {
  // Dentro del componente: si la app queda abierta pasada la medianoche, «hoy» tiene
  // que ser el día nuevo, no el de cuando se cargó la página.
  const hoy = hoyLocal();
  const [desde, setDesde] = useState(`${hoy.slice(0, 8)}01`);
  const [hasta, setHasta] = useState(hoy);
  const [formulario, setFormulario] = useState(false);
  const consulta = useGastos({ desde, hasta });

  return (
    <>
      <Titulo
        detalle="Lo que cuesta mantener el negocio: publicidad, envíos, empaques…"
        accion={
          <Boton onClick={() => setFormulario(!formulario)}>
            <Plus className="size-4" />
            Anotar un gasto
          </Boton>
        }
      >
        Gastos
      </Titulo>

      {formulario && <NuevoGasto alCerrar={() => setFormulario(false)} />}

      <Tarjeta className="mb-5">
        <div className="flex flex-wrap items-end gap-3">
          <Campo etiqueta="Desde">
            <Input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} />
          </Campo>
          <Campo etiqueta="Hasta">
            <Input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} />
          </Campo>
          <div className="ml-auto">
            <p className="text-sm text-texto-suave">Gastaste en esas fechas</p>
            <p className="marca-titulo text-3xl"><Dinero valor={consulta.data?.total_usd ?? "0"} cero="$0.00" /></p>
          </div>
        </div>
      </Tarjeta>

      {consulta.isError ? (
        <ErrorCarga que="los gastos" onReintentar={() => consulta.refetch()} />
      ) : consulta.isLoading ? (
        <Cargando que="Cargando gastos" />
      ) : !consulta.data?.items.length ? (
        <Vacio titulo="No hay gastos en esas fechas" detalle="Toca «Anotar un gasto» para agregar uno." />
      ) : (
        <div className="space-y-3">
          {consulta.data.items.map((g) => (
            <Tarjeta key={g.id} className="grid gap-3 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center">
              <span className="grid size-11 place-items-center rounded-xl bg-marca-suave text-marca"><ReceiptText className="size-5" /></span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium">{g.descripcion}</p>
                  <span className="rounded-full bg-fondo px-2 py-0.5 text-xs capitalize text-texto-suave">{g.categoria}</span>
                </div>
                <p className="text-sm text-texto-suave">
                  {fecha(g.fecha)}
                  {g.canal ? ` · ${etiquetaCanal(g.canal)}` : ""}
                  {g.monto_bs ? ` · ${bs(g.monto_bs)}` : ""}
                </p>
              </div>
              <Dinero valor={g.monto_usd} className="text-lg font-semibold" />
            </Tarjeta>
          ))}
        </div>
      )}
    </>
  );
}

function NuevoGasto({ alCerrar }: { alCerrar: () => void }) {
  const crear = useCrearGasto();
  const categorias = useCategoriasGasto();
  const hoy = hoyLocal();
  const [fechaGasto, setFechaGasto] = useState(hoy);
  const [categoria, setCategoria] = useState("");
  const [categoriaNueva, setCategoriaNueva] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [moneda, setMoneda] = useState<"usd" | "bs">("bs");
  const [monto, setMonto] = useState("");
  const [canal, setCanal] = useState("pago_movil");
  const [nota, setNota] = useState("");
  const tasa = useTasaSugerida(fechaGasto, "bcv");

  const usadas = (categorias.data ?? []).map((c) => c.categoria);
  const opciones = [...usadas, ...CATEGORIAS_SUGERIDAS.filter((c) => !usadas.includes(c))];
  const elegida = categoria === OTRA ? categoriaNueva.trim() : categoria;
  const tasaValor = tasa.data?.valor;
  const montoUsd = monto ? (moneda === "bs" ? (tasaValor ? d(monto).div(d(tasaValor)) : null) : d(monto)) : null;

  const faltantes: string[] = [];
  if (!elegida) faltantes.push("Elige o escribe una categoría.");
  if (descripcion.trim().length < 2) faltantes.push("Escribe en qué gastaste.");
  if (!monto || Number(monto) <= 0) faltantes.push("Escribe cuánto gastaste.");
  if (moneda === "bs" && !tasaValor) faltantes.push("Falta la tasa BCV de ese día: anótalo en dólares.");

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (faltantes.length || !montoUsd) return;
    try {
      await crear.mutateAsync({
        fecha: fechaGasto,
        categoria: elegida,
        descripcion: descripcion.trim(),
        monto_usd: montoUsd.toDecimalPlaces(2).toString(),
        ...(moneda === "bs" ? { monto_bs: monto, tasa_aplicada: tasaValor } : {}),
        ...(canal ? { canal: canal.replace(/^otro:.*/, "otro") } : {}),
        ...(nota.trim() ? { notas: nota.trim() } : {}),
      });
      toast.success("Gasto anotado", { description: usadas.includes(elegida) ? undefined : `Categoría nueva: ${elegida}` });
      alCerrar();
    } catch (err) {
      const fallo = err instanceof FalloApi ? err : null;
      toast.error(fallo?.mensaje ?? "No pudimos anotar el gasto", { description: fallo?.sugerencia, duration: 12_000 });
    }
  }

  return (
    <Tarjeta className="mb-5">
      <form onSubmit={guardar} className="space-y-4">
        <p className="marca-titulo text-xl">Anotar un gasto</p>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="sm:col-span-2">
            <Campo etiqueta="¿En qué gastaste?" requerido>
              <Input value={descripcion} onChange={(e) => setDescripcion(e.target.value)} placeholder="Ej. Publicidad en Instagram" autoFocus />
            </Campo>
          </div>
          <Campo etiqueta="Categoría" requerido>
            <Select value={categoria} onChange={(e) => setCategoria(e.target.value)}>
              <option value="">Elige una…</option>
              {opciones.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
              <option value={OTRA}>+ Otra…</option>
            </Select>
          </Campo>
          {categoria === OTRA && (
            <Campo etiqueta="Nombre de la categoría" requerido>
              <Input value={categoriaNueva} onChange={(e) => setCategoriaNueva(e.target.value)} placeholder="Ej. mantenimiento" minLength={2} maxLength={64} />
            </Campo>
          )}
        </div>
        <Opciones<"usd" | "bs">
          valor={moneda}
          onCambiar={(m) => {
            setMoneda(m);
            setCanal(m === "bs" ? "pago_movil" : "efectivo_usd");
          }}
          opciones={[
            { valor: "bs", etiqueta: "Lo pagué en bolívares" },
            { valor: "usd", etiqueta: "Lo pagué en dólares o USDT" },
          ]}
        />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Campo
            etiqueta={moneda === "bs" ? "¿Cuánto? (en bolívares)" : "¿Cuánto? (en dólares)"}
            requerido
            ayuda={
              moneda === "bs" && montoUsd && tasaValor
                ? `Son ${usd(montoUsd)} a tasa BCV de ${bs(tasaValor)} por $1.`
                : undefined
            }
          >
            <Input type="number" inputMode="decimal" min="0.01" step="0.01" value={monto} onChange={(e) => setMonto(e.target.value)} />
          </Campo>
          <Campo etiqueta="¿Con qué pagaste?">
            <Select value={canal} onChange={(e) => setCanal(e.target.value)}>
              {(moneda === "bs" ? CANALES_BS : CANALES_DIVISA)
                .filter((c) => !c.valor.startsWith("otro:"))
                .map((c) => (
                  <option key={c.valor} value={c.valor}>{c.etiqueta}</option>
                ))}
            </Select>
          </Campo>
          <Campo etiqueta="Fecha">
            <Input type="date" value={fechaGasto} max={hoy} onChange={(e) => setFechaGasto(e.target.value)} />
          </Campo>
        </div>
        <Campo etiqueta="Nota" ayuda="Opcional. Quién lo pidió, contra qué factura, lo que haga falta recordar.">
          <Input value={nota} onChange={(e) => setNota(e.target.value)} maxLength={1000} />
        </Campo>
        {faltantes.length > 0 && monto && (
          <ul className="space-y-1 rounded-lg bg-ambar-suave p-3 text-sm text-ambar">
            {faltantes.map((f) => (
              <li key={f}>• {f}</li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-2">
          <Boton type="submit" disabled={faltantes.length > 0 || crear.isPending}>
            {montoUsd ? `Anotar gasto de ${usd(montoUsd)}` : "Anotar gasto"}
          </Boton>
          <Boton type="button" variante="secundario" onClick={alCerrar}>Cancelar</Boton>
        </div>
      </form>
    </Tarjeta>
  );
}
