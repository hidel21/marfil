/**
 * Maquetas animadas de cada pantalla de Cuadra para el sitio.
 *
 * Están hechas con HTML y CSS, no con capturas: se ven nítidas en cualquier pantalla,
 * pesan casi nada y se pueden animar. Los datos son de ejemplo, como los de la demo.
 */

import clsx from "clsx";
import { Check, MessageCircle, ScanLine, TrendingUp } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";

/** Barras de un código de barras decorativo, siempre las mismas para un mismo texto. */
function anchosBarras(semilla: string, cantidad = 38): number[] {
  let h = 0;
  for (const c of semilla) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return Array.from({ length: cantidad }, () => {
    h = (h * 1103515245 + 12345) >>> 0;
    return 1 + (h % 3);
  });
}

export function CodigoBarras({ texto, className }: { texto: string; className?: string }) {
  const anchos = anchosBarras(texto);
  // Posición de cada barra = suma de los anchos anteriores.
  const inicios = anchos.reduce<number[]>((acc, w, i) => [...acc, i === 0 ? 0 : acc[i - 1]! + anchos[i - 1]!], []);
  const total = anchos.reduce((a, w) => a + w, 0);
  const barras = anchos.map((w, i) =>
    i % 2 === 0 ? <rect key={i} x={inicios[i]} y={0} width={w} height={40} /> : null,
  );
  return (
    <svg viewBox={`0 0 ${total} 40`} preserveAspectRatio="none" className={className} aria-hidden fill="currentColor">
      {barras}
    </svg>
  );
}

/** Un QR decorativo (no se puede escanear): solo para ilustrar las etiquetas. */
export function QrDecorativo({ semilla, className }: { semilla: string; className?: string }) {
  const n = 21;
  let h = 7;
  for (const c of semilla) h = (h * 33 + c.charCodeAt(0)) >>> 0;
  const celdas: ReactNode[] = [];
  const esOjo = (x: number, y: number) =>
    (x < 7 && y < 7) || (x >= n - 7 && y < 7) || (x < 7 && y >= n - 7);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      if (esOjo(x, y)) continue;
      h = (h * 1103515245 + 12345) >>> 0;
      if (h % 2) celdas.push(<rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} />);
    }
  const ojo = (ox: number, oy: number) => (
    <g key={`o${ox}${oy}`}>
      <rect x={ox} y={oy} width={7} height={7} />
      <rect x={ox + 1} y={oy + 1} width={5} height={5} fill="#fff" />
      <rect x={ox + 2} y={oy + 2} width={3} height={3} />
    </g>
  );
  return (
    <svg viewBox={`0 0 ${n} ${n}`} className={className} aria-hidden fill="currentColor" shapeRendering="crispEdges">
      {celdas}
      {ojo(0, 0)}
      {ojo(n - 7, 0)}
      {ojo(0, n - 7)}
    </svg>
  );
}

function Ventana({ titulo, children, className }: { titulo: string; children: ReactNode; className?: string }) {
  return (
    <div className={clsx("overflow-hidden rounded-3xl border border-borde bg-[#fbfbf9] shadow-sm", className)}>
      <div className="flex items-center gap-2 border-b border-borde bg-white px-4 py-3">
        <span className="size-2.5 rounded-full bg-[#ff5f57]" />
        <span className="size-2.5 rounded-full bg-[#febc2e]" />
        <span className="size-2.5 rounded-full bg-[#28c840]" />
        <span className="ml-2 truncate text-xs font-medium text-texto-suave">{titulo}</span>
      </div>
      <div className="p-4 sm:p-5">{children}</div>
    </div>
  );
}

const retraso = (ms: number): CSSProperties => ({ animationDelay: `${ms}ms` });

const ESCANEADOS = [
  { nombre: "Café molido 500 g", codigo: "7591234500017", cantidad: 3 },
  { nombre: "Franela básica M negra", codigo: "HS-000123", cantidad: 2 },
  { nombre: "Jabón de avena", codigo: "7590011223344", cantidad: 5 },
];

/** El teléfono del héroe: la cámara lee y la lista se llena sola, en bucle. */
export function TelefonoEscaner() {
  return (
    <div className="relative mx-auto w-[17.5rem] sm:w-[19rem]">
      <div className="absolute -inset-10 rounded-full bg-[radial-gradient(circle,rgb(139_92_246/0.35),transparent_65%)] blur-2xl" />
      <div className="sitio-flotar relative rounded-[2.8rem] border border-white/15 bg-[#0b0c10] p-3 shadow-[0_40px_100px_-30px_rgb(0_0_0/0.8)]">
        <div className="absolute left-1/2 top-3 z-10 h-6 w-24 -translate-x-1/2 rounded-full bg-black" />
        <div className="overflow-hidden rounded-[2.2rem] bg-[#f5f5f2]">
          <div className="flex items-center justify-between bg-[#16171d] px-5 pb-3 pt-9 text-white">
            <span className="text-sm font-semibold">Escanear productos</span>
            <ScanLine className="size-4 text-[#2dd4bf]" aria-hidden />
          </div>
          <div className="relative mx-4 mt-4 h-40 overflow-hidden rounded-2xl bg-[#1d1f27]">
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_40%,#3a3d4a,#1d1f27_70%)]" />
            <div className="absolute left-1/2 top-1/2 w-40 -translate-x-1/2 -translate-y-1/2 rotate-[-4deg] rounded-lg bg-white p-2 shadow-xl">
              <CodigoBarras texto="cuadra-hero" className="h-12 w-full text-[#16171d]" />
              <p className="mt-1 text-center font-mono text-[9px] tracking-[0.2em] text-[#16171d]">7591234500017</p>
            </div>
            {[
              "left-3 top-3 border-l-2 border-t-2",
              "right-3 top-3 border-r-2 border-t-2",
              "bottom-3 left-3 border-b-2 border-l-2",
              "bottom-3 right-3 border-b-2 border-r-2",
            ].map((c) => (
              <span key={c} className={clsx("absolute size-6 rounded-sm border-[#2dd4bf]", c)} />
            ))}
            <div className="sitio-laser" />
          </div>
          <div className="space-y-2 px-4 py-4">
            {ESCANEADOS.map((p, i) => (
              <div
                key={p.codigo}
                className="sitio-fila flex items-center gap-3 rounded-xl border border-borde bg-white px-3 py-2"
                style={retraso(i * 1400)}
              >
                <span className="grid size-8 place-items-center rounded-lg bg-[#e6f4f2] text-[#0f766e]">
                  <Check className="size-4" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-semibold text-texto">{p.nombre}</span>
                  <span className="block font-mono text-[10px] text-texto-suave">{p.codigo}</span>
                </span>
                <span className="rounded-full bg-marca px-2 py-0.5 text-xs font-bold text-white">+{p.cantidad}</span>
              </div>
            ))}
            <div className="rounded-xl bg-marca py-2.5 text-center text-xs font-semibold text-white">Sumar 10 unidades al inventario</div>
          </div>
        </div>
      </div>

      <div className="sitio-flotar-lento absolute -left-36 top-16 hidden rounded-2xl border border-white/10 bg-white/95 px-4 py-3 shadow-2xl sm:block" style={retraso(800)}>
        <p className="text-[11px] font-medium text-texto-suave">Venta registrada</p>
        <p className="text-lg font-bold text-texto">$24,00</p>
      </div>
      <div className="sitio-flotar-lento absolute -right-40 top-40 hidden items-center gap-2 rounded-2xl border border-white/10 bg-white/95 px-4 py-3 shadow-2xl sm:flex" style={retraso(2000)}>
        <span className="relative grid size-8 place-items-center rounded-full bg-[#25d366] text-white">
          <MessageCircle className="size-4" aria-hidden />
        </span>
        <span>
          <span className="block text-[11px] font-medium text-texto-suave">Recordatorio listo</span>
          <span className="block text-sm font-semibold text-texto">por WhatsApp</span>
        </span>
      </div>
      <div className="sitio-flotar absolute -left-40 bottom-24 hidden items-center gap-2 rounded-2xl border border-white/10 bg-white/95 px-4 py-3 shadow-2xl sm:flex" style={retraso(1200)}>
        <span className="relative grid size-8 place-items-center rounded-full bg-[#e7f5ee] text-[#1f7a4d]">
          <Check className="size-4" aria-hidden />
        </span>
        <span className="text-sm font-semibold text-texto">La caja cuadra</span>
      </div>
    </div>
  );
}

export function MaquetaEscaner() {
  return (
    <Ventana titulo="Escanear productos">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="relative h-44 overflow-hidden rounded-2xl bg-[#1d1f27]">
          <div className="absolute left-1/2 top-1/2 w-36 -translate-x-1/2 -translate-y-1/2 rounded-lg bg-white p-2">
            <CodigoBarras texto="maqueta-escaner" className="h-10 w-full text-[#16171d]" />
          </div>
          <div className="sitio-laser" />
          <span className="absolute bottom-2 left-2 rounded-full bg-black/50 px-2 py-0.5 text-[10px] text-white">Cámara trasera</span>
        </div>
        <div className="space-y-2">
          {ESCANEADOS.map((p, i) => (
            <div key={p.codigo} className="sitio-aparecer flex items-center justify-between rounded-xl border border-borde bg-white px-3 py-2" style={retraso(300 + i * 350)}>
              <span className="min-w-0">
                <span className="block truncate text-xs font-semibold">{p.nombre}</span>
                <span className="font-mono text-[10px] text-texto-suave">{p.codigo}</span>
              </span>
              <span className="text-sm font-bold text-marca">×{p.cantidad}</span>
            </div>
          ))}
          <div className="sitio-aparecer rounded-xl border border-dashed border-ambar/40 bg-ambar-suave px-3 py-2 text-[11px] text-ambar" style={retraso(1500)}>
            Código nuevo: <strong>crear el producto</strong> con el código ya cargado
          </div>
        </div>
      </div>
    </Ventana>
  );
}

export function MaquetaVenta() {
  return (
    <Ventana titulo="Nueva venta">
      <div className="space-y-3">
        <div className="sitio-aparecer rounded-2xl border border-borde bg-white p-3" style={retraso(100)}>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-texto-suave">¿Quién compra?</p>
          <p className="mt-1 text-sm font-semibold">María Fernández</p>
        </div>
        <div className="sitio-aparecer rounded-2xl border border-borde bg-white p-3" style={retraso(350)}>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-texto-suave">¿Qué se lleva?</p>
          <div className="mt-2 space-y-1.5 text-sm">
            <div className="flex justify-between"><span>2 × Franela básica M</span><span className="font-semibold">$16,00</span></div>
            <div className="flex justify-between"><span>1 × Gorra bordada</span><span className="font-semibold">$8,00</span></div>
          </div>
        </div>
        <div className="sitio-aparecer rounded-2xl border border-borde bg-white p-3" style={retraso(600)}>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-texto-suave">¿Cómo te paga?</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <span className="rounded-full border border-borde px-3 py-1 text-xs">Contado</span>
            <span className="rounded-full bg-marca px-3 py-1 text-xs font-semibold text-white">A crédito · 2 cuotas</span>
          </div>
        </div>
        <div className="sitio-aparecer flex items-center justify-between rounded-2xl bg-[#16171d] px-4 py-3 text-white" style={retraso(850)}>
          <span className="text-sm text-white/70">Total</span>
          <span className="text-xl font-bold">$24,00</span>
        </div>
      </div>
    </Ventana>
  );
}

export function MaquetaCobranza() {
  const deudas = [
    { nombre: "Luis Rodríguez", monto: "$45,00", estado: "Vencido hace 6 días", tono: "critico" },
    { nombre: "Ana Torres", monto: "$18,50", estado: "Vence el viernes", tono: "ambar" },
    { nombre: "Carmen Díaz", monto: "$32,00", estado: "Abonó $10,00", tono: "ok" },
  ] as const;
  const tonos = { critico: "bg-critico-suave text-critico", ambar: "bg-ambar-suave text-ambar", ok: "bg-ok-suave text-ok" };
  return (
    <Ventana titulo="Por cobrar">
      <div className="space-y-2">
        {deudas.map((d, i) => (
          <div key={d.nombre} className="sitio-aparecer flex items-center gap-3 rounded-xl border border-borde bg-white px-3 py-2.5" style={retraso(150 + i * 250)}>
            <span className="grid size-9 place-items-center rounded-full bg-marca-suave text-sm font-bold text-marca">{d.nombre[0]}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{d.nombre}</span>
              <span className={clsx("mt-0.5 inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold", tonos[d.tono])}>{d.estado}</span>
            </span>
            <span className="text-sm font-bold">{d.monto}</span>
          </div>
        ))}
        <div className="sitio-aparecer mt-3 rounded-2xl bg-[#e7fbe9] p-3" style={retraso(1000)}>
          <p className="flex items-center gap-1.5 text-[11px] font-semibold text-[#128c7e]">
            <MessageCircle className="size-3.5" aria-hidden /> Mensaje listo para WhatsApp
          </p>
          <p className="sitio-escribir mt-1.5 text-xs text-[#1f2c34]" style={retraso(1300)}>
            Hola Luis, te recordamos tu saldo de $45,00…
          </p>
        </div>
      </div>
    </Ventana>
  );
}

export function MaquetaCaja() {
  const filas = [
    { canal: "Efectivo", entra: "$120,00", sale: "$15,00" },
    { canal: "Transferencia", entra: "$86,50", sale: "$0,00" },
    { canal: "Pago móvil", entra: "$54,00", sale: "$20,00" },
  ];
  return (
    <Ventana titulo="Caja del día">
      <div className="grid grid-cols-2 gap-3">
        <div className="sitio-aparecer rounded-2xl bg-ok-suave p-3" style={retraso(100)}>
          <p className="text-[11px] font-semibold text-ok">Entró hoy</p>
          <p className="text-xl font-bold text-texto">$260,50</p>
        </div>
        <div className="sitio-aparecer rounded-2xl bg-critico-suave p-3" style={retraso(250)}>
          <p className="text-[11px] font-semibold text-critico">Salió hoy</p>
          <p className="text-xl font-bold text-texto">$35,00</p>
        </div>
      </div>
      <div className="mt-3 overflow-hidden rounded-2xl border border-borde bg-white">
        {filas.map((f, i) => (
          <div key={f.canal} className="sitio-aparecer grid grid-cols-3 border-b border-borde px-3 py-2 text-xs last:border-0" style={retraso(400 + i * 200)}>
            <span className="font-semibold">{f.canal}</span>
            <span className="text-right text-ok">+{f.entra}</span>
            <span className="text-right text-critico">−{f.sale}</span>
          </div>
        ))}
      </div>
      <div className="sitio-aparecer mt-3 flex items-center justify-center gap-2 rounded-2xl bg-[#16171d] py-3 text-sm font-semibold text-white" style={retraso(1100)}>
        <span className="sitio-pulso relative grid size-5 place-items-center rounded-full bg-[#2dd4bf] text-[#16171d]">
          <Check className="relative z-10 size-3" aria-hidden />
        </span>
        Todo cuadra: $225,50 en caja
      </div>
    </Ventana>
  );
}

export function MaquetaProductos() {
  const productos = [
    { nombre: "Franela básica", variantes: ["S", "M", "L"], stock: 34, max: 40 },
    { nombre: "Gorra bordada", variantes: ["Negra", "Azul"], stock: 12, max: 40 },
    { nombre: "Jabón de avena", variantes: [], stock: 3, max: 40, bajo: true },
  ];
  return (
    <Ventana titulo="Productos">
      <div className="space-y-2.5">
        {productos.map((p, i) => (
          <div key={p.nombre} className="sitio-aparecer rounded-xl border border-borde bg-white px-3 py-2.5" style={retraso(150 + i * 250)}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold">{p.nombre}</span>
              {p.bajo ? (
                <span className="rounded-full bg-critico-suave px-2 py-0.5 text-[10px] font-semibold text-critico">Stock bajo</span>
              ) : (
                <span className="text-xs text-texto-suave">{p.stock} uds.</span>
              )}
            </div>
            {p.variantes.length > 0 && (
              <div className="mt-1.5 flex gap-1">
                {p.variantes.map((v) => (
                  <span key={v} className="rounded-md bg-fondo px-1.5 py-0.5 text-[10px] font-medium text-texto-suave">{v}</span>
                ))}
              </div>
            )}
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-fondo">
              <div
                className={clsx("sitio-progreso h-full rounded-full", p.bajo ? "bg-critico" : "bg-gradient-to-r from-[#8b5cf6] to-[#2dd4bf]")}
                style={{ width: `${(p.stock / p.max) * 100}%`, animationDuration: "1.2s", animationDelay: `${400 + i * 250}ms` }}
              />
            </div>
          </div>
        ))}
      </div>
    </Ventana>
  );
}

export function MaquetaEtiquetas() {
  const etiquetas = [
    { nombre: "Café molido", precio: "$6,50", tipo: "barras" },
    { nombre: "Franela M", precio: "$8,00", tipo: "qr" },
    { nombre: "Jabón avena", precio: "$2,20", tipo: "barras" },
    { nombre: "Gorra azul", precio: "$8,00", tipo: "qr" },
    { nombre: "Taza blanca", precio: "$4,00", tipo: "barras" },
    { nombre: "Llavero", precio: "$1,50", tipo: "qr" },
  ];
  return (
    <Ventana titulo="Etiquetas con código">
      <div className="grid grid-cols-3 gap-2 rounded-2xl bg-white p-3 shadow-inner">
        {etiquetas.map((e, i) => (
          <div key={e.nombre} className="sitio-aparecer flex flex-col items-center rounded-lg border border-dashed border-borde p-2" style={retraso(100 + i * 140)}>
            {e.tipo === "qr" ? (
              <QrDecorativo semilla={e.nombre} className="size-12 text-[#16171d]" />
            ) : (
              <CodigoBarras texto={e.nombre} className="h-10 w-full text-[#16171d]" />
            )}
            <span className="mt-1 truncate text-[10px] font-semibold">{e.nombre}</span>
            <span className="text-[10px] text-texto-suave">{e.precio}</span>
          </div>
        ))}
      </div>
      <p className="mt-3 text-center text-xs text-texto-suave">EAN-13 · UPC · Code 128 · QR</p>
    </Ventana>
  );
}

export function MaquetaCompras() {
  return (
    <Ventana titulo="Compras y gastos">
      <div className="sitio-aparecer rounded-2xl border border-borde bg-white p-3" style={retraso(100)}>
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold">Compra a Distribuidora Central</span>
          <span className="rounded-full bg-ambar-suave px-2 py-0.5 text-[10px] font-semibold text-ambar">A crédito</span>
        </div>
        <p className="mt-1 text-xs text-texto-suave">48 unidades · entran solas al inventario</p>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <div className="sitio-aparecer rounded-2xl bg-marca-suave p-3" style={retraso(350)}>
          <p className="text-[11px] font-semibold text-marca">Debes a proveedores</p>
          <p className="text-lg font-bold">$310,00</p>
        </div>
        <div className="sitio-aparecer rounded-2xl bg-fondo p-3" style={retraso(500)}>
          <p className="text-[11px] font-semibold text-texto-suave">Gastos del mes</p>
          <p className="text-lg font-bold">$145,00</p>
        </div>
      </div>
      <div className="mt-3 space-y-1.5">
        {["Alquiler del local · $100,00", "Bolsas y empaques · $25,00", "Transporte · $20,00"].map((g, i) => (
          <div key={g} className="sitio-aparecer rounded-xl border border-borde bg-white px-3 py-2 text-xs" style={retraso(700 + i * 180)}>
            {g}
          </div>
        ))}
      </div>
    </Ventana>
  );
}

export function MaquetaGanancias() {
  const barras = [38, 52, 45, 64, 58, 76, 90];
  const meses = ["Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
  return (
    <Ventana titulo="Ganancias">
      <div className="grid grid-cols-2 gap-3">
        <div className="sitio-aparecer rounded-2xl bg-white p-3 ring-1 ring-borde" style={retraso(100)}>
          <p className="text-[11px] font-semibold text-texto-suave">Vendiste este mes</p>
          <p className="text-xl font-bold">$2.480</p>
        </div>
        <div className="sitio-aparecer rounded-2xl bg-ok-suave p-3" style={retraso(250)}>
          <p className="flex items-center gap-1 text-[11px] font-semibold text-ok">
            <TrendingUp className="size-3.5" aria-hidden /> Ganancia del mes
          </p>
          <p className="text-xl font-bold">$865</p>
        </div>
      </div>
      <div className="mt-4 flex h-36 items-end gap-2 rounded-2xl bg-white p-3 ring-1 ring-borde">
        {barras.map((b, i) => (
          <div key={meses[i]} className="flex flex-1 flex-col items-center gap-1">
            <div
              className={clsx("sitio-barra w-full rounded-t-md", i === barras.length - 1 ? "bg-gradient-to-t from-[#5b4bb7] to-[#2dd4bf]" : "bg-marca/25")}
              style={{ height: `${b}%`, animationDelay: `${200 + i * 110}ms` }}
            />
            <span className="text-[9px] text-texto-suave">{meses[i]}</span>
          </div>
        ))}
      </div>
      <p className="mt-3 text-center text-xs text-texto-suave">Reportes para Excel · recibo en PDF de cada pago</p>
    </Ventana>
  );
}
