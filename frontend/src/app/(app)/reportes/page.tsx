"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Download, FileDown, FileText } from "lucide-react";
import { Dinero } from "@/components/dinero";
import { Boton, Cargando, ErrorCarga, Input, Insignia, Opciones, Tarjeta, Titulo, Vacio } from "@/components/ui";
import { api, FalloApi } from "@/lib/api";
import { etiquetaCanal } from "@/lib/canales";
import { usd } from "@/lib/dinero";
import { fecha } from "@/lib/formato";

type Pago = {
  id: number;
  fecha: string;
  tipo: string;
  venta: string;
  cliente: string;
  moneda: string;
  monto_moneda: string;
  tasa_aplicada: string;
  monto_usd: string;
  canal: string;
  referencia: string | null;
  motivo: string | null;
  anula_pago_id: number | null;
};

const EXPORTACIONES = [
  ["ventas", "Ventas", "Todas las ventas y lo que falta cobrar"],
  ["pagos", "Pagos", "Todos los pagos de tus clientes"],
  ["productos", "Productos", "Inventario y precios"],
  ["clientes", "Clientes", "Tus clientes y sus datos"],
  ["compras", "Compras", "Lo que compraste y lo que debes a proveedores"],
  ["gastos", "Gastos", "Lo que gastaste en el negocio"],
] as const;

/**
 * Descargar reportes y ver los últimos pagos.
 *
 * Los archivos se abren en Excel. Los pagos traen su recibo en PDF, y se pueden anular
 * con la misma regla que en Por cobrar: un pago ya anulado no ofrece anularse otra vez,
 * y por qué se anula se pregunta sin respuesta marcada.
 */
export default function Reportes() {
  const qc = useQueryClient();
  const pagos = useQuery({ queryKey: ["pagos", "historial"], queryFn: () => api.get<Pago[]>("/pagos", { limite: 100 }), staleTime: 30_000 });
  const [anulando, setAnulando] = useState<number | null>(null);
  const [motivo, setMotivo] = useState("");
  const [porque, setPorque] = useState<"error" | "devolucion" | "">("");
  const revertir = useMutation({
    mutationFn: ({ id }: { id: number }) =>
      api.post(`/pagos/${id}/reversar`, { motivo: motivo.trim(), en_fecha_original: porque === "error" }),
    onSuccess: () => {
      for (const clave of ["pagos", "cobranza", "dashboard", "finanzas", "caja", "clientes"]) qc.invalidateQueries({ queryKey: [clave] });
    },
  });

  async function descargar(ruta: string) {
    try {
      const archivo = await api.descargar(ruta);
      const url = URL.createObjectURL(archivo.blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = archivo.nombre;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast.error(e instanceof FalloApi ? e.mensaje : "No pudimos descargarlo");
    }
  }

  async function anular(id: number) {
    try {
      await revertir.mutateAsync({ id });
      toast.success("Pago anulado", { description: "La deuda de esa compra vuelve a como estaba." });
      setAnulando(null);
      setMotivo("");
      setPorque("");
    } catch (e) {
      const fallo = e instanceof FalloApi ? e : null;
      toast.error(fallo?.mensaje ?? "No pudimos anular el pago", { description: fallo?.sugerencia, duration: 12_000 });
    }
  }

  const lista = pagos.data ?? [];
  const anulados = new Set(lista.filter((p) => p.tipo === "reverso").map((p) => p.anula_pago_id));

  return (
    <>
      <Titulo detalle="Los archivos se abren en Excel. Cada pago tiene su recibo para enviarle al cliente.">
        Descargar reportes
      </Titulo>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {EXPORTACIONES.map(([clave, titulo, texto]) => (
          <button
            key={clave}
            type="button"
            onClick={() => descargar(`/reportes/exportar/${clave}`)}
            className="flex min-h-16 items-center gap-3 rounded-2xl border border-borde bg-superficie p-4 text-left shadow-[0_12px_34px_-30px_rgba(45,52,58,0.5)] hover:border-marca"
          >
            <span className="grid size-11 place-items-center rounded-xl bg-marca-suave text-marca"><FileText className="size-5" /></span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{titulo}</span>
              <span className="block text-sm text-texto-suave">{texto}</span>
            </span>
            <Download className="size-5 text-marca" aria-label={`Descargar ${titulo}`} />
          </button>
        ))}
      </div>

      <h2 className="marca-titulo mb-3 mt-8 text-2xl">Últimos pagos</h2>
      {pagos.isError ? (
        <ErrorCarga que="los pagos" onReintentar={() => pagos.refetch()} />
      ) : pagos.isLoading ? (
        <Cargando que="Cargando pagos" />
      ) : !lista.length ? (
        <Vacio titulo="Todavía no hay pagos" />
      ) : (
        <Tarjeta className="divide-y divide-borde p-0">
          {lista.map((p) => {
            const esAnulacion = p.tipo === "reverso";
            const anulado = anulados.has(p.id);
            return (
              <div key={p.id} className={esAnulacion ? "bg-critico-suave/30 p-4" : "p-4"}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium">{p.cliente}</p>
                    <p className="text-sm text-texto-suave">
                      {fecha(p.fecha)} · {etiquetaCanal(p.canal)}
                      {p.referencia && ` · ref. ${p.referencia}`}
                    </p>
                    {esAnulacion && p.motivo && <p className="text-sm text-texto-suave">Anulado: {p.motivo}</p>}
                  </div>
                  <div className="text-right">
                    <Dinero valor={p.monto_usd} className="font-semibold" />
                    <div className="mt-1">
                      {esAnulacion ? (
                        <Insignia tono="critico">anulación</Insignia>
                      ) : anulado ? (
                        <Insignia tono="neutro">pago anulado</Insignia>
                      ) : null}
                    </div>
                  </div>
                </div>
                {!esAnulacion && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Boton variante="secundario" onClick={() => descargar(`/reportes/recibos/${p.id}.pdf`)}>
                      <FileDown className="size-4" />
                      Recibo
                    </Boton>
                    {!anulado && anulando !== p.id && (
                      <Boton variante="fantasma" className="text-texto-suave" onClick={() => { setAnulando(p.id); setMotivo(""); setPorque(""); }}>
                        Anular este pago de {usd(p.monto_usd)}
                      </Boton>
                    )}
                  </div>
                )}
                {anulando === p.id && (
                  <div className="mt-3 space-y-2 rounded-xl border border-critico/30 bg-critico-suave p-3 text-sm text-critico">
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
                      <Boton variante="peligro" disabled={!porque || motivo.trim().length < 5 || revertir.isPending} onClick={() => anular(p.id)}>
                        Sí, anular el pago
                      </Boton>
                      <Boton variante="secundario" onClick={() => setAnulando(null)}>No, dejarlo</Boton>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </Tarjeta>
      )}
    </>
  );
}
