import clsx from "clsx";
import { Instagram, Mail } from "lucide-react";

/**
 * El contacto de Hideldev al pie de cada pantalla.
 *
 * Quien prueba la demo y quiere el sistema para su negocio tiene que encontrar a quién
 * escribirle sin salir de la app: por eso va en el login, en la activación y debajo de
 * cada pantalla interna. No se imprime.
 *
 * `demo` cambia el texto: a quien prueba la demo se le invita; a un cliente que ya usa el
 * sistema se le muestra a quién pedir soporte.
 */
export const INSTAGRAM = "hideldev";
export const CORREO = "hidelmartinez21@gmail.com";

export function PieContacto({ className, demo = false }: { className?: string; demo?: boolean }) {
  return (
    <footer className={clsx("no-imprimir text-center text-xs text-texto-suave", className)}>
      <p>Hideldev Stock · {demo ? "¿Lo quieres para tu negocio? Escríbenos" : "Soporte y ventas"}</p>
      <p className="mt-1.5 flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
        <a
          href={`https://www.instagram.com/${INSTAGRAM}/`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 font-medium text-marca hover:underline"
        >
          <Instagram className="size-3.5" aria-hidden />@{INSTAGRAM}
        </a>
        <a href={`mailto:${CORREO}`} className="inline-flex items-center gap-1.5 font-medium text-marca hover:underline">
          <Mail className="size-3.5" aria-hidden />
          {CORREO}
        </a>
      </p>
    </footer>
  );
}
