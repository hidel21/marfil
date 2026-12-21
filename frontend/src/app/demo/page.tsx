"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { Marca } from "@/components/marca";
import { rutaDemoSegura, useEntrarDemo } from "@/components/sitio/interactivos";

/**
 * Enlace directo a la demo (para la bio de Instagram o un mensaje): entra solo.
 * `/demo?ir=/inventario/escanear` abre esa pantalla; solo rutas de una lista fija.
 */
export default function EntrarALaDemo() {
  const { entrar, error } = useEntrarDemo();
  const iniciado = useRef(false);
  useEffect(() => {
    if (iniciado.current) return;
    iniciado.current = true;
    void entrar(rutaDemoSegura(new URLSearchParams(window.location.search).get("ir")));
  }, [entrar]);

  return (
    <main className="grid min-h-dvh place-items-center bg-[#0f1015] p-6 text-center text-white">
      <div>
        <Marca fondo="oscuro" tamano="md" />
        {error ? (
          <>
            <p className="mt-8 max-w-sm text-white/80">{error}</p>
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
