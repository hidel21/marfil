"use client";

import clsx from "clsx";
import { useState, type ReactNode } from "react";
import { Eye, EyeOff } from "lucide-react";
import { CLASES_TONO, type Tono } from "@/lib/semaforo";

/** Piezas de interfaz. Chicas, sin librería: son ocho y se leen enteras. */

export function Tarjeta({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={clsx(
        "rounded-2xl border border-borde/90 bg-superficie p-4 shadow-[0_12px_34px_-28px_rgba(45,52,58,0.55)] sm:p-5",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function Insignia({
  children,
  tono = "neutro",
  titulo,
}: {
  children: ReactNode;
  tono?: Tono;
  titulo?: string;
}) {
  return (
    <span
      title={titulo}
      className={clsx(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        CLASES_TONO[tono],
      )}
    >
      {children}
    </span>
  );
}

type VarianteBoton = "primario" | "secundario" | "peligro" | "fantasma";

const CLASES_BOTON: Record<VarianteBoton, string> = {
  primario: "bg-marca text-white shadow-sm hover:bg-vino-noche",
  secundario: "border border-borde bg-superficie hover:border-marca/40 hover:bg-marca-suave/60",
  peligro: "bg-critico text-white hover:opacity-90",
  fantasma: "hover:bg-fondo",
};

export function Boton({
  children,
  variante = "primario",
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variante?: VarianteBoton }) {
  return (
    <button
      {...props}
      className={clsx(
        "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold",
        "transition duration-150 disabled:cursor-not-allowed disabled:opacity-50 active:scale-[0.985]",
        CLASES_BOTON[variante],
        className,
      )}
    >
      {children}
    </button>
  );
}

export function Campo({
  etiqueta,
  error,
  ayuda,
  children,
  requerido,
}: {
  etiqueta: string;
  error?: string;
  ayuda?: ReactNode;
  children: ReactNode;
  requerido?: boolean;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium">
        {etiqueta}
        {requerido && <span className="text-critico"> *</span>}
      </span>
      {children}
      {ayuda && !error && (
        <span className="mt-1 block text-xs text-texto-suave">{ayuda}</span>
      )}
      {error && <span className="mt-1 block text-xs text-critico">{error}</span>}
    </label>
  );
}

export const claseInput =
  "min-h-11 w-full rounded-xl border border-borde bg-white px-3.5 py-2.5 text-base sm:text-sm " +
  "outline-none transition placeholder:text-texto-suave/70 focus:border-marca focus:ring-3 focus:ring-marca/15";

export function Input(props: React.ComponentProps<"input">) {
  return <input {...props} className={clsx(claseInput, props.className)} />;
}

export function Select(props: React.ComponentProps<"select">) {
  return <select {...props} className={clsx(claseInput, props.className)} />;
}

/** Un aviso. `tono` decide el color, y el color significa urgencia. */
export function Aviso({
  tono = "ambar",
  titulo,
  children,
  accion,
}: {
  tono?: Tono;
  titulo: string;
  children?: ReactNode;
  accion?: ReactNode;
}) {
  return (
    <div className={clsx("rounded-xl border p-4", CLASES_TONO[tono])}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold">{titulo}</p>
          {children && <div className="mt-1 text-sm opacity-90">{children}</div>}
        </div>
        {accion}
      </div>
    </div>
  );
}

export function Vacio({ titulo, detalle }: { titulo: string; detalle?: string }) {
  return (
    <div className="rounded-xl border border-dashed border-borde p-8 text-center">
      <p className="font-medium">{titulo}</p>
      {detalle && <p className="mt-1 text-sm text-texto-suave">{detalle}</p>}
    </div>
  );
}

export function Cargando({ que = "Cargando" }: { que?: string }) {
  return (
    <div className="flex items-center gap-2 p-6 text-sm text-texto-suave">
      <span className="size-4 animate-spin rounded-full border-2 border-borde border-t-marca" />
      {que}…
    </div>
  );
}

export function Titulo({
  children,
  detalle,
  accion,
}: {
  children: ReactNode;
  detalle?: ReactNode;
  accion?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="marca-titulo text-2xl font-semibold tracking-tight sm:text-[1.75rem]">{children}</h1>
        {detalle && <p className="mt-1 text-sm text-texto-suave">{detalle}</p>}
      </div>
      {accion}
    </div>
  );
}

/** Tabla con scroll horizontal propio: el cuerpo de la página nunca se desplaza. */
export function Tabla({ children }: { children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-borde bg-superficie shadow-[0_12px_34px_-30px_rgba(45,52,58,0.5)]">
      <table className="w-full min-w-[32rem] text-sm">{children}</table>
    </div>
  );
}

export function Th({
  children,
  className,
  ...props
}: React.ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      {...props}
      className={clsx(
        "border-b border-borde px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-texto-suave",
        className,
      )}
    >
      {children}
    </th>
  );
}

export function Td({
  children,
  className,
  ...props
}: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return (
    <td
      {...props}
      className={clsx("border-b border-borde/60 px-3 py-2 align-middle", className)}
    >
      {children}
    </td>
  );
}

/**
 * Cuando una lista no se pudo cargar.
 *
 * Sin esto, un corte de conexión se veía igual que una lista vacía: «no hay deudas»
 * cuando en realidad no se pudo preguntar. Para quien cobra, esa diferencia es plata.
 */
export function ErrorCarga({
  que,
  onReintentar,
}: {
  /** «las deudas», «los productos»... */
  que: string;
  onReintentar?: () => void;
}) {
  return (
    <Aviso
      tono="critico"
      titulo={`No pudimos cargar ${que}`}
      accion={
        onReintentar && (
          <Boton variante="secundario" onClick={onReintentar}>
            Volver a intentar
          </Boton>
        )
      }
    >
      Revisa tu conexión a internet y vuelve a intentar. Lo que ya estaba guardado no se
      perdió.
    </Aviso>
  );
}

/**
 * Una pregunta con pocas respuestas, como botones grandes en vez de un desplegable.
 *
 * En el teléfono un `<select>` esconde las opciones detrás de un toque más; con dos o
 * tres respuestas («Pagó todo», «Pagó una parte», «Paga después») es mejor verlas.
 */
export function Opciones<T extends string>({
  valor,
  opciones,
  onCambiar,
  columnas = 2,
  fijas = false,
}: {
  valor: T | "";
  opciones: Array<{ valor: T; etiqueta: string; detalle?: string }>;
  onCambiar: (v: T) => void;
  columnas?: 2 | 3;
  /** Lado a lado también en el teléfono (opciones de texto corto). */
  fijas?: boolean;
}) {
  return (
    <div
      role="radiogroup"
      className={clsx(
        "grid gap-2",
        fijas ? (columnas === 3 ? "grid-cols-3" : "grid-cols-2") : columnas === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2",
      )}
    >
      {opciones.map((o) => {
        const activa = o.valor === valor;
        return (
          <button
            key={o.valor}
            type="button"
            role="radio"
            aria-checked={activa}
            onClick={() => onCambiar(o.valor)}
            className={clsx(
              "min-h-12 rounded-xl border px-4 py-3 text-left transition",
              activa
                ? "border-marca bg-marca-suave text-marca ring-2 ring-marca/20"
                : "border-borde bg-white hover:border-marca/50",
            )}
          >
            <span className="block text-sm font-semibold">{o.etiqueta}</span>
            {o.detalle && <span className="mt-0.5 block text-xs text-texto-suave">{o.detalle}</span>}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Campo de contraseña con «ver / ocultar».
 *
 * En el teléfono es fácil tocar una letra de al lado sin darse cuenta, y con los
 * puntitos no hay cómo verlo: el «no coinciden» parece un error del sistema.
 */
export function InputClave({ className, ...props }: Omit<React.ComponentProps<"input">, "type">) {
  const [visible, setVisible] = useState(false);
  return (
    <span className="relative block">
      <input
        {...props}
        type={visible ? "text" : "password"}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        className={clsx(claseInput, "pr-14", className)}
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? "Ocultar contraseña" : "Mostrar contraseña"}
        aria-pressed={visible}
        className="absolute inset-y-0 right-0 grid w-12 place-items-center rounded-r-xl text-texto-suave hover:text-marca"
      >
        {visible ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
      </button>
    </span>
  );
}
