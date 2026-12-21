"use client";

import clsx from "clsx";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import {
  AlertTriangle,
  BadgeDollarSign,
  BarChart3,
  Boxes,
  FileText,
  HandCoins,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  QrCode,
  ReceiptText,
  ScanLine,
  Settings,
  ShoppingCart,
  Sparkles,
  TrendingUp,
  UserRoundSearch,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useCalidad, useDatosPago, useVerificacion } from "@/hooks/datos";
import { api } from "@/lib/api";
import { useSesion } from "@/hooks/sesion";
import type { Rol } from "@/lib/tipos";
import { Marca } from "./marca";
import { PieContacto } from "./pie-contacto";
import { Insignia } from "./ui";

type Grupo = "Día a día" | "Negocio" | "Cómo va" | "Configuración";
type Entrada = {
  ruta: string;
  etiqueta: string;
  /** El nombre corto de la barra inferior del teléfono. */
  corta?: string;
  icono: ReactNode;
  roles: Rol[];
  grupo: Grupo;
  /** Solo la administración de verdad de la instalación demo: nunca la cuenta demo. */
  soloDuenoDemo?: boolean;
};

const OPERADORES: Rol[] = ["admin", "vendedor"];
const TODOS: Rol[] = ["admin", "vendedor", "afiliado"];

/**
 * El menú, pensado para un negocio pequeño con una persona a cargo.
 *
 * Antes eran 17 entradas con nombres contables (Cobranza, abono, Socios, Auditoría…).
 * Ahora lo del día a día va primero, y lo que casi no se usa vive dentro de otras
 * pantallas: «Pagos por verificar» en Caja, Recordatorios en Por cobrar, y Socios,
 * Auditoría y Usuarios en Configuración.
 */
const NAVEGACION: Entrada[] = [
  { ruta: "/dashboard", etiqueta: "Inicio", corta: "Inicio", icono: <LayoutDashboard />, roles: TODOS, grupo: "Día a día" },
  { ruta: "/inventario/escanear", etiqueta: "Escanear productos", corta: "Escanear", icono: <ScanLine />, roles: OPERADORES, grupo: "Día a día" },
  { ruta: "/ventas/nueva", etiqueta: "Nueva venta", corta: "Vender", icono: <ShoppingCart />, roles: OPERADORES, grupo: "Día a día" },
  { ruta: "/abonos/nuevo", etiqueta: "Registrar pago", corta: "Cobrar", icono: <HandCoins />, roles: OPERADORES, grupo: "Día a día" },
  { ruta: "/cobranza", etiqueta: "Por cobrar", corta: "Deudas", icono: <BadgeDollarSign />, roles: OPERADORES, grupo: "Día a día" },
  { ruta: "/caja", etiqueta: "Caja", corta: "Caja", icono: <Wallet />, roles: ["admin"], grupo: "Día a día" },
  { ruta: "/productos", etiqueta: "Productos", icono: <Package />, roles: OPERADORES, grupo: "Negocio" },
  { ruta: "/inventario/etiquetas", etiqueta: "Etiquetas con código", icono: <QrCode />, roles: OPERADORES, grupo: "Negocio" },
  { ruta: "/clientes", etiqueta: "Clientes", icono: <Users />, roles: OPERADORES, grupo: "Negocio" },
  { ruta: "/compras", etiqueta: "Compras de mercancía", icono: <Boxes />, roles: ["admin"], grupo: "Negocio" },
  { ruta: "/gastos", etiqueta: "Gastos", icono: <ReceiptText />, roles: ["admin"], grupo: "Negocio" },
  { ruta: "/analisis", etiqueta: "Ventas y cobros", icono: <TrendingUp />, roles: ["admin"], grupo: "Cómo va" },
  { ruta: "/finanzas", etiqueta: "Ganancias", icono: <BarChart3 />, roles: ["admin"], grupo: "Cómo va" },
  { ruta: "/reportes", etiqueta: "Descargar reportes", icono: <FileText />, roles: ["admin"], grupo: "Cómo va" },
  { ruta: "/interesados", etiqueta: "Interesados", icono: <UserRoundSearch />, roles: ["admin"], grupo: "Configuración", soloDuenoDemo: true },
  { ruta: "/ajustes", etiqueta: "Configuración", icono: <Settings />, roles: ["admin"], grupo: "Configuración" },
];

/** La barra inferior del teléfono: lo que se hace todos los días, y «Más» para el resto. */
const MOVIL_ADMIN = ["/dashboard", "/inventario/escanear", "/ventas/nueva", "/caja"];
const MOVIL_EQUIPO = ["/dashboard", "/inventario/escanear", "/ventas/nueva", "/abonos/nuevo"];

const NOMBRE_ROL: Record<string, string> = { admin: "Administrador", vendedor: "Vendedor", afiliado: "Afiliado" };

function activo(rutaActual: string, ruta: string) {
  return rutaActual === ruta || rutaActual.startsWith(`${ruta}/`);
}

export function Shell({ children }: { children: ReactNode }) {
  const { yo, salir } = useSesion();
  const ruta = usePathname();
  const [menuAbierto, setMenuAbierto] = useState(false);
  const calidad = useCalidad(yo?.rol === "admin");
  const datosPago = useDatosPago(yo?.rol === "admin");

  const criticas = (calidad.data ?? []).filter((t) => t.severidad === "critica");
  const verificacion = useVerificacion("pendiente", yo?.rol === "admin");
  // Lo que cada entrada del menu tiene pendiente. Un pago sin confirmar no avisa
  // solo: si el numero no esta a la vista, se acumula hasta que alguien pregunta.
  const insignias: Record<string, number> = {
    "/ajustes": criticas.length,
    "/caja": Number(verificacion.data?.resumen.pendientes ?? 0),
  };
  // ¿Es esta la instalación demo? Solo ahí existe «Interesados».
  const esInstalacionDemo = useQuery({
    queryKey: ["demo-disponible"],
    queryFn: () => api.publico.get<{ disponible: boolean }>("/auth/demo"),
    enabled: yo?.rol === "admin" && !yo?.es_demo,
    staleTime: 60 * 60 * 1000,
  }).data?.disponible;
  const entradas = NAVEGACION.filter(
    (e) => yo && e.roles.includes(yo.rol) && (!e.soloDuenoDemo || (!yo.es_demo && esInstalacionDemo)),
  );
  const movil = yo?.rol === "admin" ? MOVIL_ADMIN : MOVIL_EQUIPO;
  const accesosMoviles = movil
    .map((r) => entradas.find((e) => e.ruta === r))
    .filter((e): e is Entrada => Boolean(e));

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
      <aside className="no-imprimir sticky top-0 hidden h-dvh flex-col border-r border-white/10 bg-navegacion text-white lg:flex">
        {/* La franja violeta → turquesa de Hideldev: fina, para que se note sin gritar. */}
        <div className="franja-marca h-1 w-full" />
        <Link href="/dashboard" className="mx-4 mt-5 flex items-center rounded-2xl px-2 py-2 transition hover:bg-white/5" aria-label="Ir al resumen">
          <Marca fondo="oscuro" tamano="sm" />
        </Link>
        <p className="px-6 pt-2 text-[10px] font-semibold uppercase tracking-[0.22em] text-white/40">Inventario y ventas</p>

        <nav className="mt-4 flex-1 overflow-y-auto px-3 pb-5">
          {(["Día a día", "Negocio", "Cómo va", "Configuración"] as Grupo[]).map((grupo) => {
            const delGrupo = entradas.filter((e) => e.grupo === grupo);
            if (!delGrupo.length) return null;
            return (
              <div key={grupo} className="mb-5">
                <p className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-white/40">{grupo}</p>
                <div className="space-y-1">
                  {delGrupo.map((e) => <EntradaNavegacion key={e.ruta} entrada={e} activa={activo(ruta, e.ruta)} pendientes={insignias[e.ruta] ?? 0} />)}
                </div>
              </div>
            );
          })}
        </nav>

        {yo && (
          <div className="border-t border-white/10 p-4">
            <div className="flex items-center gap-3">
              <div className="grid size-9 place-items-center rounded-full bg-marca text-sm font-bold text-white">{yo.nombre.slice(0, 1).toUpperCase()}</div>
              <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{yo.nombre}</p><p className="text-xs text-white/70">{NOMBRE_ROL[yo.rol] ?? yo.rol}</p></div>
              <button onClick={salir} title="Cerrar sesión" className="rounded-xl p-2 text-white/60 hover:bg-white/10 hover:text-white"><LogOut className="size-4" /></button>
            </div>
          </div>
        )}
      </aside>

      <div className="min-w-0">
        <header className="no-imprimir sticky top-0 z-30 flex h-16 items-center justify-between border-b border-borde bg-superficie/95 px-4 backdrop-blur lg:hidden">
          <Link href="/dashboard" aria-label="Ir al resumen"><Marca fondo="claro" tamano="sm" /></Link>
          <button onClick={() => setMenuAbierto(true)} className="grid size-11 place-items-center rounded-xl border border-borde bg-white" aria-label="Abrir menú"><Menu className="size-5" /></button>
        </header>

        <main className="safe-bottom mx-auto w-full max-w-[92rem] p-4 sm:p-6 lg:p-8">
          {yo?.es_demo && (
            <div className="no-imprimir mb-5 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-2xl border border-marca/25 bg-marca-suave px-4 py-2.5 text-sm text-marca">
              <Sparkles className="size-4 shrink-0" />
              <strong>Cuenta de demostración.</strong>
              <span className="text-texto-suave">Los datos son ficticios: prueba todo, incluido el escáner en «Escanear».</span>
            </div>
          )}
          {datosPago.data && !datosPago.data.completo && yo?.rol === "admin" && (
            <Link href="/ajustes/pagos" className="mb-5 block">
              <div className="flex items-center gap-2 rounded-2xl border border-critico/25 bg-critico-suave p-3 text-sm text-critico shadow-sm">
                <AlertTriangle className="size-4 shrink-0" /><span className="min-w-0 flex-1"><strong>Faltan datos de pago.</strong> Sin ellos no se generan recordatorios.</span><Insignia tono="critico">Completar</Insignia>
              </div>
            </Link>
          )}
          {children}
          <PieContacto demo={Boolean(yo?.es_demo)} className="mt-10 border-t border-borde pt-5" />
        </main>
      </div>

      <nav className="no-imprimir fixed inset-x-0 bottom-0 z-30 grid border-t border-borde bg-superficie/97 px-2 pt-1.5 backdrop-blur lg:hidden" style={{ gridTemplateColumns: `repeat(${accesosMoviles.length + 1}, minmax(0, 1fr))`, paddingBottom: "max(.4rem, env(safe-area-inset-bottom))" }}>
        {accesosMoviles.map((e) => (
          <Link key={e.ruta} href={e.ruta} className={clsx("relative flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl text-xs font-medium", activo(ruta, e.ruta) ? "font-semibold text-marca" : "text-texto-suave")}>
            <span className="[&>svg]:size-6">{e.icono}</span><span className="max-w-full truncate">{e.corta ?? e.etiqueta}</span>
            {(insignias[e.ruta] ?? 0) > 0 && <span className="absolute right-3 top-1 grid min-w-5 place-items-center rounded-full bg-critico px-1 text-[11px] font-bold text-white">{insignias[e.ruta]}</span>}
          </Link>
        ))}
        <button onClick={() => setMenuAbierto(true)} className="flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl text-xs font-medium text-texto-suave"><Menu className="size-6" />Más</button>
      </nav>

      {menuAbierto && (
        <div className="fixed inset-0 z-50 bg-navegacion/45 backdrop-blur-sm lg:hidden" onClick={() => setMenuAbierto(false)}>
          <div className="absolute inset-y-0 right-0 w-[min(22rem,88vw)] overflow-y-auto bg-superficie p-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-borde pb-4"><div><Marca fondo="claro" tamano="sm" /><p className="mt-1 text-xs text-texto-suave">{yo?.nombre}</p></div><button onClick={() => setMenuAbierto(false)} className="grid size-11 place-items-center rounded-xl border border-borde" aria-label="Cerrar menú"><X className="size-5" /></button></div>
            <nav className="py-4">
              {(["Día a día", "Negocio", "Cómo va", "Configuración"] as Grupo[]).map((grupo) => {
                const delGrupo = entradas.filter((e) => e.grupo === grupo);
                if (!delGrupo.length) return null;
                return (
                  <div key={grupo} className="mb-3">
                    <p className="mb-1 px-3 text-xs font-semibold uppercase tracking-wide text-texto-suave">{grupo}</p>
                    {delGrupo.map((e) => (
                      <Link key={e.ruta} href={e.ruta} onClick={() => setMenuAbierto(false)} className={clsx("mb-1 flex min-h-12 items-center gap-3 rounded-xl px-3 text-base font-medium [&>svg]:size-5", activo(ruta, e.ruta) ? "bg-marca-suave text-marca" : "text-texto hover:bg-fondo")}>
                        {e.icono}<span className="flex-1">{e.etiqueta}</span>{(insignias[e.ruta] ?? 0) > 0 && <Insignia tono="critico">{insignias[e.ruta]}</Insignia>}
                      </Link>
                    ))}
                  </div>
                );
              })}
            </nav>
            <button onClick={salir} className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-borde px-3 text-sm font-medium text-texto-suave"><LogOut className="size-5" />Cerrar sesión</button>
          </div>
        </div>
      )}
    </div>
  );
}

function EntradaNavegacion({ entrada: e, activa, pendientes }: { entrada: Entrada; activa: boolean; pendientes: number }) {
  return (
    <Link href={e.ruta} className={clsx("flex min-h-10 items-center gap-3 rounded-xl px-3 text-sm transition [&>svg]:size-[1.1rem]", activa ? "bg-white/10 font-semibold text-white shadow-[inset_3px_0_0_var(--color-acento-claro)]" : "text-white/65 hover:bg-white/5 hover:text-white")}>
      {e.icono}<span className="flex-1">{e.etiqueta}</span>{pendientes > 0 && <span className="grid min-w-5 place-items-center rounded-full bg-critico px-1 text-[10px] font-bold text-white">{pendientes}</span>}
    </Link>
  );
}
