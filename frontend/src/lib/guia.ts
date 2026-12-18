import { useCallback, useSyncExternalStore } from "react";

/** Claves de la guía de primeros pasos del Inicio, guardadas en este navegador. */
export const CLAVE_GUIA_OCULTA = "hideldev-stock.primeros-pasos.oculto";
export const CLAVE_PRECIOS_REVISADOS = "hideldev-stock.precios.revisados";

const EVENTO = "hideldev-stock:guia";

function suscribir(aviso: () => void) {
  window.addEventListener("storage", aviso);
  window.addEventListener(EVENTO, aviso);
  return () => {
    window.removeEventListener("storage", aviso);
    window.removeEventListener(EVENTO, aviso);
  };
}

/**
 * Una marca de la guía guardada en este navegador.
 *
 * Con `useSyncExternalStore` y no con un efecto: en la página exportada no hay
 * `localStorage` al generar el HTML, y así se lee recién en el navegador sin un render
 * de más.
 */
export function useMarcaGuia(clave: string): [boolean, () => void] {
  const valor = useSyncExternalStore(
    suscribir,
    () => localStorage.getItem(clave) === "1",
    () => false,
  );
  const marcar = useCallback(() => {
    localStorage.setItem(clave, "1");
    window.dispatchEvent(new Event(EVENTO));
  }, [clave]);
  return [valor, marcar];
}
