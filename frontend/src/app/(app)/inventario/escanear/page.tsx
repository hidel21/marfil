"use client";

import clsx from "clsx";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Barcode,
  CheckCircle2,
  Keyboard,
  Link2,
  Minus,
  PackagePlus,
  Plus,
  Printer,
  RotateCcw,
  ScanLine,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { Dinero } from "@/components/dinero";
import { Escaner, avisarLectura } from "@/components/escaner";
import { Aviso, Boton, Campo, Input, Insignia, Opciones, Tarjeta, Titulo } from "@/components/ui";
import {
  buscarPorCodigo,
  nuevaClave,
  useAltaConCodigo,
  useAsociarCodigo,
  useLotesRecientes,
  useRegistrarEntradas,
  type ProductoEscaneado,
  type RespuestaPorCodigo,
} from "@/hooks/inventario";
import { useSesion } from "@/hooks/sesion";
import { FalloApi, api } from "@/lib/api";
import { contar, fechaHora } from "@/lib/formato";

/**
 * Escanear: sumar mercancía al inventario con la cámara o con una lectora USB.
 *
 * El flujo es el del mostrador: se pasan los productos uno por uno, la lista se arma
 * sola (cada lectura suma una unidad) y al final se confirma todo junto. Nada se
 * guarda hasta «Confirmar entrada», y lo confirmado se guarda entero o no se guarda.
 *
 * La lista vive en el navegador con su clave de envío: si se recarga la página o se
 * cae la red, no se pierde lo escaneado, y reenviar la misma clave nunca suma dos
 * veces (el servidor la reconoce). Mientras un envío está «en duda» (se mandó y no
 * llegó respuesta) la lista no se puede editar: cambiarla y mandarla con otra clave
 * podría contar dos veces lo que sí llegó.
 */

type Modo = "sumar" | "consultar";

type Linea = {
  producto_id: number;
  nombre: string;
  codigo: string;
  stock: number;
  cantidad: number;
};

type Lote = { clave: string; lineas: Linea[]; nota: string; enDuda: boolean };

const CLAVE_LOTE = "hideldev-stock.lote-escaner";

function loteVacio(): Lote {
  return { clave: nuevaClave(), lineas: [], nota: "", enDuda: false };
}

const EVENTO_LOTE = "hideldev-stock:lote";

function parsearLote(crudo: string): Lote {
  try {
    if (crudo) {
      const lote = JSON.parse(crudo) as Lote;
      if (lote.clave && Array.isArray(lote.lineas)) return lote;
    }
  } catch {
    // Un lote ilegible no puede impedir escanear: se empieza uno nuevo.
  }
  return loteVacio();
}

const leerCrudo = () => localStorage.getItem(CLAVE_LOTE) ?? "";

function suscribirLote(aviso: () => void) {
  window.addEventListener("storage", aviso);
  window.addEventListener(EVENTO_LOTE, aviso);
  return () => {
    window.removeEventListener("storage", aviso);
    window.removeEventListener(EVENTO_LOTE, aviso);
  };
}

/**
 * El lote vive en `localStorage` y se lee con `useSyncExternalStore`, como la guía del
 * Inicio: en el HTML exportado no hay `localStorage`, y así tampoco hay un render de
 * más. De paso, dos pestañas abiertas ven la misma lista.
 */
function useLote(): [Lote | null, (cambio: Lote | ((actual: Lote) => Lote)) => void] {
  const crudo = useSyncExternalStore(suscribirLote, leerCrudo, () => null);
  const lote = useMemo(() => (crudo === null ? null : parsearLote(crudo)), [crudo]);
  const fijar = useCallback((cambio: Lote | ((actual: Lote) => Lote)) => {
    const actual = parsearLote(leerCrudo());
    const nuevo = typeof cambio === "function" ? cambio(actual) : cambio;
    localStorage.setItem(CLAVE_LOTE, JSON.stringify(nuevo));
    window.dispatchEvent(new Event(EVENTO_LOTE));
  }, []);
  return [lote, fijar];
}

type Desconocido = { codigo: string; simbologia: string | null };

export default function PaginaEscanear() {
  const { yo } = useSesion();
  const esAdmin = yo?.rol === "admin";
  const [modo, setModo] = useState<Modo>("sumar");
  const modoEfectivo: Modo = esAdmin ? modo : "consultar";

  const [lote, setLote] = useLote();
  const [ultimo, setUltimo] = useState<{ producto: ProductoEscaneado; en: number } | null>(null);
  const [desconocido, setDesconocido] = useState<Desconocido | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [manual, setManual] = useState("");
  const cola = useRef<Promise<void>>(Promise.resolve());
  const cache = useRef(new Map<string, RespuestaPorCodigo>());
  const entradas = useRegistrarEntradas();

  const sumarAlLote = (p: { producto_id: number; nombre: string; stock: number }, codigo: string, cantidad = 1) => {
    setLote((l) => {
      if (l.enDuda) return l;
      const existe = l.lineas.find((x) => x.producto_id === p.producto_id);
      const lineas = existe
        ? l.lineas.map((x) => (x.producto_id === p.producto_id ? { ...x, cantidad: x.cantidad + cantidad } : x))
        : [{ producto_id: p.producto_id, nombre: p.nombre, codigo, stock: p.stock, cantidad }, ...l.lineas];
      return { ...l, lineas };
    });
  };

  const procesar = (codigoCrudo: string, simbologia: string | null) => {
      const codigo = codigoCrudo.trim();
      if (!codigo) return;
      // En fila: dos lecturas seguidas no se pisan y la lista queda en el orden real.
      cola.current = cola.current.then(async () => {
        setBuscando(true);
        try {
          let r = cache.current.get(codigo);
          if (!r) {
            r = await buscarPorCodigo(codigo, simbologia);
            if (r.encontrado) cache.current.set(codigo, r);
          }
          if (r.encontrado && r.producto) {
            avisarLectura(true);
            setDesconocido(null);
            setUltimo({ producto: r.producto, en: Date.now() });
            if (modoEfectivo === "sumar") {
              // Del almacenamiento y no del render: la lectura pudo quedar en fila.
              if (parsearLote(leerCrudo()).enDuda) {
                toast.warning("Hay un envío pendiente: reintenta o descártalo antes de seguir escaneando.");
              } else {
                sumarAlLote(r.producto, r.codigo);
                toast.success(`+1 ${r.producto.nombre}`, { duration: 1400 });
              }
            }
          } else {
            avisarLectura(false);
            setUltimo(null);
            setDesconocido({ codigo: r.codigo, simbologia });
          }
        } catch (e) {
          avisarLectura(false);
          toast.error(e instanceof FalloApi ? e.mensaje : "No pudimos buscar ese código. Revisa la conexión.");
        } finally {
          setBuscando(false);
        }
      });
  };

  const confirmar = async () => {
    if (!lote || lote.lineas.length === 0) return;
    const claveEnviada = lote.clave;
    setLote({ ...lote, enDuda: true });
    try {
      const r = await entradas.mutateAsync({
        clave: lote.clave,
        lineas: lote.lineas.map((l) => ({ producto_id: l.producto_id, cantidad: l.cantidad })),
        nota: lote.nota.trim() || null,
      });
      cache.current.clear();
      // Solo se vacía si sigue siendo ESTE envío: otra pestaña pudo confirmarlo primero
      // y empezar una lista nueva, que una respuesta tardía no puede borrar.
      setLote((l) => (l.clave === claveEnviada ? loteVacio() : l));
      setUltimo(null);
      toast.success(`Listo: ${contar(r.unidades, "unidad", "unidades")} sumadas al inventario.`, {
        description: r.repetido ? "Ese envío ya se había guardado: no se sumó dos veces." : undefined,
      });
    } catch (e) {
      if (e instanceof FalloApi && e.estado < 500 && e.estado !== 401) {
        // El servidor respondió y no guardó nada: se puede corregir la lista.
        setLote((l) => (l.clave === claveEnviada ? { ...l, enDuda: false } : l));
        toast.error(e.mensaje, { description: e.sugerencia });
      } else {
        toast.error("No llegó la respuesta. Reintenta: no se va a sumar dos veces.");
      }
    }
  };

  // Vaciar pide un segundo toque en vez de un diálogo del navegador: en el teléfono
  // el diálogo tapa la cámara y es fácil aceptarlo sin leer.
  const [confirmarVaciar, setConfirmarVaciar] = useState(false);
  useEffect(() => {
    if (!confirmarVaciar) return;
    const t = window.setTimeout(() => setConfirmarVaciar(false), 4000);
    return () => window.clearTimeout(t);
  }, [confirmarVaciar]);
  const descartar = () => {
    if (!lote) return;
    if (lote.lineas.length && !confirmarVaciar) {
      setConfirmarVaciar(true);
      return;
    }
    setConfirmarVaciar(false);
    setLote(loteVacio());
  };

  const totalUnidades = lote?.lineas.reduce((s, l) => s + l.cantidad, 0) ?? 0;

  return (
    <>
      <Titulo
        detalle="Pasa los productos por la cámara o por la lectora: la lista se arma sola."
        accion={
          <Link href="/inventario/etiquetas" className="hidden min-h-11 sm:inline-flex items-center gap-2 rounded-xl border border-borde bg-superficie px-4 text-sm font-semibold hover:bg-marca-suave">
            <Printer className="size-4" />
            Imprimir etiquetas
          </Link>
        }
      >
        Escanear productos
      </Titulo>

      {esAdmin && (
        <div className="mb-4 max-w-xl">
          <Opciones<Modo>
            valor={modo}
            onCambiar={setModo}
            fijas
            opciones={[
              { valor: "sumar", etiqueta: "Sumar al inventario", detalle: "Llegó mercancía" },
              { valor: "consultar", etiqueta: "Consultar", detalle: "Precio y existencias" },
            ]}
          />
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          <Escaner onCodigo={(c, f) => procesar(c, f)} pausado={Boolean(desconocido)} />

          <Tarjeta>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                procesar(manual, null);
                setManual("");
              }}
              className="flex gap-2"
            >
              <label className="relative block flex-1">
                <Keyboard className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-texto-suave" />
                <Input
                  value={manual}
                  onChange={(e) => setManual(e.target.value)}
                  placeholder="Código o lectora USB"
                  className="fuente-mono pl-10"
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  enterKeyHint="search"
                  aria-label="Código"
                />
              </label>
              <Boton type="submit" disabled={!manual.trim() || buscando} aria-label="Buscar código">
                <Search className="size-4" />
                <span className="hidden sm:inline">Buscar</span>
              </Boton>
            </form>
            <p className="mt-2 text-xs text-texto-suave">
              Las lectoras USB o Bluetooth funcionan como un teclado: haz clic en este campo y escanea. Leen
              QR, EAN-13, UPC, Code 128 y más.
            </p>
          </Tarjeta>
        </div>

        <div className="space-y-4">
          {desconocido && (
            <CodigoDesconocido
              codigo={desconocido.codigo}
              simbologia={desconocido.simbologia}
              puedeCrear={esAdmin}
              modo={modoEfectivo}
              onCerrar={() => setDesconocido(null)}
              onAsociado={(p) => {
                cache.current.delete(desconocido.codigo);
                setDesconocido(null);
                if (modoEfectivo === "sumar") {
                  sumarAlLote(p, desconocido.codigo);
                  toast.success(`Código asignado. +1 ${p.nombre}`);
                } else {
                  toast.success(`Código asignado a ${p.nombre}.`);
                }
              }}
              onCreado={() => {
                cache.current.delete(desconocido.codigo);
                setDesconocido(null);
              }}
            />
          )}

          {ultimo && <UltimoLeido producto={ultimo.producto} veCostos={Boolean(yo?.ve_costos)} />}

          {modoEfectivo === "sumar" && lote && (
            <Tarjeta>
              <div className="mb-3 flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-semibold">Entrada de mercancía</h2>
                  <p className="text-sm text-texto-suave">
                    {lote.lineas.length
                      ? `${contar(lote.lineas.length, "producto")} · ${contar(totalUnidades, "unidad", "unidades")}`
                      : "Todavía no escaneaste nada."}
                  </p>
                </div>
                {lote.lineas.length > 0 && !lote.enDuda && (
                  <button
                    onClick={descartar}
                    className={clsx(
                      "inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3 text-sm",
                      confirmarVaciar ? "bg-critico-suave font-semibold text-critico" : "text-texto-suave hover:bg-fondo",
                    )}
                  >
                    <RotateCcw className="size-4" />
                    {confirmarVaciar ? "¿Seguro? Toca otra vez" : "Vaciar"}
                  </button>
                )}
              </div>

              {lote.enDuda && !entradas.isPending && (
                <div className="mb-3">
                  <Aviso tono="ambar" titulo="El último envío no confirmó si llegó.">
                    Reintenta: si ya se había guardado, el sistema lo reconoce y no suma dos veces.
                  </Aviso>
                </div>
              )}

              {lote.lineas.length === 0 ? (
                <div className="grid place-items-center rounded-xl border border-dashed border-borde px-4 py-10 text-center">
                  <ScanLine className="mb-2 size-8 text-marca" />
                  <p className="font-medium">Escanea el primer producto</p>
                  <p className="mt-1 max-w-xs text-sm text-texto-suave">
                    Cada lectura suma una unidad. Para contar varias iguales, pásalas una por una o ajusta la cantidad aquí.
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-borde">
                  {lote.lineas.map((l) => (
                    <li key={l.producto_id} className="flex items-center gap-3 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{l.nombre}</p>
                        <p className="text-xs text-texto-suave">
                          <span className="fuente-mono">{l.codigo}</span> · hay {l.stock} → quedarán{" "}
                          <strong className="text-texto">{l.stock + l.cantidad}</strong>
                        </p>
                      </div>
                      <Cantidad
                        valor={l.cantidad}
                        deshabilitado={lote.enDuda}
                        onCambiar={(n) =>
                          setLote((x) => ({ ...x, lineas: x.lineas.map((y) => (y.producto_id === l.producto_id ? { ...y, cantidad: n } : y)) }))
                        }
                      />
                      <button
                        disabled={lote.enDuda}
                        onClick={() => setLote((x) => ({ ...x, lineas: x.lineas.filter((y) => y.producto_id !== l.producto_id) }))}
                        className="grid size-9 place-items-center rounded-lg text-texto-suave hover:bg-critico-suave hover:text-critico disabled:opacity-40"
                        aria-label={`Quitar ${l.nombre}`}
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              {lote.lineas.length > 0 && (
                <div className="mt-3 space-y-3 border-t border-borde pt-3">
                  <Input
                    value={lote.nota}
                    disabled={lote.enDuda}
                    onChange={(e) => setLote({ ...lote, nota: e.target.value })}
                    placeholder="Nota opcional (p. ej. «Pedido del proveedor, factura 123»)"
                    maxLength={300}
                  />
                  <div className="flex flex-wrap gap-2">
                    <Boton className="flex-1" onClick={() => void confirmar()} disabled={entradas.isPending}>
                      <CheckCircle2 className="size-4" />
                      {entradas.isPending
                        ? "Guardando…"
                        : lote.enDuda
                          ? "Reintentar envío"
                          : `Confirmar entrada (${contar(totalUnidades, "unidad", "unidades")})`}
                    </Boton>
                    {lote.enDuda && !entradas.isPending && (
                      <Boton variante="secundario" onClick={descartar}>
                        {confirmarVaciar ? "¿Seguro? Toca otra vez" : "Descartar"}
                      </Boton>
                    )}
                  </div>
                </div>
              )}
            </Tarjeta>
          )}

          {modoEfectivo === "consultar" && !ultimo && !desconocido && (
            <Tarjeta>
              <div className="grid place-items-center px-4 py-10 text-center">
                <Barcode className="mb-2 size-8 text-marca" />
                <p className="font-medium">Escanea un producto para ver su precio y cuántos quedan</p>
                <p className="mt-1 text-sm text-texto-suave">No se cambia nada del inventario.</p>
              </div>
            </Tarjeta>
          )}

          {esAdmin && <LotesRecientes />}
        </div>
      </div>
    </>
  );
}

function Cantidad({ valor, onCambiar, deshabilitado }: { valor: number; onCambiar: (n: number) => void; deshabilitado?: boolean }) {
  const boton = "grid size-9 place-items-center rounded-lg border border-borde bg-white hover:bg-fondo disabled:opacity-40";
  return (
    <div className="flex items-center gap-1">
      <button className={boton} disabled={deshabilitado || valor <= 1} onClick={() => onCambiar(valor - 1)} aria-label="Una menos">
        <Minus className="size-4" />
      </button>
      <input
        type="number"
        inputMode="numeric"
        min={1}
        max={10000}
        disabled={deshabilitado}
        value={valor}
        onChange={(e) => {
          const n = Math.trunc(Number(e.target.value));
          if (Number.isFinite(n) && n >= 1 && n <= 10000) onCambiar(n);
        }}
        className="tabular h-9 w-14 rounded-lg border border-borde bg-white text-center text-sm font-semibold"
        aria-label="Cantidad"
      />
      <button className={boton} disabled={deshabilitado || valor >= 10000} onClick={() => onCambiar(valor + 1)} aria-label="Una más">
        <Plus className="size-4" />
      </button>
    </div>
  );
}

function UltimoLeido({ producto: p, veCostos }: { producto: ProductoEscaneado; veCostos: boolean }) {
  const bajo = p.stock <= p.stock_minimo;
  return (
    <Tarjeta className="border-marca/30">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-texto-suave">Último leído</p>
          <h2 className="mt-0.5 text-lg font-semibold leading-tight">{p.nombre}</h2>
          <p className="mt-0.5 text-sm text-texto-suave">
            {p.linea ?? "Sin categoría"} · <span className="fuente-mono">{p.codigo_leido}</span>
          </p>
        </div>
        <Insignia tono={bajo ? "critico" : "ok"}>{bajo ? "Stock bajo" : "Disponible"}</Insignia>
      </div>
      <dl className="mt-4 grid grid-cols-3 gap-3 text-center">
        <div className="rounded-xl bg-fondo p-3">
          <dt className="text-xs text-texto-suave">Existencias</dt>
          <dd className="tabular text-xl font-semibold">{p.stock}</dd>
        </div>
        <div className="rounded-xl bg-fondo p-3">
          <dt className="text-xs text-texto-suave">Precio</dt>
          <dd className="text-xl font-semibold">
            <Dinero valor={p.precio_divisa_usd} />
          </dd>
        </div>
        <div className="rounded-xl bg-fondo p-3">
          <dt className="text-xs text-texto-suave">{veCostos ? "Costo" : "Mínimo"}</dt>
          <dd className="text-xl font-semibold">{veCostos ? <Dinero valor={p.costo_usd ?? null} /> : p.stock_minimo}</dd>
        </div>
      </dl>
    </Tarjeta>
  );
}

function CodigoDesconocido({
  codigo,
  simbologia,
  puedeCrear,
  modo,
  onCerrar,
  onAsociado,
  onCreado,
}: {
  codigo: string;
  simbologia: string | null;
  puedeCrear: boolean;
  modo: Modo;
  onCerrar: () => void;
  onAsociado: (p: { producto_id: number; nombre: string; stock: number }) => void;
  onCreado: () => void;
}) {
  const [vista, setVista] = useState<"crear" | "asociar">("crear");
  return (
    <Tarjeta className="border-ambar/40">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-ambar">Código nuevo</p>
          <h2 className="mt-0.5 font-semibold">Este código todavía no está registrado</h2>
          <p className="fuente-mono mt-1 break-all text-sm text-texto-suave">{codigo}</p>
        </div>
        <button onClick={onCerrar} className="grid size-9 shrink-0 place-items-center rounded-lg hover:bg-fondo" aria-label="Cerrar y seguir escaneando">
          <X className="size-4" />
        </button>
      </div>

      {!puedeCrear ? (
        <p className="text-sm text-texto-suave">Pídele al administrador que lo registre.</p>
      ) : (
        <>
          <div className="mb-3 grid grid-cols-2 gap-2 rounded-xl bg-fondo p-1">
            {(
              [
                ["crear", "Crear producto", PackagePlus],
                ["asociar", "Es uno que ya tengo", Link2],
              ] as const
            ).map(([v, etiqueta, Icono]) => (
              <button
                key={v}
                onClick={() => setVista(v)}
                className={clsx(
                  "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg text-sm font-medium",
                  vista === v ? "bg-superficie text-marca shadow-sm" : "text-texto-suave",
                )}
              >
                <Icono className="size-4" />
                {etiqueta}
              </button>
            ))}
          </div>
          {vista === "crear" ? (
            <FormularioAlta codigo={codigo} simbologia={simbologia} modo={modo} onCreado={onCreado} />
          ) : (
            <AsociarExistente codigo={codigo} simbologia={simbologia} onAsociado={onAsociado} />
          )}
        </>
      )}
    </Tarjeta>
  );
}

function FormularioAlta({
  codigo,
  simbologia,
  modo,
  onCreado,
}: {
  codigo: string;
  simbologia: string | null;
  modo: Modo;
  onCreado: () => void;
}) {
  const alta = useAltaConCodigo();
  // La clave se fija al abrir el formulario: un doble clic o un reintento no crea dos.
  const [clave] = useState(nuevaClave);
  const [nombre, setNombre] = useState("");
  const [linea, setLinea] = useState("");
  const [costo, setCosto] = useState("");
  const [unidades, setUnidades] = useState(modo === "sumar" ? "1" : "0");
  const [minimo, setMinimo] = useState("");
  const categorias = useQuery({
    queryKey: ["productos", "categorias"],
    queryFn: async () => {
      const filas = await api.get<{ linea: string | null }[]>("/productos", { limite: 500 });
      return [...new Set(filas.map((f) => f.linea).filter((x): x is string => Boolean(x)))].sort();
    },
    staleTime: 5 * 60_000,
  });

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const r = await alta.mutateAsync({
        clave,
        codigo,
        simbologia,
        nombre: nombre.trim(),
        linea: linea.trim() || null,
        costo_usd: costo.trim() ? costo.replace(",", ".") : null,
        unidades: Number(unidades) || 0,
        stock_minimo: minimo.trim() ? Number(minimo) : null,
      });
      avisarLectura(true);
      toast.success(`«${r.nombre}» creado con ${contar(r.stock, "unidad", "unidades")}.`, {
        description: r.estado === "borrador_por_revisar" ? "Sin costo: queda en revisión hasta que lo cargues." : undefined,
      });
      onCreado();
    } catch (err) {
      toast.error(err instanceof FalloApi ? err.mensaje : "No se pudo crear el producto.", {
        description: err instanceof FalloApi ? err.sugerencia : undefined,
      });
    }
  };

  return (
    <form onSubmit={(e) => void guardar(e)} className="space-y-3">
      <Campo etiqueta="Nombre del producto" requerido>
        <Input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej.: Café molido 500 g" autoFocus minLength={2} maxLength={160} required />
      </Campo>
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo etiqueta="Categoría">
          <Input value={linea} onChange={(e) => setLinea(e.target.value)} list="categorias-escaner" placeholder="Ej.: Bebidas" maxLength={80} />
          <datalist id="categorias-escaner">
            {(categorias.data ?? []).map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </Campo>
        <Campo etiqueta="Costo por unidad (USD)" ayuda="Con el costo, el precio se calcula solo.">
          <Input value={costo} onChange={(e) => setCosto(e.target.value)} inputMode="decimal" placeholder="0.00" pattern="^\d{1,10}([.,]\d{1,2})?$" />
        </Campo>
        <Campo etiqueta="Unidades que entran ahora">
          <Input value={unidades} onChange={(e) => setUnidades(e.target.value)} type="number" min={0} max={10000} inputMode="numeric" />
        </Campo>
        <Campo etiqueta="Avisarme cuando queden" ayuda="Stock mínimo (opcional).">
          <Input value={minimo} onChange={(e) => setMinimo(e.target.value)} type="number" min={0} inputMode="numeric" placeholder="0" />
        </Campo>
      </div>
      <Boton type="submit" className="w-full" disabled={alta.isPending || nombre.trim().length < 2}>
        <PackagePlus className="size-4" />
        {alta.isPending ? "Creando…" : "Crear producto"}
      </Boton>
    </form>
  );
}

function AsociarExistente({
  codigo,
  simbologia,
  onAsociado,
}: {
  codigo: string;
  simbologia: string | null;
  onAsociado: (p: { producto_id: number; nombre: string; stock: number }) => void;
}) {
  const [q, setQ] = useState("");
  const asociar = useAsociarCodigo();
  const resultados = useQuery({
    queryKey: ["productos", "lista", "asociar", q],
    queryFn: () => api.get<{ producto_id: number; nombre: string; stock: number; linea: string | null }[]>("/productos", { q: q.trim(), limite: 8 }),
    enabled: q.trim().length >= 2,
    staleTime: 30_000,
  });

  return (
    <div className="space-y-2">
      <label className="relative block">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-texto-suave" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Busca el producto por nombre" className="pl-10" autoFocus />
      </label>
      {q.trim().length >= 2 && (
        <ul className="max-h-64 divide-y divide-borde overflow-y-auto rounded-xl border border-borde">
          {(resultados.data ?? []).map((p) => (
            <li key={p.producto_id}>
              <button
                disabled={asociar.isPending}
                onClick={async () => {
                  try {
                    await asociar.mutateAsync({ producto_id: p.producto_id, codigo, simbologia });
                    onAsociado(p);
                  } catch (err) {
                    toast.error(err instanceof FalloApi ? err.mensaje : "No se pudo asignar el código.");
                  }
                }}
                className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-marca-suave"
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{p.nombre}</span>
                  <span className="text-xs text-texto-suave">{p.linea ?? "Sin categoría"} · hay {p.stock}</span>
                </span>
                <Link2 className="size-4 shrink-0 text-marca" />
              </button>
            </li>
          ))}
          {resultados.data?.length === 0 && <li className="px-3 py-3 text-sm text-texto-suave">No hay productos con ese nombre.</li>}
        </ul>
      )}
    </div>
  );
}

function LotesRecientes() {
  const lotes = useLotesRecientes();
  if (!lotes.data?.length) return null;
  return (
    <Tarjeta>
      <h2 className="mb-2 font-semibold">Últimas entradas</h2>
      <ul className="divide-y divide-borde text-sm">
        {lotes.data.slice(0, 6).map((l) => (
          <li key={l.id} className="flex items-center justify-between gap-3 py-2">
            <span className="min-w-0">
              <span className="block truncate font-medium">
                {l.tipo === "alta" ? `Nuevo: ${l.producto_creado ?? "producto"}` : contar(l.productos, "producto")}
                {l.nota ? ` · ${l.nota}` : ""}
              </span>
              <span className="text-xs text-texto-suave">
                {fechaHora(l.created_at)} · {l.usuario}
              </span>
            </span>
            <Insignia tono="ok">+{l.unidades}</Insignia>
          </li>
        ))}
      </ul>
    </Tarjeta>
  );
}
