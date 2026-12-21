"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Marca } from "@/components/marca";
import { rutaDemoSegura, useEntrarDemo, type RutaDemo } from "@/components/sitio/interactivos";
import { FormularioRegistro } from "@/components/sitio/registro-demo";

/**
 * Enlace directo a la demo (para la bio de Instagram o un mensaje). Quien ya se
 * registró en este navegador entra solo; los demás ven el registro acá mismo.
 * `/demo?ir=/inventario/escanear` abre esa pantalla (solo rutas de una lista fija), y
 * `?utm_source=instagram` queda como origen del interesado.
 */
export default function EntrarALaDemo() {
  const { entrar, error, pedirRegistro } = useEntrarDemo();
  const [ir, setIr] = useState<RutaDemo>("/dashboard");
  const iniciado = useRef(false);
  useEffect(() => {
    if (iniciado.current) return;
    iniciado.current = true;
    const destino = rutaDemoSegura(new URLSearchParams(window.location.search).get("ir"));
    setIr(destino);
    void entrar(destino);
  }, [entrar]);

  return (
    <main className="sitio sitio-oscuro grid min-h-dvh place-items-center bg-[#0f1015] p-4 text-center text-white sm:p-6">
      <div className="w-full max-w-xl">
        <Marca fondo="oscuro" tamano="md" />
        {pedirRegistro ? (
          <div className="mt-8 rounded-3xl bg-white p-6 text-[#16171d] shadow-2xl sm:p-8">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#5b4fcf]">Demo gratis</p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight">Cuéntanos de tu negocio y entra</h1>
            <p className="mb-5 mt-1 text-sm text-[#6b6e80]">Toma 20 segundos. Después entras directo, sin claves.</p>
            <FormularioRegistro ir={ir} />
          </div>
        ) : error ? (
          <>
            <p className="mt-8 text-white/80">{error}</p>
            <Link href="/" className="mt-6 inline-block rounded-2xl bg-white px-6 py-3 font-semibold text-[#16171d]">
              Volver al inicio
            </Link>
          </>
        ) : (
          <p className="mt-8 animate-pulse text-white/70">Abriendo la demo…</p>
        )}
      </div>
    </main>
  );
}
