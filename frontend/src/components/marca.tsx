import clsx from "clsx";
import { useId } from "react";

/**
 * La marca de Zafiro Shop: la gema champán y el nombre en Cormorant Garamond.
 *
 * El logo es un componente y no una imagen porque el nombre se escribe con la fuente
 * de la marca, ya cargada por la app: así se ve nítido a cualquier tamaño y no hay
 * que mantener un PNG por cada fondo. Las versiones salen de la propuesta oficial:
 * champán sobre esmeralda o vinotinto, esmeralda sobre marfil, y las monocromáticas.
 */

type TonoGema = "champan" | "esmeralda" | "blanco" | "carbon";

/** Corona clara, pabellón más oscuro: la luz de una gema facetada. */
const COLORES: Record<TonoGema, { corona: string; coronaLado: string; pabellon: string; pabellonCentro: string }> = {
  champan: { corona: "#dcc6a0", coronaLado: "#d0b88b", pabellon: "#b89b6a", pabellonCentro: "#a68756" },
  esmeralda: { corona: "#4a9580", coronaLado: "#3b8670", pabellon: "#0b5d4b", pabellonCentro: "#084c3d" },
  blanco: { corona: "#ffffff", coronaLado: "#f2efe9", pabellon: "#e4dfd6", pabellonCentro: "#d6d0c5" },
  carbon: { corona: "#5a575f", coronaLado: "#47444c", pabellon: "#2c2a30", pabellonCentro: "#1c1b1f" },
};

export function Gema({
  tono = "champan",
  className,
  titulo,
}: {
  tono?: TonoGema;
  className?: string;
  titulo?: string;
}) {
  const id = useId().replace(/:/g, "");
  const c = COLORES[tono];
  return (
    <svg
      viewBox="0 0 100 80"
      className={className}
      role={titulo ? "img" : undefined}
      aria-label={titulo}
      aria-hidden={titulo ? undefined : true}
    >
      {/* Los filetes entre caras se recortan con una máscara y no se pintan: así la
          gema funciona sobre cualquier fondo sin conocer su color. */}
      <mask id={`filetes-${id}`}>
        <rect width="100" height="80" fill="white" />
        <g stroke="black" strokeWidth="2.4" strokeLinecap="round" fill="none">
          <path d="M6 30H94" />
          <path d="M27 6L38 30L50 76" />
          <path d="M73 6L62 30L50 76" />
        </g>
      </mask>
      <g mask={`url(#filetes-${id})`}>
        <polygon points="27,6 6,30 38,30" fill={c.coronaLado} />
        <polygon points="27,6 73,6 62,30 38,30" fill={c.corona} />
        <polygon points="73,6 94,30 62,30" fill={c.coronaLado} />
        <polygon points="6,30 38,30 50,76" fill={c.pabellon} />
        <polygon points="38,30 62,30 50,76" fill={c.pabellonCentro} />
        <polygon points="62,30 94,30 50,76" fill={c.pabellon} />
      </g>
    </svg>
  );
}

type Fondo = "esmeralda" | "vino" | "marfil";

/** Sobre esmeralda y vinotinto, gema champán y letras marfil; sobre marfil, todo verde. */
const POR_FONDO: Record<Fondo, { gema: TonoGema; nombre: string; shop: string; filete: string }> = {
  esmeralda: { gema: "champan", nombre: "text-[#f6f1ea]", shop: "text-acento", filete: "bg-acento" },
  vino: { gema: "champan", nombre: "text-[#f6f1ea]", shop: "text-acento", filete: "bg-acento" },
  marfil: { gema: "esmeralda", nombre: "text-navegacion", shop: "text-vino", filete: "bg-vino" },
};

export function Marca({
  fondo = "esmeralda",
  horizontal = false,
  tamano = "md",
  className,
}: {
  fondo?: Fondo;
  /** La versión para web y firmas: gema a la izquierda del nombre. */
  horizontal?: boolean;
  tamano?: "sm" | "md" | "lg";
  className?: string;
}) {
  const estilo = POR_FONDO[fondo];
  const nombre = { sm: "text-xl", md: "text-3xl", lg: "text-5xl" }[tamano];
  const gema = { sm: "h-5", md: "h-8", lg: "h-14" }[tamano];
  const shop = { sm: "text-[8px]", md: "text-[10px]", lg: "text-xs" }[tamano];

  const bloqueNombre = (
    <span className="flex flex-col items-center leading-none">
      <span className={clsx("marca-serif font-normal tracking-[0.32em] pl-[0.32em]", nombre, estilo.nombre)}>
        ZAFIRO
      </span>
      <span className={clsx("mt-1.5 flex items-center gap-2", shop, estilo.shop)}>
        <span className={clsx("h-px w-6", estilo.filete)} />
        <span className="marca-espaciada pl-[0.28em]">Shop</span>
        <span className={clsx("h-px w-6", estilo.filete)} />
      </span>
    </span>
  );

  return (
    <span
      className={clsx(
        "inline-flex items-center",
        horizontal ? "flex-row gap-3" : "flex-col gap-2",
        className,
      )}
      role="img"
      aria-label="Zafiro Shop"
    >
      <Gema tono={estilo.gema} className={clsx(gema, "w-auto")} />
      {bloqueNombre}
    </span>
  );
}
