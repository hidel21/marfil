"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";

/** Lo que el escáner necesita de la API (`/api/v1/inventario`). */

export type ProductoEscaneado = {
  producto_id: number;
  nombre: string;
  linea: string | null;
  estado: string;
  stock: number;
  stock_minimo: number;
  costo_usd?: string | null;
  precio_divisa_usd: string | null;
  precio_bcv_usd: string | null;
  sin_base_de_precio: boolean;
  codigo_id: number;
  codigo_leido: string;
  simbologia: string | null;
};

export type RespuestaPorCodigo = {
  codigo: string;
  canonico: string;
  es_gtin: boolean;
  encontrado: boolean;
  producto: ProductoEscaneado | null;
  puede_crear: boolean;
};

export type ResultadoEntrada = {
  lote_id: number;
  unidades: number;
  productos: { producto_id: number; nombre: string; cantidad: number; stock_nuevo: number }[];
  repetido: boolean;
};

export type ResultadoAlta = {
  lote_id: number;
  producto_id: number;
  nombre: string;
  estado: string;
  stock: number;
  repetido: boolean;
};

export type AltaConCodigo = {
  clave: string;
  codigo: string;
  simbologia?: string | null;
  nombre: string;
  costo_usd?: string | null;
  linea?: string | null;
  unidades: number;
  stock_minimo?: number | null;
};

export type Etiqueta = {
  producto_id: number;
  nombre: string;
  linea: string | null;
  stock: number;
  precio_divisa_usd: string | null;
  codigo: string | null;
  simbologia: string | null;
};

export type LoteReciente = {
  id: number;
  tipo: "entrada" | "alta";
  created_at: string;
  nota: string | null;
  usuario: string;
  unidades: number;
  productos: number;
  producto_creado: string | null;
};

export function buscarPorCodigo(codigo: string, simbologia?: string | null) {
  return api.get<RespuestaPorCodigo>("/inventario/por-codigo", {
    codigo,
    simbologia: simbologia ?? undefined,
  });
}

/** Lo que cambia el stock invalida todo lo que lo muestra. */
function useInvalidarInventario() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ["productos"] });
    void qc.invalidateQueries({ queryKey: ["inventario"] });
    void qc.invalidateQueries({ queryKey: ["dashboard"] });
  };
}

export function useRegistrarEntradas() {
  const invalidar = useInvalidarInventario();
  return useMutation({
    mutationFn: (cuerpo: {
      clave: string;
      lineas: { producto_id: number; cantidad: number }[];
      nota?: string | null;
    }) => api.post<ResultadoEntrada>("/inventario/entradas", cuerpo),
    onSuccess: invalidar,
  });
}

export function useAltaConCodigo() {
  const invalidar = useInvalidarInventario();
  return useMutation({
    mutationFn: (cuerpo: AltaConCodigo) => api.post<ResultadoAlta>("/inventario/productos", cuerpo),
    onSuccess: invalidar,
  });
}

export function useAsociarCodigo() {
  const invalidar = useInvalidarInventario();
  return useMutation({
    mutationFn: (cuerpo: { producto_id: number; codigo: string; simbologia?: string | null }) =>
      api.post<{ producto_id: number; nombre: string; ya_estaba: boolean }>("/inventario/codigos", cuerpo),
    onSuccess: invalidar,
  });
}

export function useEtiquetas(q: string, soloConCodigo: boolean) {
  return useQuery({
    queryKey: ["inventario", "etiquetas", q, soloConCodigo],
    queryFn: () =>
      api.get<Etiqueta[]>("/inventario/etiquetas", {
        q: q.trim() || undefined,
        solo_con_codigo: soloConCodigo || undefined,
        limite: 300,
      }),
    staleTime: 30_000,
  });
}

export function useLotesRecientes(enabled = true) {
  return useQuery({
    queryKey: ["inventario", "lotes"],
    queryFn: () => api.get<LoteReciente[]>("/inventario/lotes"),
    staleTime: 15_000,
    enabled,
  });
}

/** UUID para la clave de idempotencia. `crypto.randomUUID` exige contexto seguro. */
export function nuevaClave(): string {
  // Por IP en la red local (http) no hay `randomUUID`, pero sí `getRandomValues`.
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
