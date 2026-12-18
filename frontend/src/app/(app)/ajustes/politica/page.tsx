"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Boton, Campo, Cargando, ErrorCarga, Input, Opciones, Tarjeta, Titulo } from "@/components/ui";
import { api, FalloApi } from "@/lib/api";
import { d, usd } from "@/lib/dinero";
import { hoyLocal } from "@/lib/formato";
import { CLAVE_PRECIOS_REVISADOS, useMarcaGuia } from "@/lib/guia";

type Politica = {
  parametros: Array<{ clave: string; valor: string }>;
  ejemplo: { costo_usd: string; precio_divisa_usd: string; precio_bcv_usd: string; explicacion: string };
};

/**
 * Precios: cuánto le gana la tienda a cada producto.
 *
 * Antes la pantalla pedía escribir «0.70» para decir 70 % y mostraba las claves
 * internas (GANANCIA_DIVISA). Ahora se escribe el porcentaje y se ve, con un ejemplo
 * en plata, a cuánto quedaría un producto.
 */
const PRINCIPALES = [
  { clave: "GANANCIA_DIVISA", etiqueta: "Cuando te pagan en dólares o USDT" },
  { clave: "GANANCIA_BCV", etiqueta: "Cuando te pagan en bolívares (tasa BCV)" },
] as const;

const OTROS: Record<string, string> = {
  TASA_COMISION: "Comisión de los vendedores (sobre la ganancia)",
  TOLERANCIA_PRECIO_PCT: "Cuánto puedes bajar un precio sin escribir un motivo",
};

const COSTO_EJEMPLO = 10;

export default function Precios() {
  const qc = useQueryClient();
  const consulta = useQuery({ queryKey: ["ajustes", "politica"], queryFn: () => api.get<Politica>("/ajustes/politica"), staleTime: 60_000 });
  const cambiar = useMutation({
    mutationFn: (c: unknown) => api.post("/ajustes/politica", c),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["ajustes", "politica"] });
      qc.invalidateQueries({ queryKey: ["productos"] });
    },
  });
  const [clave, setClave] = useState<string>("GANANCIA_DIVISA");
  const [porcentaje, setPorcentaje] = useState("");
  const [desde, setDesde] = useState(hoyLocal());

  // Pasar por aquí ya es revisar los precios: el paso de la guía del Inicio se marca.
  const [revisados, marcarRevisados] = useMarcaGuia(CLAVE_PRECIOS_REVISADOS);
  useEffect(() => {
    if (!revisados) marcarRevisados();
  }, [revisados, marcarRevisados]);

  const esOtro = clave in OTROS;
  const valor = (c: string) => consulta.data?.parametros.find((p) => p.clave === c)?.valor;
  const pct = (v: string | undefined) => (v === undefined ? "—" : `${d(v).times(100).toDecimalPlaces(1).toString()} %`);
  const vendeA = (ganancia: string | number) => usd(d(COSTO_EJEMPLO).times(d(1).plus(d(ganancia))));

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    try {
      await cambiar.mutateAsync({
        clave,
        valor: d(porcentaje).div(100).toString(),
        desde,
        motivo: "Cambio desde la pantalla de precios",
      });
      toast.success("Listo: los precios nuevos ya se usan", {
        description: "Las ventas anteriores conservan el precio con que se hicieron.",
      });
      setPorcentaje("");
    } catch (err) {
      toast.error(err instanceof FalloApi ? err.mensaje : "No pudimos guardar el cambio");
    }
  }

  if (consulta.isError) return <ErrorCarga que="tus precios" onReintentar={() => consulta.refetch()} />;
  if (consulta.isLoading) return <Cargando que="Cargando tus precios" />;

  return (
    <>
      <Titulo detalle="El precio de cada producto se calcula solo, sumándole al costo lo que le ganas.">
        Tus precios
      </Titulo>

      <div className="grid gap-5 lg:grid-cols-[1fr_24rem]">
        <div className="space-y-3">
          {PRINCIPALES.map((p) => (
            <Tarjeta key={p.clave}>
              <p className="text-sm text-texto-suave">{p.etiqueta}, le ganas</p>
              <p className="marca-titulo mt-1 text-4xl">{pct(valor(p.clave))}</p>
              {valor(p.clave) && (
                <p className="mt-1 text-sm text-texto-suave">
                  Un producto que te cuesta {usd(COSTO_EJEMPLO)} se vende en <strong className="text-texto">{vendeA(valor(p.clave) ?? 0)}</strong>.
                </p>
              )}
            </Tarjeta>
          ))}
          <details className="rounded-2xl border border-borde bg-superficie p-4 text-sm">
            <summary className="cursor-pointer font-medium">Otras opciones</summary>
            <ul className="mt-3 space-y-2">
              {Object.entries(OTROS).map(([c, etiqueta]) =>
                valor(c) !== undefined ? (
                  <li key={c} className="flex flex-wrap items-center justify-between gap-3">
                    <span className="text-texto-suave">{etiqueta}</span>
                    <span className="flex items-center gap-2">
                      <strong>{pct(valor(c))}</strong>
                      <Boton type="button" variante="secundario" onClick={() => { setClave(c); setPorcentaje(""); }}>
                        Cambiar
                      </Boton>
                    </span>
                  </li>
                ) : null,
              )}
            </ul>
          </details>
        </div>

        <Tarjeta>
          <h2 className="marca-titulo mb-4 text-xl">{esOtro ? `Cambiar: ${OTROS[clave]}` : "Cambiar lo que le ganas"}</h2>
          <form onSubmit={guardar} className="space-y-4">
            {esOtro && (
              <button type="button" className="min-h-11 text-sm text-texto-suave underline" onClick={() => setClave("GANANCIA_DIVISA")}>
                Volver a cambiar lo que le ganas
              </button>
            )}
            {!esOtro && <Opciones<string>
              valor={clave}
              onCambiar={setClave}
              opciones={[
                { valor: "GANANCIA_DIVISA", etiqueta: "En dólares" },
                { valor: "GANANCIA_BCV", etiqueta: "En bolívares" },
              ]}
            />}
            <Campo etiqueta={esOtro ? "Nuevo porcentaje" : "Nuevo porcentaje de ganancia"} ayuda="Escribe solo el número. Ej. 70 para 70 %.">
              <div className="flex items-center gap-2">
                <Input type="number" inputMode="decimal" min="0" max="1000" step="0.1" value={porcentaje} onChange={(e) => setPorcentaje(e.target.value)} required />
                <span className="text-lg">%</span>
              </div>
            </Campo>
            {!esOtro && porcentaje !== "" && Number(porcentaje) >= 0 && (
              <p className="rounded-xl bg-marca-suave p-3 text-sm text-marca">
                Con {porcentaje} %, un producto que te cuesta {usd(COSTO_EJEMPLO)} se vendería en{" "}
                <strong>{vendeA(d(porcentaje).div(100).toString())}</strong>.
              </p>
            )}
            <details className="text-sm">
              <summary className="cursor-pointer py-2 text-texto-suave">¿Desde otra fecha?</summary>
              <Campo etiqueta="Desde">
                <Input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} required />
              </Campo>
            </details>
            <Boton className="w-full" type="submit" disabled={cambiar.isPending || porcentaje === ""}>
              Guardar
            </Boton>
          </form>
        </Tarjeta>
      </div>
    </>
  );
}
