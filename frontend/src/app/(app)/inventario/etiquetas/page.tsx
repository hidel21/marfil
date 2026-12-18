"use client";

import clsx from "clsx";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Printer, QrCode, ScanLine, Search } from "lucide-react";
import { CodigoVisual } from "@/components/codigo-visual";
import { Dinero } from "@/components/dinero";
import { Boton, Cargando, ErrorCarga, Input, Tarjeta, Titulo, Vacio } from "@/components/ui";
import { useAsociarCodigo, useEtiquetas, type Etiqueta } from "@/hooks/inventario";
import { useSesion } from "@/hooks/sesion";
import { FalloApi } from "@/lib/api";
import { contar } from "@/lib/formato";

/**
 * Etiquetas: los códigos de los productos, listos para imprimir y pegar.
 *
 * Sirve para dos cosas. En el negocio, para etiquetar lo que llega sin código de
 * fábrica: se le asigna un QR interno (`HS-000123`) y se imprime. En una demostración,
 * como hoja de prueba: se abre en otra pantalla (o se imprime) y se escanea con el
 * teléfono para ver el sistema funcionando sin tener productos a mano.
 */

const TAMANOS = {
  grande: "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3",
  chica: "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4",
} as const;

function codigoInterno(productoId: number) {
  return `HS-${String(productoId).padStart(6, "0")}`;
}

export default function PaginaEtiquetas() {
  const { yo } = useSesion();
  const esAdmin = yo?.rol === "admin";
  const [q, setQ] = useState("");
  const [soloConCodigo, setSoloConCodigo] = useState(false);
  const [conPrecio, setConPrecio] = useState(true);
  const [tamano, setTamano] = useState<keyof typeof TAMANOS>("grande");
  const etiquetas = useEtiquetas(q, soloConCodigo);
  const asociar = useAsociarCodigo();
  const [asignando, setAsignando] = useState(false);

  const filas = etiquetas.data ?? [];
  const sinCodigo = filas.filter((f) => !f.codigo);

  const asignarInternos = async (productos: Etiqueta[]) => {
    setAsignando(true);
    let ok = 0;
    try {
      for (const p of productos) {
        try {
          await asociar.mutateAsync({ producto_id: p.producto_id, codigo: codigoInterno(p.producto_id), simbologia: "qr_code" });
          ok += 1;
        } catch (e) {
          toast.error(`${p.nombre}: ${e instanceof FalloApi ? e.mensaje : "no se pudo asignar"}`);
        }
      }
      if (ok) toast.success(`${contar(ok, "código interno asignado", "códigos internos asignados")}.`);
    } finally {
      setAsignando(false);
    }
  };

  return (
    <>
      <div className="no-imprimir">
        <Titulo
          detalle="Imprime los códigos de tus productos para pegarlos, o úsalos como hoja de prueba del escáner."
          accion={
            <div className="flex flex-wrap gap-2">
              <Link href="/inventario/escanear" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-borde bg-superficie px-4 text-sm font-semibold hover:bg-marca-suave">
                <ArrowLeft className="size-4" />
                Volver a escanear
              </Link>
              <Boton onClick={() => window.print()} disabled={!filas.length}>
                <Printer className="size-4" />
                Imprimir
              </Boton>
            </div>
          }
        >
          Etiquetas
        </Titulo>

        <Tarjeta className="mb-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <label className="relative block flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-texto-suave" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filtrar por nombre" className="pl-10" aria-label="Filtrar productos" />
            </label>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
              <label className="flex min-h-11 items-center gap-2">
                <input type="checkbox" className="size-4" checked={soloConCodigo} onChange={(e) => setSoloConCodigo(e.target.checked)} />
                Solo con código
              </label>
              <label className="flex min-h-11 items-center gap-2">
                <input type="checkbox" className="size-4" checked={conPrecio} onChange={(e) => setConPrecio(e.target.checked)} />
                Mostrar precio
              </label>
              <div className="flex rounded-xl bg-fondo p-1">
                {(["grande", "chica"] as const).map((t) => (
                  <button
                    key={t}
                    onClick={() => setTamano(t)}
                    className={clsx("min-h-9 rounded-lg px-3 text-sm font-medium", tamano === t ? "bg-superficie text-marca shadow-sm" : "text-texto-suave")}
                  >
                    {t === "grande" ? "Grandes" : "Chicas"}
                  </button>
                ))}
              </div>
            </div>
          </div>
          {esAdmin && sinCodigo.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-marca-suave px-3 py-2.5 text-sm">
              <span>
                <strong>{contar(sinCodigo.length, "producto")}</strong> sin código. Asígnales un QR interno para poder escanearlos.
              </span>
              <Boton variante="secundario" onClick={() => void asignarInternos(sinCodigo)} disabled={asignando}>
                <QrCode className="size-4" />
                {asignando ? "Asignando…" : "Asignar QR a todos"}
              </Boton>
            </div>
          )}
          <p className="mt-3 flex items-center gap-2 text-xs text-texto-suave">
            <ScanLine className="size-4 shrink-0 text-marca" />
            ¿Probando el sistema? Abre esta página en la computadora y escanea los códigos con el teléfono desde «Escanear».
          </p>
        </Tarjeta>
      </div>

      {etiquetas.isError ? (
        <ErrorCarga que="las etiquetas" onReintentar={() => etiquetas.refetch()} />
      ) : etiquetas.isLoading ? (
        <Cargando que="Preparando etiquetas" />
      ) : filas.length === 0 ? (
        <Vacio titulo="No hay productos para etiquetar" detalle="Prueba con otro filtro o crea productos desde «Escanear»." />
      ) : (
        <div className={clsx("hoja-etiquetas grid gap-3", TAMANOS[tamano])}>
          {filas.map((p) => (
            <div key={p.producto_id} className="etiqueta flex flex-col rounded-xl border border-borde bg-white p-3 text-center shadow-sm">
              <p className="line-clamp-2 min-h-10 text-sm font-semibold leading-tight">{p.nombre}</p>
              {conPrecio && p.precio_divisa_usd && (
                <p className="mb-1 text-lg font-bold">
                  <Dinero valor={p.precio_divisa_usd} />
                </p>
              )}
              <div className="mt-auto flex min-h-28 items-center justify-center">
                {p.codigo ? (
                  <CodigoVisual valor={p.codigo} simbologia={p.simbologia} className="w-full" />
                ) : esAdmin ? (
                  <button
                    onClick={() => void asignarInternos([p])}
                    disabled={asignando}
                    className="no-imprimir inline-flex items-center gap-1.5 rounded-lg border border-dashed border-marca/50 px-3 py-2 text-xs font-medium text-marca hover:bg-marca-suave"
                  >
                    <QrCode className="size-4" />
                    Asignar QR interno
                  </button>
                ) : (
                  <span className="text-xs text-texto-suave">Sin código</span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
