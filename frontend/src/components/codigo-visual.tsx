"use client";

import clsx from "clsx";
import { useQuery } from "@tanstack/react-query";

/**
 * Dibuja un código de barras o un QR para imprimir.
 *
 * Usa el generador de ZXing en WebAssembly (`zxing_writer.wasm`, servido por la app
 * desde `/zxing/`) y se carga recién al abrir las etiquetas. El SVG se muestra como
 * imagen (`<img src="data:...">`) y no se inserta en la página: así nada de lo que
 * venga dentro del dato puede ejecutarse.
 */

type Formato = "EAN13" | "EAN8" | "UPCA" | "UPCE" | "Code128" | "QRCode";

let modulo: Promise<typeof import("zxing-wasm/writer")> | null = null;

function cargar() {
  modulo ??= import("zxing-wasm/writer")
    .then((m) => {
      m.prepareZXingModule({
        overrides: {
          locateFile: (ruta: string, prefijo: string) => (ruta.endsWith(".wasm") ? `/zxing/${ruta}` : prefijo + ruta),
        },
      });
      return m;
    })
    .catch((e) => {
      modulo = null;
      throw e;
    });
  return modulo;
}

/** Módulo 10 de GS1, el mismo que `app/services/codigos.py`. */
export function digitoControlValido(digitos: string): boolean {
  if (!/^\d{2,}$/.test(digitos)) return false;
  const cuerpo = digitos.slice(0, -1);
  let suma = 0;
  for (let i = 0; i < cuerpo.length; i++) {
    suma += Number(cuerpo[cuerpo.length - 1 - i]) * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (suma % 10)) % 10 === Number(digitos.at(-1));
}

/**
 * EAN/UPC solo si el dígito de control es válido: con uno inválido el generador se
 * niega (y una lectora tampoco lo aceptaría). Lo demás corto y sin espacios va en
 * Code 128, que cualquier lectora USB lee; el resto (URL, texto largo), en QR.
 */
export function formatoPara(valor: string, simbologia?: string | null): Formato {
  const s = (simbologia ?? "").toLowerCase();
  if (s === "qr_code") return "QRCode";
  // Un UPC-E se reimprime como UPC-E: en Code 128 su lectura ya no sería el mismo
  // código canónico (el servidor guarda su expansión a UPC-A).
  if (s === "upc_e" && /^[01]\d{7}$/.test(valor)) return "UPCE";
  if (digitoControlValido(valor)) {
    if (valor.length === 13) return "EAN13";
    if (valor.length === 8 && s !== "upc_e") return "EAN8";
    if (valor.length === 12) return "UPCA";
  }
  if (/^[\x21-\x7e]{1,24}$/.test(valor)) return "Code128";
  return "QRCode";
}

export function CodigoVisual({
  valor,
  simbologia,
  className,
}: {
  valor: string;
  simbologia?: string | null;
  className?: string;
}) {
  const formato = formatoPara(valor, simbologia);
  const svg = useQuery({
    queryKey: ["codigo-visual", formato, valor],
    queryFn: async () => {
      const { writeBarcode } = await cargar();
      const r = await writeBarcode(valor, { format: formato, addQuietZones: true });
      if (r.error || !r.svg) throw new Error(r.error || "sin imagen");
      return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(r.svg)}`;
    },
    staleTime: Infinity,
    gcTime: 10 * 60_000,
    retry: 1,
  });

  const esQr = formato === "QRCode";
  return (
    <div className={clsx("flex flex-col items-center", className)}>
      {svg.data ? (
        // eslint-disable-next-line @next/next/no-img-element -- SVG generado en el navegador
        <img
          src={svg.data}
          alt={`Código ${valor}`}
          className={clsx("block [image-rendering:pixelated]", esQr ? "size-24" : "h-16 w-full max-w-[13rem]")}
        />
      ) : (
        <div className={clsx("animate-pulse rounded bg-fondo", esQr ? "size-24" : "h-16 w-48")}>
          {svg.isError && <span className="sr-only">No se pudo dibujar el código</span>}
        </div>
      )}
      <span className="fuente-mono mt-1 break-all text-center text-[11px] tracking-wider">{valor}</span>
    </div>
  );
}
