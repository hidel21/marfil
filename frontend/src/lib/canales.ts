/**
 * Los medios de pago, en el lenguaje de la tienda.
 *
 * El `valor` no es siempre el canal del backend: `otro` puede cobrarse en bolívares o
 * en divisa y el backend tiene un solo `otro`. Por eso la opción lleva sufijo en la UI
 * y la moneda viaja aparte, en `en_bolivares`.
 */
export const CANALES_BS = [
  { valor: "pago_movil", etiqueta: "Pago móvil" },
  { valor: "transferencia", etiqueta: "Transferencia" },
  { valor: "efectivo_bs", etiqueta: "Efectivo en bolívares" },
  { valor: "otro:bs", etiqueta: "Otro (en bolívares)" },
];

export const CANALES_DIVISA = [
  { valor: "efectivo_usd", etiqueta: "Efectivo en dólares" },
  { valor: "zelle", etiqueta: "Zelle" },
  { valor: "binance", etiqueta: "Binance" },
  { valor: "usdt", etiqueta: "USDT" },
  { valor: "otro:usd", etiqueta: "Otro (en divisa)" },
];

export function esCanalBs(valor: string): boolean {
  return CANALES_BS.some((c) => c.valor === valor);
}

/** "otro:bs" y "otro:usd" son de la UI; el backend solo conoce "otro". */
export function canalReal(valor: string): string {
  return valor.startsWith("otro:") ? "otro" : valor;
}

/** Lo que el backend necesita además del canal: solo `otro` lo declara. */
export function monedaDeclarada(valor: string): { en_bolivares?: boolean } {
  return valor.startsWith("otro:") ? { en_bolivares: valor === "otro:bs" } : {};
}

export function etiquetaCanal(valor: string | null | undefined): string {
  if (!valor) return "—";
  const todos = [...CANALES_BS, ...CANALES_DIVISA];
  return todos.find((c) => c.valor === valor)?.etiqueta ?? valor.replaceAll("_", " ");
}
