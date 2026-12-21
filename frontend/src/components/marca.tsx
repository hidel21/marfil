import clsx from "clsx";
import { useId } from "react";

/**
 * La marca de Cuadra, por Hideldev: el isotipo de Hideldev, el nombre del producto en
 * Geist y, debajo, la firma «por Hideldev».
 *
 * El logo es un componente y no una imagen porque el nombre se escribe con la fuente
 * ya cargada por la app: así se ve nítido a cualquier tamaño y no hay que mantener un
 * PNG por cada fondo. El isotipo es el de Hideldev (cuadro tinta, aro violeta →
 * turquesa, la «h» blanca y el cursor turquesa); sobre fondo claro y oscuro es el
 * mismo, porque ya trae su propio fondo.
 */

export function Isotipo({ className, titulo }: { className?: string; titulo?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg
      viewBox="0 0 512 512"
      className={className}
      role={titulo ? "img" : undefined}
      aria-label={titulo}
      aria-hidden={titulo ? undefined : true}
    >
      <defs>
        <linearGradient id={`aro-${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8b5cf6" />
          <stop offset="1" stopColor="#2dd4bf" />
        </linearGradient>
      </defs>
      <rect width="512" height="512" rx="116" fill="#14151b" />
      <rect x="8" y="8" width="496" height="496" rx="108" fill="none" stroke={`url(#aro-${id})`} strokeWidth="16" />
      <path
        d="M128 128V384M128 270c0-46 34-80 76-80s76 34 76 80v114"
        fill="none"
        stroke="#ffffff"
        strokeWidth="56"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect x="330" y="372" width="84" height="40" rx="10" fill="#2dd4bf" />
    </svg>
  );
}

/** «oscuro»: sobre la barra tinta. «claro»: sobre blanco o el gris de fondo. */
type Fondo = "oscuro" | "claro";

const POR_FONDO: Record<Fondo, { nombre: string; producto: string }> = {
  oscuro: { nombre: "text-white", producto: "text-acento-claro" },
  claro: { nombre: "text-texto", producto: "text-marca" },
};

export function Marca({
  fondo = "oscuro",
  horizontal = true,
  tamano = "md",
  className,
}: {
  fondo?: Fondo;
  /** Isotipo a la izquierda del nombre (la versión de siempre) o encima. */
  horizontal?: boolean;
  tamano?: "sm" | "md" | "lg";
  className?: string;
}) {
  const estilo = POR_FONDO[fondo];
  const nombre = { sm: "text-lg", md: "text-2xl", lg: "text-4xl" }[tamano];
  const iso = { sm: "size-8", md: "size-10", lg: "size-16" }[tamano];
  const producto = { sm: "text-[10px]", md: "text-xs", lg: "text-sm" }[tamano];

  return (
    <span
      className={clsx("inline-flex items-center", horizontal ? "flex-row gap-2.5" : "flex-col gap-3", className)}
      role="img"
      aria-label="Cuadra, por Hideldev"
    >
      <Isotipo className={clsx(iso, "shrink-0")} />
      <span className={clsx("flex flex-col leading-none", !horizontal && "items-center")}>
        <span className={clsx("font-semibold tracking-tight", nombre, estilo.nombre)}>Cuadra</span>
        <span className={clsx("marca-espaciada mt-1 font-medium", producto, estilo.producto)}>por Hideldev</span>
      </span>
    </span>
  );
}
