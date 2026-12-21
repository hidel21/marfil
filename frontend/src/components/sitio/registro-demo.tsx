"use client";

/**
 * El registro que abre la demo. Lo que se deja acá llega a «Interesados» (solo lo ve la
 * administración). Una vez registrado, el navegador guarda una ficha y las próximas
 * visitas entran directo.
 */

import clsx from "clsx";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, Loader2, Lock, X } from "lucide-react";
import { api, FalloApi } from "@/lib/api";
import { useSesion } from "@/hooks/sesion";
import type { RegistroDemo } from "@/lib/tipos";
import { CORREO } from "@/components/pie-contacto";

/** Por si la API tarda: las mismas listas que valida el servidor. */
const TIPOS_RESPALDO = [
  "Bodega o abasto",
  "Tienda de ropa o calzado",
  "Ferretería",
  "Farmacia o perfumería",
  "Repuestos o autopartes",
  "Tecnología o celulares",
  "Distribuidora o mayorista",
  "Emprendimiento por redes",
  "Otro",
];
const PAISES_RESPALDO = ["Venezuela", "Chile", "Perú", "Colombia", "Argentina", "Otro"];
const PREFIJOS: Record<string, string> = {
  Venezuela: "+58 ",
  Chile: "+56 ",
  Perú: "+51 ",
  Colombia: "+57 ",
  Argentina: "+54 ",
};

/** De dónde llegó: `?utm_source=` o `?ref=` del enlace, o el sitio que lo trajo. */
function origenVisita(): string {
  const params = new URLSearchParams(window.location.search);
  const marcado = params.get("utm_source") ?? params.get("ref");
  if (marcado) return marcado.slice(0, 100);
  try {
    const referido = document.referrer ? new URL(document.referrer).hostname : "";
    return referido && referido !== window.location.hostname ? referido : "directo";
  } catch {
    return "directo";
  }
}

const VACIO: RegistroDemo = {
  nombre: "",
  correo: "",
  whatsapp: "",
  negocio: "",
  tipo_negocio: "",
  pais: "",
  acepta_contacto: false,
  sitio_web: "",
};

const claseCampo =
  "min-h-12 w-full rounded-xl border border-[#dfe1e8] bg-white px-3.5 py-2.5 text-base text-[#16171d] outline-none transition " +
  "placeholder:text-[#9a9db0] focus:border-[#5b4fcf] focus:ring-3 focus:ring-[#5b4fcf]/15";

function Campo({ etiqueta, error, children }: { etiqueta: string; error?: string; children: ReactNode }) {
  return (
    <label className="block text-left">
      <span className="mb-1 block text-sm font-medium text-[#16171d]">{etiqueta}</span>
      {children}
      {error && <span className="mt-1 block text-xs text-[#c4314b]">{error}</span>}
    </label>
  );
}

export function FormularioRegistro({ ir, autoFoco = true }: { ir: string; autoFoco?: boolean }) {
  const { entrarDemo } = useSesion();
  const router = useRouter();
  const [datos, setDatos] = useState<RegistroDemo>(VACIO);
  const [listas, setListas] = useState({ tipos: TIPOS_RESPALDO, paises: PAISES_RESPALDO });
  const [enviando, setEnviando] = useState(false);
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const primero = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (autoFoco) primero.current?.focus();
    api.publico
      .get<{ tipos_negocio?: string[]; paises?: string[] }>("/auth/demo")
      .then((r) => {
        if (r.tipos_negocio?.length && r.paises?.length) setListas({ tipos: r.tipos_negocio, paises: r.paises });
      })
      .catch(() => {
        /* Se queda con las listas de respaldo. */
      });
  }, [autoFoco]);

  function poner<K extends keyof RegistroDemo>(campo: K, valor: RegistroDemo[K]) {
    setDatos((d) => {
      const nuevo = { ...d, [campo]: valor };
      // Al elegir el país, el WhatsApp arranca con su código si todavía está vacío.
      if (campo === "pais" && (!d.whatsapp.trim() || Object.values(PREFIJOS).includes(d.whatsapp))) {
        nuevo.whatsapp = PREFIJOS[valor as string] ?? "";
      }
      return nuevo;
    });
    setErrores((e) => ({ ...e, [campo]: "" }));
  }

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setEnviando(true);
    setGeneral(null);
    setErrores({});
    try {
      await entrarDemo({ ...datos, origen: origenVisita() });
      router.push(ir);
    } catch (err) {
      const fallo = err instanceof FalloApi ? err : null;
      if (fallo?.campo) setErrores({ [fallo.campo]: fallo.mensaje });
      else
        setGeneral(
          fallo?.estado === 404
            ? "La demo no está disponible en este momento. Escríbenos y te la mostramos."
            : (fallo?.mensaje ?? "No pudimos abrir la demo. Prueba otra vez en unos segundos."),
        );
      setEnviando(false);
    }
  }

  return (
    <form onSubmit={enviar} className="space-y-3.5" noValidate>
      <div className="grid gap-3.5 sm:grid-cols-2">
        <Campo etiqueta="Tu nombre" error={errores.nombre}>
          <input ref={primero} className={claseCampo} value={datos.nombre} onChange={(e) => poner("nombre", e.target.value)} autoComplete="name" required maxLength={120} />
        </Campo>
        <Campo etiqueta="Correo" error={errores.correo}>
          <input className={claseCampo} type="email" value={datos.correo} onChange={(e) => poner("correo", e.target.value)} autoComplete="email" required maxLength={200} />
        </Campo>
        <Campo etiqueta="Nombre de tu negocio" error={errores.negocio}>
          <input className={claseCampo} value={datos.negocio} onChange={(e) => poner("negocio", e.target.value)} autoComplete="organization" required maxLength={120} />
        </Campo>
        <Campo etiqueta="Tipo de negocio" error={errores.tipo_negocio}>
          <select className={claseCampo} value={datos.tipo_negocio} onChange={(e) => poner("tipo_negocio", e.target.value)} required>
            <option value="" disabled>Elige uno</option>
            {listas.tipos.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </Campo>
        <Campo etiqueta="País" error={errores.pais}>
          <select className={claseCampo} value={datos.pais} onChange={(e) => poner("pais", e.target.value)} required>
            <option value="" disabled>Elige uno</option>
            {listas.paises.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </Campo>
        <Campo etiqueta="WhatsApp" error={errores.whatsapp}>
          <input className={claseCampo} type="tel" inputMode="tel" placeholder="+58 414 1234567" value={datos.whatsapp} onChange={(e) => poner("whatsapp", e.target.value)} autoComplete="tel" required maxLength={25} />
        </Campo>
      </div>

      {/* Trampa para bots: fuera de la vista y del teclado. */}
      <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label>
          Sitio web
          <input tabIndex={-1} autoComplete="off" value={datos.sitio_web} onChange={(e) => setDatos((d) => ({ ...d, sitio_web: e.target.value }))} />
        </label>
      </div>

      <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-[#f4f4f8] p-3 text-left text-sm text-[#3a3d4d]">
        <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-[#5b4fcf]" checked={datos.acepta_contacto} onChange={(e) => poner("acepta_contacto", e.target.checked)} />
        <span>
          Acepto que Hideldev me contacte por WhatsApp o correo para hablar de Cuadra. Mis datos no se comparten con nadie más.
          {errores.acepta_contacto && <span className="mt-1 block text-xs text-[#c4314b]">{errores.acepta_contacto}</span>}
        </span>
      </label>

      {general && (
        <p role="alert" className="rounded-xl bg-[#fdecef] p-3 text-left text-sm text-[#c4314b]">
          {general}
        </p>
      )}

      <button type="submit" disabled={enviando} className="sitio-boton-brillo group inline-flex w-full items-center justify-center gap-2 rounded-2xl px-6 py-3.5 text-base font-semibold text-white disabled:opacity-70">
        {enviando ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
        {enviando ? "Abriendo la demo…" : "Entrar a la demo"}
        {!enviando && <ArrowRight className="size-4 transition group-hover:translate-x-0.5" aria-hidden />}
      </button>
      <p className="flex items-start justify-center gap-1.5 text-center text-xs text-[#6b6e80]">
        <Lock className="mt-0.5 size-3 shrink-0" aria-hidden />
        <span>
          Para que borremos tus datos, escríbenos a {CORREO}.
        </span>
      </p>
    </form>
  );
}

/**
 * El formulario como ventana encima del sitio.
 *
 * Va en un portal al `<body>`: la cabecera fija usa `backdrop-filter` al hacer scroll,
 * y un `position: fixed` dentro de ella queda atrapado en sus 80 px de alto (la
 * ventana no se veía al abrirla desde «Probar la demo» de arriba). Lo mismo pasaría
 * dentro de cualquier sección con `transform`.
 */
export function DialogoRegistro({ ir, onCerrar }: { ir: string; onCerrar: () => void }) {
  useEffect(() => {
    const alPulsar = (e: KeyboardEvent) => e.key === "Escape" && onCerrar();
    document.addEventListener("keydown", alPulsar);
    const desborde = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", alPulsar);
      document.body.style.overflow = desborde;
    };
  }, [onCerrar]);

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-end justify-center bg-[#0f1015]/70 backdrop-blur-sm sm:items-center sm:p-6" onClick={onCerrar}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="titulo-registro-demo"
        className={clsx("sitio relative max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-white p-6 shadow-2xl sm:rounded-3xl sm:p-8")}
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" onClick={onCerrar} aria-label="Cerrar" className="absolute right-4 top-4 grid size-10 place-items-center rounded-full text-[#6b6e80] hover:bg-[#f4f4f8]">
          <X className="size-5" aria-hidden />
        </button>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#5b4fcf]">Demo gratis</p>
        <h2 id="titulo-registro-demo" className="mt-1 pr-10 text-2xl font-bold tracking-tight text-[#16171d]">
          Cuéntanos de tu negocio y entra
        </h2>
        <p className="mb-5 mt-1 text-sm text-[#6b6e80]">Toma 20 segundos. Después entras directo, sin claves.</p>
        <FormularioRegistro ir={ir} />
      </div>
    </div>,
    document.body,
  );
}
