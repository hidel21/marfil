"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Plus, Search, X } from "lucide-react";
import { Dinero } from "@/components/dinero";
import {
  Boton,
  Campo,
  Cargando,
  ErrorCarga,
  Input,
  Insignia,
  Tarjeta,
  Titulo,
  Vacio,
} from "@/components/ui";
import { useSesion } from "@/hooks/sesion";
import { FalloApi, api } from "@/lib/api";
import { useAjustarStock, useAltaRapida, useAtributos, useCambiarEstadoProducto } from "@/hooks/datos";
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

/** Lo que devuelve el servidor por defecto: si se llega, hay más productos que buscar. */
const LIMITE = 100;

export default function PaginaProductos() {
  return (
    <Suspense fallback={<Cargando />}>
      <Productos />
    </Suspense>
  );
}

/**
 * Productos: el catálogo del negocio.
 *
 * En tarjetas y no en tabla: la tabla de siete columnas se desplazaba de lado en el
 * teléfono. Cada producto dice lo que importa para vender: cuántas hay y a cuánto se
 * vende en bolívares y en dólares.
 */
function Productos() {
  const params = useSearchParams();
  const { yo } = useSesion();
  const [q, setQ] = useState("");
  const [sinCosto, setSinCosto] = useState(params.get("sin_costo") === "1");
  // Las ocultas se piden aparte: si siguieran apareciendo al vender, ocultarlas no
  // serviría de nada.
  const [verOcultas, setVerOcultas] = useState(false);
  const [creando, setCreando] = useState(false);

  const productos = useQuery({
    queryKey: ["productos", "lista", q, sinCosto, verOcultas],
    queryFn: () =>
      api.get<ProductoFila[]>("/productos", {
        q: q.trim() || undefined,
        sin_costo: sinCosto || undefined,
        incluir_descatalogados: verOcultas || undefined,
      }),
    staleTime: 60_000,
  });

  const filas = productos.data ?? [];
  const esAdmin = yo?.rol === "admin";
  const hayFiltro = Boolean(q.trim() || sinCosto);

  return (
    <>
      <Titulo
        detalle="El precio se calcula solo desde lo que te costó cada producto."
        accion={
          esAdmin ? (
            <div className="flex flex-wrap gap-2">
              <Link href="/productos/revision" className="inline-flex min-h-11 items-center rounded-xl border border-borde px-4 text-sm font-semibold">
                Productos sin costo
              </Link>
              <Boton onClick={() => setCreando((v) => !v)}>
                <Plus className="size-4" />
                Nuevo producto
              </Boton>
            </div>
          ) : undefined
        }
      >
        Productos
      </Titulo>

      {creando && <FormularioProducto onCerrar={() => setCreando(false)} />}

      <div className="mb-4 space-y-3">
        <label className="relative block">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-texto-suave" />
          <Input placeholder="Buscar producto por nombre" value={q} onChange={(e) => setQ(e.target.value)} className="pl-10" aria-label="Buscar producto" />
        </label>
        <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
          <label className="flex min-h-11 items-center gap-2">
            <input type="checkbox" className="size-4" checked={sinCosto} onChange={(e) => setSinCosto(e.target.checked)} />
            Solo las que no tienen costo
          </label>
          <label className="flex min-h-11 items-center gap-2">
            <input type="checkbox" className="size-4" checked={verOcultas} onChange={(e) => setVerOcultas(e.target.checked)} />
            Mostrar también los ocultos
          </label>
        </div>
      </div>

      {productos.isError ? (
        <ErrorCarga que="los productos" onReintentar={() => productos.refetch()} />
      ) : productos.isLoading ? (
        <Cargando que="Cargando productos" />
      ) : filas.length === 0 ? (
        hayFiltro ? (
          <Vacio titulo="No encontramos ese producto" detalle="Revisa cómo lo escribiste o quita los filtros." />
        ) : (
          <Vacio titulo="Todavía no tienes productos" detalle="Toca «Nuevo producto» para cargar el primero." />
        )
      ) : (
        <>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {filas.slice(0, LIMITE).map((p) => (
              <TarjetaPrenda key={p.producto_id} prenda={p} esAdmin={esAdmin} veCostos={Boolean(yo?.ve_costos)} />
            ))}
          </div>
          <p className="mt-3 text-sm text-texto-suave">
            {filas.length >= LIMITE
              ? `Se muestran las primeras ${LIMITE}. Busca por nombre para encontrar las demás.`
              : `${filas.length} ${filas.length === 1 ? "producto" : "productos"}.`}
          </p>
        </>
      )}
    </>
  );
}

function TarjetaPrenda({ prenda: p, esAdmin, veCostos }: { prenda: ProductoFila; esAdmin: boolean; veCostos: boolean }) {
  const [unidades, setUnidades] = useState(false);
  const oculta = p.estado === "descatalogado";
  return (
    <Tarjeta className={oculta ? "opacity-70" : undefined}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold">{p.nombre}</p>
          {p.linea && <p className="text-sm text-texto-suave">{p.linea}</p>}
        </div>
        {p.sin_base_de_precio ? (
          <Insignia tono="ambar" titulo="Sin costo no se puede calcular el precio.">falta el costo</Insignia>
        ) : oculta ? (
          <Insignia tono="neutro">oculto</Insignia>
        ) : p.stock <= 0 ? (
          <Insignia tono="ambar">sin unidades</Insignia>
        ) : null}
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-2 text-sm">
        <div>
          <dt className="text-texto-suave">Unidades</dt>
          <dd className="text-lg font-semibold tabular">{p.stock}</dd>
        </div>
        <div>
          <dt className="text-texto-suave">En bolívares</dt>
          <dd className="font-medium"><Dinero valor={p.precio_bcv_usd} /></dd>
        </div>
        <div>
          <dt className="text-texto-suave">En dólares</dt>
          <dd className="font-medium"><Dinero valor={p.precio_divisa_usd} /></dd>
        </div>
      </dl>
      {veCostos && (
        <p className="mt-1 text-xs text-texto-suave">
          Te costó <Dinero valor={p.costo_usd ?? null} cero="— (falta)" />
        </p>
      )}
      {esAdmin && (
        <div className="mt-3 flex flex-wrap gap-2 border-t border-borde pt-3">
          <Boton variante="secundario" onClick={() => setUnidades(!unidades)}>
            Cambiar unidades
          </Boton>
          <BotonOcultar id={p.producto_id} nombre={p.nombre} estado={p.estado} />
        </div>
      )}
      {unidades && <CambiarUnidades id={p.producto_id} actual={p.stock} alCerrar={() => setUnidades(false)} />}
    </Tarjeta>
  );
}

function CambiarUnidades({ id, actual, alCerrar }: { id: number; actual: number; alCerrar: () => void }) {
  const ajustar = useAjustarStock();
  const [cantidad, setCantidad] = useState(String(actual));
  const [motivo, setMotivo] = useState("");

  async function guardar() {
    try {
      await ajustar.mutateAsync({ id, stock_nuevo: Number(cantidad), motivo: motivo.trim() });
      toast.success(`Ahora hay ${cantidad} ${Number(cantidad) === 1 ? "unidad" : "unidades"}`);
      alCerrar();
    } catch (err) {
      toast.error(err instanceof FalloApi ? err.mensaje : "No pudimos cambiar las unidades");
    }
  }

  return (
    <div className="mt-3 space-y-2 rounded-xl border border-borde bg-fondo/60 p-3">
      <Campo etiqueta="¿Cuántas hay ahora?">
        <Input type="number" inputMode="numeric" min={0} value={cantidad} onChange={(e) => setCantidad(e.target.value)} />
      </Campo>
      <Campo etiqueta="¿Por qué cambia?" ayuda="Para entender después la diferencia.">
        <Input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ej. conté el inventario" />
      </Campo>
      <div className="flex gap-2">
        <Boton onClick={guardar} disabled={cantidad === "" || Number(cantidad) < 0 || motivo.trim().length < 3 || ajustar.isPending}>
          Guardar
        </Boton>
        <Boton variante="secundario" onClick={alCerrar}>Cancelar</Boton>
      </div>
    </div>
  );
}

/**
 * Ocultar del catálogo y volver a mostrar.
 *
 * No hay borrado: las ventas pasadas apuntan al producto. Oculta deja de ofrecerse al
 * vender, y como es un solo toque, el aviso trae «Deshacer».
 */
function BotonOcultar({ id, nombre, estado }: { id: number; nombre: string; estado: string }) {
  const cambiar = useCambiarEstadoProducto();
  const oculta = estado === "descatalogado";

  async function alternar() {
    try {
      await cambiar.mutateAsync({ id, estado: oculta ? "activo" : "descatalogado" });
      if (oculta) {
        toast.success(`${nombre} vuelve a ofrecerse`);
      } else {
        toast.success(`${nombre} ya no se ofrece al vender`, {
          description: "Sus ventas pasadas siguen ahí.",
          duration: 10_000,
          action: { label: "Deshacer", onClick: () => cambiar.mutate({ id, estado: "activo" }) },
        });
      }
    } catch (err) {
      const fallo = err instanceof FalloApi ? err : null;
      toast.error(fallo?.mensaje ?? "No pudimos cambiarlo", { description: fallo?.sugerencia });
    }
  }

  return (
    <Boton variante="fantasma" className="text-texto-suave" onClick={alternar} disabled={cambiar.isPending}>
      {oculta ? "Volver a ofrecer" : "Ocultar del catálogo"}
    </Boton>
  );
}

/**
 * Alta de un producto.
 *
 * Cada combinación de talla y color es una variante con sus propias unidades. El costo
 * es opcional: sin costo el producto queda guardado pero sin precio, y aparece en
 * «Productos sin costo» hasta que se cargue.
 */
function FormularioProducto({ onCerrar }: { onCerrar: () => void }) {
  const alta = useAltaRapida();
  const atributos = useAtributos();
  const [nombre, setNombre] = useState("");
  const [categoria, setCategoria] = useState("");
  const [costo, setCosto] = useState("");
  const [unidades, setUnidades] = useState("");
  const [valores, setValores] = useState<Record<string, string>>({});

  const elegidos = Object.fromEntries(
    Object.entries(valores).filter(([, v]) => v.trim()).map(([k, v]) => [k, v.trim()]),
  );
  const vistaPrevia = [
    nombre.trim(),
    ...(atributos.data ?? []).map((a) => elegidos[a.clave]).filter(Boolean),
  ].join(" · ");

  async function enviar(otraVariante: boolean) {
    try {
      const r = await alta.mutateAsync({
        nombre: nombre.trim(),
        ...(categoria.trim() ? { linea: categoria.trim() } : {}),
        ...(costo ? { costo_usd: costo } : {}),
        ...(Object.keys(elegidos).length ? { atributos: elegidos } : {}),
        ...(Number(unidades) > 0 ? { unidades: Number(unidades) } : {}),
      });
      const cant = Number(unidades);
      if (r.ya_existia) {
        toast.info(`${r.nombre} ya estaba cargado`, {
          description:
            cant > 0
              ? "No se creó uno repetido ni se cambiaron sus unidades: usa «Cambiar unidades» en ese producto."
              : "No se creó uno repetido.",
        });
      } else {
        toast.success(`${r.nombre} guardado`, {
          description:
            cant > 0
              ? `Con ${cant} ${cant === 1 ? "unidad" : "unidades"}.${r.estado === "activo" ? "" : " Falta indicar cuánto te costó."}`
              : "Sin unidades todavía: cárgalas con «Cambiar unidades» o al registrar una compra.",
        });
      }
      setValores({});
      setUnidades("");
      if (!otraVariante) {
        setNombre("");
        setCategoria("");
        setCosto("");
        onCerrar();
      }
    } catch (err) {
      const fallo = err instanceof FalloApi ? err : null;
      toast.error(fallo?.mensaje ?? "No pudimos guardar el producto", { description: fallo?.sugerencia, duration: 12_000 });
    }
  }

  const listo = nombre.trim().length >= 2 && !alta.isPending;

  return (
    <Tarjeta className="mb-5">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          enviar(false);
        }}
        className="space-y-4"
      >
        <div className="flex items-center justify-between">
          <div>
            <p className="marca-titulo text-xl">Nuevo producto</p>
            <p className="text-sm text-texto-suave">Llevaremos por separado las unidades de cada talla y color.</p>
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className="grid size-11 place-items-center rounded-xl text-texto-suave hover:bg-fondo">
            <X className="size-5" />
          </button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2">
            <Campo etiqueta="¿Qué producto es?" requerido>
              <Input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej. Café molido 500 g" minLength={2} maxLength={160} required autoFocus />
            </Campo>
          </div>
          <Campo etiqueta="Categoría" ayuda="Opcional.">
            <Input value={categoria} onChange={(e) => setCategoria(e.target.value)} placeholder="Ej. Bebidas" maxLength={80} />
          </Campo>
          <Campo etiqueta="¿Cuánto te costó? ($)" ayuda="Opcional. Con esto se calcula el precio.">
            <Input type="number" inputMode="decimal" min="0" step="0.01" value={costo} onChange={(e) => setCosto(e.target.value)} placeholder="0.00" />
          </Campo>
          {atributos.isError ? (
            <p className="text-sm text-critico sm:col-span-2">No pudimos cargar las tallas y los colores. Revisa tu conexión.</p>
          ) : (
            (atributos.data ?? []).map((a) => (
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
            ))
          )}
          <Campo etiqueta="¿Cuántas unidades tienes?" ayuda="Opcional. Puedes cargarlas después.">
            <Input type="number" inputMode="numeric" min="0" value={unidades} onChange={(e) => setUnidades(e.target.value)} placeholder="0" />
          </Campo>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-borde pt-3">
          <p className="text-sm text-texto-suave">
            Se llamará: <span className="font-medium text-texto">{vistaPrevia || "—"}</span>
          </p>
          <div className="flex flex-wrap gap-2">
            <Boton type="button" variante="secundario" disabled={!listo} onClick={() => enviar(true)}>
              Guardar y agregar otra talla o color
            </Boton>
            <Boton type="submit" disabled={!listo}>
              {alta.isPending ? "Guardando…" : "Guardar"}
            </Boton>
          </div>
        </div>
      </form>
    </Tarjeta>
  );
}
