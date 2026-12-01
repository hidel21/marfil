"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Ban, Plus, RotateCcw, X } from "lucide-react";
import { Dinero } from "@/components/dinero";
import {
  Boton,
  Campo,
  Cargando,
  Input,
  Insignia,
  Tabla,
  Td,
  Tarjeta,
  Th,
  Titulo,
  Vacio,
} from "@/components/ui";
import { useSesion } from "@/hooks/sesion";
import { FalloApi, api } from "@/lib/api";
import { useAltaRapida, useAtributos, useCambiarEstadoProducto } from "@/hooks/datos";
import { useQuery } from "@tanstack/react-query";

type ProductoFila = {
  producto_id: number;
  nombre: string;
  linea: string | null;
  estado: string;
  stock: number;
  costo_usd?: string | null;
  precio_divisa_usd: string | null;
  precio_bcv_usd: string | null;
  sin_base_de_precio: boolean;
};

export default function PaginaProductos() {
  return (
    <Suspense fallback={<Cargando />}>
      <Productos />
    </Suspense>
  );
}

function Productos() {
  const params = useSearchParams();
  const { yo } = useSesion();
  const [q, setQ] = useState("");
  const [sinCosto, setSinCosto] = useState(params.get("sin_costo") === "1");
  // Los descatalogados se piden aparte porque el listado ya no los trae: si
  // siguieran apareciendo al vender, descatalogar no serviría de nada.
  const [verDescatalogados, setVerDescatalogados] = useState(false);
  const [creando, setCreando] = useState(false);

  const productos = useQuery({
    queryKey: ["productos", "lista", q, sinCosto, verDescatalogados],
    queryFn: () =>
      api.get<ProductoFila[]>("/productos", {
        q: q.trim() || undefined,
        sin_costo: sinCosto || undefined,
        incluir_descatalogados: verDescatalogados || undefined,
      }),
    staleTime: 60_000,
  });

  const filas = productos.data ?? [];

  return (
    <>
      <Titulo detalle="Los precios se calculan desde el costo y la política, no se teclean." accion={yo?.rol === "admin" ? <div className="flex flex-wrap gap-2"><Link href="/productos/revision" className="inline-flex min-h-11 items-center rounded-xl border border-borde px-4 text-sm font-semibold">Revisar pendientes</Link><Boton onClick={() => setCreando((v) => !v)}><Plus className="size-4" />Nueva prenda</Boton></div> : undefined}>
        Productos
      </Titulo>

      {creando && <FormularioProducto onCerrar={() => setCreando(false)} />}

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Input
          placeholder="Buscar…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="max-w-xs"
        />
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={sinCosto}
            onChange={(e) => setSinCosto(e.target.checked)}
          />
          Sin costo cargado
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={verDescatalogados}
            onChange={(e) => setVerDescatalogados(e.target.checked)}
          />
          Ver descatalogados
        </label>
      </div>

      {productos.isLoading ? (
        <Cargando />
      ) : filas.length === 0 ? (
        <Vacio titulo="Ningún producto coincide" />
      ) : (
        <Tabla>
          <thead>
            <tr>
              <Th>Producto</Th>
              <Th>Categoría</Th>
              <Th className="text-right">Stock</Th>
              {yo?.ve_costos && <Th className="text-right">Costo</Th>}
              <Th className="text-right">Divisa (+70 %)</Th>
              <Th className="text-right">BCV (+120 %)</Th>
              <Th>Estado</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {filas.slice(0, 200).map((p) => (
              <tr key={p.producto_id}>
                <Td className="font-medium">{p.nombre}</Td>
                <Td className="text-xs text-texto-suave">{p.linea ?? "—"}</Td>
                <Td className="text-right tabular">{p.stock}</Td>
                {yo?.ve_costos && (
                  <Td className="text-right">
                    <Dinero valor={p.costo_usd ?? null} />
                  </Td>
                )}
                <Td className="text-right">
                  <Dinero valor={p.precio_divisa_usd} />
                </Td>
                <Td className="text-right">
                  <Dinero valor={p.precio_bcv_usd} />
                </Td>
                <Td>
                  {p.sin_base_de_precio ? (
                    <Insignia
                      tono="ambar"
                      titulo="Sin costo no hay precio calculable. Un precio en blanco se ve; un $0,00 se cobra."
                    >
                      sin costo
                    </Insignia>
                  ) : p.estado === "borrador_por_revisar" ? (
                    <Insignia tono="neutro">por revisar</Insignia>
                  ) : p.estado === "descatalogado" ? (
                    <Insignia tono="neutro">descatalogado</Insignia>
                  ) : (
                    <Insignia tono="ok">activo</Insignia>
                  )}
                </Td>
                <Td className="text-right">
                  <BotonDescatalogar
                    id={p.producto_id}
                    nombre={p.nombre}
                    estado={p.estado}
                  />
                </Td>
              </tr>
            ))}
          </tbody>
        </Tabla>
      )}
    </>
  );
}


/**
 * Descatalogar y reactivar un producto.
 *
 * No hay borrado real y es deliberado: las ventas históricas apuntan al producto, y
 * eliminarlo dejaría la conciliación sin cuadrar y los reportes con huecos.
 * Descatalogado deja de ofrecerse al vender, que es lo que se quiere en la práctica,
 * y se puede revertir con un clic.
 */
function BotonDescatalogar({
  id,
  nombre,
  estado,
}: {
  id: number;
  nombre: string;
  estado: string;
}) {
  const cambiar = useCambiarEstadoProducto();
  const fuera = estado === "descatalogado";

  async function alternar() {
    try {
      await cambiar.mutateAsync({ id, estado: fuera ? "activo" : "descatalogado" });
      toast.success(fuera ? `${nombre} vuelve a estar activo` : `${nombre} descatalogado`, {
        description: fuera ? undefined : "Deja de ofrecerse al vender. Sus ventas siguen ahí.",
      });
    } catch (err) {
      const fallo = err instanceof FalloApi ? err : null;
      toast.error(fallo?.mensaje ?? "No se pudo cambiar el estado", {
        description: fallo?.sugerencia,
      });
    }
  }

  return (
    <button
      onClick={alternar}
      disabled={cambiar.isPending}
      title={fuera ? `Reactivar ${nombre}` : `Descatalogar ${nombre}`}
      aria-label={fuera ? `Reactivar ${nombre}` : `Descatalogar ${nombre}`}
      className="text-texto-suave hover:text-marca disabled:opacity-40"
    >
      {fuera ? <RotateCcw className="size-4" /> : <Ban className="size-4" />}
    </button>
  );
}


/**
 * Alta de un producto desde su propia pantalla.
 *
 * Existía el endpoint y el buscador de la venta lo usaba ("Crear «...»"), pero esa
 * pantalla no tenía ninguna forma de dar de alta: había que empezar una venta para
 * poder crear un producto, que es exactamente al revés de como se trabaja cuando
 * llega mercancía nueva.
 *
 * El costo es opcional y eso decide el estado. Con costo el producto queda activo y
 * el guardia de precio ya puede compararlo; sin costo entra a la cola de revisión,
 * que es trabajo visible y no un error: es mejor tener el producto anotado que
 * perderlo por no saber todavía cuánto costó.
 */
function FormularioProducto({ onCerrar }: { onCerrar: () => void }) {
  const alta = useAltaRapida();
  const atributos = useAtributos();
  const [nombre, setNombre] = useState("");
  const [categoria, setCategoria] = useState("");
  const [costo, setCosto] = useState("");
  const [valores, setValores] = useState<Record<string, string>>({});

  const elegidos = Object.fromEntries(
    Object.entries(valores).filter(([, v]) => v.trim()).map(([k, v]) => [k, v.trim()]),
  );
  // El mismo orden que usa el servidor para armar el nombre: el del catálogo.
  const vistaPrevia = [
    nombre.trim(),
    ...(atributos.data ?? []).map((a) => elegidos[a.clave]).filter(Boolean),
  ].join(" · ");

  async function enviar(e: React.FormEvent, otraVariante = false) {
    e.preventDefault();
    try {
      const r = await alta.mutateAsync({
        nombre: nombre.trim(),
        ...(categoria.trim() ? { linea: categoria.trim() } : {}),
        ...(costo ? { costo_usd: costo } : {}),
        ...(Object.keys(elegidos).length ? { atributos: elegidos } : {}),
      });
      if (r.ya_existia) {
        toast.info(`${r.nombre} ya estaba en el catálogo`, {
          description: "No se creó un duplicado.",
        });
      } else {
        toast.success(`${r.nombre} creado`, {
          description:
            r.estado === "activo"
              ? "Con costo cargado: ya se puede vender con precio calculado."
              : "Sin costo: quedó en la cola de Revisión.",
        });
      }
      if (otraVariante) {
        // Se queda el modelo, la categoría y el costo: solo cambia la talla o el color.
        setValores({});
        return;
      }
      setNombre("");
      setCategoria("");
      setCosto("");
      setValores({});
      onCerrar();
    } catch (err) {
      const fallo = err instanceof FalloApi ? err : null;
      toast.error(fallo?.mensaje ?? "No se pudo crear", { description: fallo?.sugerencia });
    }
  }

  const listo = nombre.trim().length >= 2 && !alta.isPending;

  return (
    <Tarjeta className="mb-5">
      <form onSubmit={(e) => enviar(e)} className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <p className="font-semibold">Nueva prenda</p>
            <p className="text-xs text-texto-suave">
              Cada combinación de talla y color es una variante con su propio stock.
            </p>
          </div>
          <button
            type="button"
            onClick={onCerrar}
            aria-label="Cerrar"
            className="text-texto-suave hover:text-texto"
          >
            <X className="size-4" />
          </button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2">
            <Campo etiqueta="Modelo" requerido>
              <Input
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                placeholder="Ej. Vestido Lino"
                minLength={2}
                maxLength={160}
                required
                autoFocus
              />
            </Campo>
          </div>
          <Campo etiqueta="Categoría">
            <Input
              value={categoria}
              onChange={(e) => setCategoria(e.target.value)}
              placeholder="Ej. Vestidos"
              maxLength={80}
            />
          </Campo>
          <Campo etiqueta="Costo USD" ayuda="Opcional. Sin costo va a Revisión.">
            <Input
              type="number"
              min="0"
              step="0.01"
              value={costo}
              onChange={(e) => setCosto(e.target.value)}
              placeholder="0.00"
            />
          </Campo>
          {(atributos.data ?? []).map((a) => (
            <Campo key={a.clave} etiqueta={a.nombre}>
              <Input
                list={`valores-${a.clave}`}
                value={valores[a.clave] ?? ""}
                onChange={(e) => setValores((v) => ({ ...v, [a.clave]: e.target.value }))}
                placeholder={a.valores.slice(0, 3).join(", ") || "Opcional"}
                maxLength={60}
              />
              <datalist id={`valores-${a.clave}`}>
                {a.valores.map((v) => (
                  <option key={v} value={v} />
                ))}
              </datalist>
            </Campo>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-borde pt-3">
          <p className="text-sm text-texto-suave">
            Se llamará: <span className="font-medium text-texto">{vistaPrevia || "—"}</span>
          </p>
          <div className="flex gap-2">
            <Boton
              type="button"
              variante="secundario"
              disabled={!listo}
              onClick={(e) => enviar(e as unknown as React.FormEvent, true)}
              title="Guarda esta y deja el formulario listo para otra talla o color"
            >
              Guardar y otra variante
            </Boton>
            <Boton type="submit" disabled={!listo}>
              {alta.isPending ? "Creando…" : "Crear"}
            </Boton>
          </div>
        </div>
      </form>
    </Tarjeta>
  );
}
