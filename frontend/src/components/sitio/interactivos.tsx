"use client";

/**
 * Las piezas del sitio que necesitan el navegador: entrar a la demo, aparecer al hacer
 * scroll, el explorador de funciones y el aviso de que esta instalación no es la demo.
 */

import clsx from "clsx";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight, Loader2, Menu, X } from "lucide-react";
import { api, FalloApi } from "@/lib/api";
import { CLAVE_FICHA_DEMO, useSesion } from "@/hooks/sesion";
import { DialogoRegistro } from "@/components/sitio/registro-demo";
import { Marca } from "@/components/marca";

/** Las rutas a las que «Ver en la demo» puede llevar. Nada que venga de afuera. */
export const RUTAS_DEMO = [
  "/dashboard",
  "/inventario/escanear",
  "/inventario/etiquetas",
  "/ventas/nueva",
  "/cobranza",
  "/caja",
  "/productos",
  "/compras",
  "/finanzas",
  "/reportes",
] as const;
export type RutaDemo = (typeof RUTAS_DEMO)[number];

export function rutaDemoSegura(valor: string | null): RutaDemo {
  return (RUTAS_DEMO as readonly string[]).includes(valor ?? "") ? (valor as RutaDemo) : "/dashboard";
}

const CLAVE_SITIO = "cuadra.sitio";

/**
 * Entra a la demo y lleva a la pantalla pedida. Si este navegador ya se registró, entra
 * con su ficha; si no (o la ficha ya no sirve), pide el registro.
 */
export function useEntrarDemo() {
  const { entrarDemo } = useSesion();
  const router = useRouter();
  const [entrando, setEntrando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pedirRegistro, setPedirRegistro] = useState(false);

  async function entrar(ir: RutaDemo = "/dashboard") {
    setError(null);
    let ficha: string | null = null;
    try {
      ficha = localStorage.getItem(CLAVE_FICHA_DEMO);
    } catch {
      /* Sin almacenamiento: se pide el registro. */
    }
    if (!ficha) {
      setPedirRegistro(true);
      return;
    }
    setEntrando(true);
    try {
      await entrarDemo({ ficha });
      router.push(ir);
    } catch (e) {
      setEntrando(false);
      if (e instanceof FalloApi && e.estado === 409) {
        try {
          localStorage.removeItem(CLAVE_FICHA_DEMO);
        } catch {
          /* nada que borrar */
        }
        setPedirRegistro(true);
        return;
      }
      setError(
        e instanceof FalloApi && e.estado === 404
          ? "La demo no está disponible en este momento. Escríbenos y te la mostramos."
          : "No pudimos abrir la demo. Prueba otra vez en unos segundos.",
      );
    }
  }
  return { entrar, entrando, error, pedirRegistro, cerrarRegistro: () => setPedirRegistro(false) };
}

export function BotonDemo({
  ir = "/dashboard",
  children,
  variante = "brillo",
  className,
}: {
  ir?: RutaDemo;
  children: ReactNode;
  variante?: "brillo" | "claro" | "contorno" | "enlace";
  className?: string;
}) {
  const { entrar, entrando, error, pedirRegistro, cerrarRegistro } = useEntrarDemo();
  const estilos = {
    brillo: "sitio-boton-brillo rounded-2xl px-6 py-3.5 text-base font-semibold text-white",
    claro: "rounded-2xl bg-white px-6 py-3.5 text-base font-semibold text-[#16171d] shadow-lg hover:bg-white/90",
    contorno: "rounded-xl border border-borde bg-white px-4 py-2.5 text-sm font-semibold text-texto hover:border-marca hover:text-marca",
    enlace: "text-sm font-semibold text-marca hover:underline",
  }[variante];
  return (
    <span className="inline-flex flex-col items-start gap-2">
      <button
        type="button"
        onClick={() => entrar(ir)}
        disabled={entrando}
        className={clsx("group inline-flex items-center justify-center gap-2 transition disabled:opacity-70", estilos, className)}
      >
        {entrando ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
        {entrando ? "Abriendo la demo…" : children}
        {!entrando && <ArrowRight className="size-4 transition group-hover:translate-x-0.5" aria-hidden />}
      </button>
      {error && (
        <span role="alert" className="max-w-xs text-sm text-critico">
          {error}
        </span>
      )}
      {pedirRegistro && <DialogoRegistro ir={ir} onCerrar={cerrarRegistro} />}
    </span>
  );
}

/**
 * En la instalación de un negocio real, «/» no es el sitio comercial sino la puerta al
 * sistema: si la API dice que esto no es una demo, se va directo al panel. La respuesta
 * se recuerda para que la próxima visita no muestre el sitio ni un instante.
 */
export function ComprobarSitio() {
  const router = useRouter();
  useLayoutEffect(() => {
    if (localStorage.getItem(CLAVE_SITIO) === "sistema") router.replace("/dashboard");
  }, [router]);
  useEffect(() => {
    let vivo = true;
    api.publico
      .get<{ disponible: boolean }>("/auth/demo")
      .then((r) => {
        if (!vivo) return;
        localStorage.setItem(CLAVE_SITIO, r.disponible ? "sitio" : "sistema");
        if (!r.disponible) router.replace("/dashboard");
      })
      .catch(() => {
        /* Sin respuesta (API dormida o sin red): se queda el sitio, que es inofensivo. */
      });
    return () => {
      vivo = false;
    };
  }, [router]);
  return null;
}

/** Aparece al entrar en pantalla, una sola vez. */
export function Revelar({
  children,
  className,
  retraso = 0,
  como: Etiqueta = "div",
}: {
  children: ReactNode;
  className?: string;
  retraso?: number;
  como?: "div" | "li" | "section" | "article";
}) {
  const ref = useRef<HTMLElement | null>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const nodo = ref.current;
    if (!nodo) return;
    const observador = new IntersectionObserver(
      ([entrada]) => {
        if (entrada?.isIntersecting) {
          setVisible(true);
          observador.disconnect();
        }
      },
      { threshold: 0.15, rootMargin: "0px 0px -40px 0px" },
    );
    observador.observe(nodo);
    return () => observador.disconnect();
  }, []);
  return (
    <Etiqueta
      ref={ref as never}
      className={clsx("sitio-revelar", visible && "sitio-visible", className)}
      style={{ transitionDelay: `${retraso}ms` }}
    >
      {children}
    </Etiqueta>
  );
}

const ENLACES = [
  { href: "#funciones", texto: "Funciones" },
  { href: "#como-funciona", texto: "Cómo funciona" },
  { href: "#para-quien", texto: "Para quién" },
  { href: "#preguntas", texto: "Preguntas" },
  { href: "#contacto", texto: "Contacto" },
];

export function NavegacionSitio() {
  const [abierto, setAbierto] = useState(false);
  const [conFondo, setConFondo] = useState(false);
  useEffect(() => {
    const alMover = () => setConFondo(window.scrollY > 24);
    alMover();
    window.addEventListener("scroll", alMover, { passive: true });
    return () => window.removeEventListener("scroll", alMover);
  }, []);
  return (
    <header
      className={clsx(
        "fixed inset-x-0 top-0 z-50 transition-all duration-300",
        conFondo || abierto ? "border-b border-white/10 bg-[#0f1015]/85 backdrop-blur-xl" : "bg-transparent",
      )}
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:h-20">
        <Link href="/" aria-label="Cuadra, inicio">
          <Marca fondo="oscuro" tamano="sm" />
        </Link>
        <nav className="hidden items-center gap-8 lg:flex" aria-label="Secciones">
          {ENLACES.map((e) => (
            <a key={e.href} href={e.href} className="text-sm font-medium text-white/70 transition hover:text-white">
              {e.texto}
            </a>
          ))}
        </nav>
        <div className="hidden items-center gap-3 lg:flex">
          <Link href="/login" className="rounded-xl px-4 py-2 text-sm font-semibold text-white/80 hover:text-white">
            Entrar
          </Link>
          <BotonDemo className="!rounded-xl !px-4 !py-2 !text-sm">Probar la demo</BotonDemo>
        </div>
        <button
          type="button"
          onClick={() => setAbierto((v) => !v)}
          className="grid size-11 place-items-center rounded-xl border border-white/15 text-white lg:hidden"
          aria-label={abierto ? "Cerrar menú" : "Abrir menú"}
          aria-expanded={abierto}
        >
          {abierto ? <X className="size-5" /> : <Menu className="size-5" />}
        </button>
      </div>
      {abierto && (
        <div className="border-t border-white/10 px-4 pb-6 pt-2 lg:hidden">
          <nav className="flex flex-col" aria-label="Secciones">
            {ENLACES.map((e) => (
              <a
                key={e.href}
                href={e.href}
                onClick={() => setAbierto(false)}
                className="rounded-xl px-3 py-3 text-base font-medium text-white/80 hover:bg-white/5"
              >
                {e.texto}
              </a>
            ))}
          </nav>
          <div className="mt-4 flex flex-col gap-3">
            <BotonDemo className="w-full">Probar la demo gratis</BotonDemo>
            <Link href="/login" className="rounded-2xl border border-white/15 px-6 py-3 text-center font-semibold text-white">
              Ya tengo cuenta
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}

export type Funcion = {
  id: string;
  etiqueta: string;
  icono: ReactNode;
  titulo: string;
  texto: string;
  puntos: string[];
  ir: RutaDemo;
  maqueta: ReactNode;
};

const DURACION_MS = 7000;

/**
 * Las funciones, una por pestaña. Avanza sola cada 7 s mientras está en pantalla, y se
 * detiene para siempre en cuanto la persona elige una: si eligió, quiere leerla.
 */
export function ExploradorFunciones({ funciones }: { funciones: Funcion[] }) {
  const [activa, setActiva] = useState(0);
  const [automatico, setAutomatico] = useState(true);
  const [enPantalla, setEnPantalla] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const nodo = ref.current;
    if (!nodo) return;
    const obs = new IntersectionObserver(([e]) => setEnPantalla(Boolean(e?.isIntersecting)), { threshold: 0.3 });
    obs.observe(nodo);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    if (!automatico || !enPantalla) return;
    const t = window.setTimeout(() => setActiva((i) => (i + 1) % funciones.length), DURACION_MS);
    return () => window.clearTimeout(t);
  }, [activa, automatico, enPantalla, funciones.length]);

  const f = funciones[activa] ?? funciones[0];
  if (!f) return null;
  return (
    <div ref={ref} className="grid gap-8 lg:grid-cols-[18rem_minmax(0,1fr)] lg:gap-12">
      <div role="tablist" aria-label="Funciones de Cuadra" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-2 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0">
        {funciones.map((x, i) => (
          <button
            key={x.id}
            role="tab"
            id={`pestana-${x.id}`}
            aria-selected={i === activa}
            aria-controls={`panel-${x.id}`}
            onClick={() => {
              setActiva(i);
              setAutomatico(false);
            }}
            className={clsx(
              "relative flex shrink-0 items-center gap-3 overflow-hidden rounded-2xl border px-4 py-3 text-left text-sm font-semibold transition",
              i === activa
                ? "border-marca/30 bg-white text-texto shadow-[0_10px_30px_-12px_rgb(91_75_183/0.35)]"
                : "border-transparent text-texto-suave hover:bg-white/70 hover:text-texto",
            )}
          >
            <span
              className={clsx(
                "grid size-9 shrink-0 place-items-center rounded-xl transition [&>svg]:size-[1.1rem]",
                i === activa ? "bg-marca text-white" : "bg-marca-suave text-marca",
              )}
            >
              {x.icono}
            </span>
            <span className="whitespace-nowrap">{x.etiqueta}</span>
            {i === activa && automatico && enPantalla && (
              <span
                key={`p-${activa}`}
                className="sitio-progreso absolute inset-x-0 bottom-0 h-0.5 bg-gradient-to-r from-[#8b5cf6] to-[#2dd4bf]"
                style={{ animationDuration: `${DURACION_MS}ms` }}
              />
            )}
          </button>
        ))}
      </div>

      <div
        key={f.id}
        role="tabpanel"
        id={`panel-${f.id}`}
        aria-labelledby={`pestana-${f.id}`}
        className="sitio-aparecer grid items-center gap-8 rounded-[2rem] border border-borde bg-white p-5 shadow-[0_30px_80px_-40px_rgb(22_23_29/0.35)] sm:p-8 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]"
      >
        <div>
          <h3 className="marca-titulo text-2xl text-texto sm:text-3xl">{f.titulo}</h3>
          <p className="mt-3 text-base leading-relaxed text-texto-suave">{f.texto}</p>
          <ul className="mt-5 space-y-2.5">
            {f.puntos.map((p, i) => (
              <li key={p} className="sitio-aparecer flex gap-3 text-sm text-texto" style={{ animationDelay: `${150 + i * 90}ms` }}>
                <span className="mt-1.5 size-2 shrink-0 rounded-full bg-gradient-to-br from-[#8b5cf6] to-[#2dd4bf]" />
                {p}
              </li>
            ))}
          </ul>
          <div className="mt-7">
            <BotonDemo ir={f.ir} variante="contorno">
              Verlo en la demo
            </BotonDemo>
          </div>
        </div>
        <div className="min-w-0">{f.maqueta}</div>
      </div>
    </div>
  );
}
