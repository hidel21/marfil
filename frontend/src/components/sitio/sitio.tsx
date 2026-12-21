/**
 * El sitio comercial de Cuadra: lo que ve quien entra a la raíz de la demo.
 *
 * Todo lo que dice tiene que ser cierto hoy. Lo que todavía no existe (otros países,
 * facturación electrónica) se dice como «próximamente» o no se dice.
 */

import Link from "next/link";
import {
  BarChart3,
  Boxes,
  Check,
  FileSpreadsheet,
  Globe2,
  HandCoins,
  History,
  Instagram,
  Mail,
  MonitorSmartphone,
  Package,
  QrCode,
  ScanLine,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Users,
  Wallet,
} from "lucide-react";
import type { ReactNode } from "react";
import { Isotipo, Marca } from "@/components/marca";
import { CORREO, INSTAGRAM } from "@/components/pie-contacto";
import { BotonDemo, ExploradorFunciones, NavegacionSitio, Revelar, type Funcion } from "./interactivos";
import {
  MaquetaCaja,
  MaquetaCobranza,
  MaquetaCompras,
  MaquetaEscaner,
  MaquetaEtiquetas,
  MaquetaGanancias,
  MaquetaProductos,
  MaquetaVenta,
  TelefonoEscaner,
} from "./maquetas";

const FUNCIONES: Funcion[] = [
  {
    id: "escaner",
    etiqueta: "Escáner",
    icono: <ScanLine />,
    titulo: "Escanea con la cámara y el inventario se actualiza",
    texto:
      "La cámara de tu celular o de tu computadora lee códigos de barras y QR. Cada lectura suma una unidad, y al confirmar todo entra al inventario de una vez.",
    puntos: [
      "QR, EAN-13, EAN-8, UPC, Code 128, Code 39, Data Matrix y más",
      "También funciona con lectoras USB o Bluetooth",
      "Un código nuevo abre el alta del producto con el código ya cargado",
      "Modo consulta: precio y existencias sin tocar nada",
      "La misma etiqueta quieta frente a la cámara no se cuenta dos veces",
    ],
    ir: "/inventario/escanear",
    maqueta: <MaquetaEscaner />,
  },
  {
    id: "ventas",
    etiqueta: "Ventas",
    icono: <ShoppingCart />,
    titulo: "Vende en tres pasos: quién, qué y cómo paga",
    texto:
      "Registra cada venta en segundos, al contado o a crédito. El stock baja solo y el sistema te avisa si un precio quedó por debajo de lo que te costó.",
    puntos: [
      "Ventas al contado o a crédito, con cuotas y plazo",
      "Precios por tipo de cliente: público, equipo o revendedor",
      "Busca productos por nombre o escaneando el código",
      "Pagos en dólares, bolívares o USDT con la tasa del día",
    ],
    ir: "/ventas/nueva",
    maqueta: <MaquetaVenta />,
  },
  {
    id: "cobranza",
    etiqueta: "Por cobrar",
    icono: <HandCoins />,
    titulo: "Sabe quién te debe, cuánto y desde cuándo",
    texto:
      "Cada abono descuenta la deuda al momento. Los vencidos saltan a la vista y el sistema te prepara el mensaje de WhatsApp: tú lo envías con un toque.",
    puntos: [
      "Abonos parciales con su recibo en PDF",
      "Deudas ordenadas por urgencia: vencidas, por vencer y al día",
      "Recordatorios de pago listos para WhatsApp, con tus datos de pago",
      "Historial completo de cada cliente",
    ],
    ir: "/cobranza",
    maqueta: <MaquetaCobranza />,
  },
  {
    id: "caja",
    etiqueta: "Caja",
    icono: <Wallet />,
    titulo: "Con Cuadra, tu caja cuadra",
    texto:
      "Todo lo que entra y sale queda anotado por canal de pago. Al final del día sabes cuánto debería haber y dónde está cada peso.",
    puntos: [
      "Entradas y salidas por efectivo, transferencia y otros canales",
      "Pagos por verificar, para que nada se confirme sin revisar",
      "Movimientos manuales: retiros, fondo de caja, ajustes",
    ],
    ir: "/caja",
    maqueta: <MaquetaCaja />,
  },
  {
    id: "productos",
    etiqueta: "Inventario",
    icono: <Package />,
    titulo: "Tu inventario al día, con tallas, colores y más",
    texto:
      "Cada producto con su costo, su precio y su stock. Las variantes (talla, color, sabor) se manejan solas y el stock bajo te avisa antes de quedarte sin mercancía.",
    puntos: [
      "Variantes por atributos: talla, color o lo que vendas",
      "Alerta de stock bajo y de productos sin costo",
      "Precio calculado por margen o precio de lista",
      "Cada producto puede tener varios códigos",
    ],
    ir: "/productos",
    maqueta: <MaquetaProductos />,
  },
  {
    id: "etiquetas",
    etiqueta: "Etiquetas",
    icono: <QrCode />,
    titulo: "¿Tus productos no tienen código? Imprímelo",
    texto:
      "Genera hojas de etiquetas con código de barras o QR para imprimir en cualquier impresora. A lo que no tiene código, Cuadra le asigna uno interno.",
    puntos: [
      "EAN-13, UPC, Code 128 o QR",
      "Con nombre y precio en cada etiqueta",
      "Sirve también como hoja de prueba del escáner",
    ],
    ir: "/inventario/etiquetas",
    maqueta: <MaquetaEtiquetas />,
  },
  {
    id: "compras",
    etiqueta: "Compras y gastos",
    icono: <Boxes />,
    titulo: "Lo que compras, lo que gastas y lo que debes",
    texto:
      "Registra las compras de mercancía y entran al inventario con su costo. Anota los gastos del negocio y lleva la cuenta de lo que debes a cada proveedor.",
    puntos: [
      "Compras al contado, a crédito o en consignación",
      "Cuentas por pagar a proveedores",
      "Gastos del negocio por categoría",
    ],
    ir: "/compras",
    maqueta: <MaquetaCompras />,
  },
  {
    id: "ganancias",
    etiqueta: "Ganancias",
    icono: <BarChart3 />,
    titulo: "Mira cómo va tu negocio, sin hacer cuentas",
    texto:
      "Cuánto vendiste, cuánto cobraste y cuánto ganaste después de gastos. Los productos que más se venden y los reportes listos para abrir en Excel.",
    puntos: [
      "Ganancia del mes después de gastos",
      "Productos más vendidos y ventas por período",
      "Reportes descargables para Excel",
      "Recibo en PDF de cada pago para enviar al cliente",
    ],
    ir: "/finanzas",
    maqueta: <MaquetaGanancias />,
  },
];

const CINTA = [
  "Escáner QR y de barras",
  "Ventas a crédito",
  "Recordatorios por WhatsApp",
  "Caja por canal",
  "Tallas y colores",
  "Etiquetas imprimibles",
  "Cuentas por pagar",
  "Ganancia del mes",
  "Reportes para Excel",
  "Recibos en PDF",
  "Varios usuarios",
  "Tasa del día automática",
];

const EXTRAS: { icono: ReactNode; titulo: string; texto: string }[] = [
  { icono: <MonitorSmartphone />, titulo: "Celular, tablet o PC", texto: "Funciona en el navegador. No hay nada que instalar ni equipos que comprar." },
  { icono: <Users />, titulo: "Varios usuarios", texto: "Administrador, vendedores y afiliados, cada uno viendo solo lo suyo." },
  { icono: <History />, titulo: "Auditoría", texto: "Cada cambio queda registrado: quién, qué y cuándo. Los pagos no se pueden borrar." },
  { icono: <Globe2 />, titulo: "Varias monedas", texto: "Dólares, bolívares y USDT, con la tasa del BCV del día cargada sola." },
  { icono: <ShieldCheck />, titulo: "Tus datos protegidos", texto: "Contraseñas cifradas, sesiones seguras y una base de datos solo para tu negocio." },
  { icono: <FileSpreadsheet />, titulo: "Tus datos son tuyos", texto: "Descarga ventas, pagos, inventario y clientes cuando quieras." },
];

const PASOS = [
  { numero: "1", titulo: "Carga tus productos", texto: "Escanéalos con la cámara o créalos a mano. Te ayudamos con la carga inicial.", icono: <ScanLine /> },
  { numero: "2", titulo: "Vende y cobra", texto: "Registra ventas al contado o a crédito y los abonos de tus clientes.", icono: <ShoppingCart /> },
  { numero: "3", titulo: "Mira cómo va", texto: "Caja, deudas, ganancias y stock, al día y desde cualquier lugar.", icono: <BarChart3 /> },
];

const NEGOCIOS = [
  { emoji: "👕", nombre: "Tiendas de ropa", texto: "Tallas, colores y ventas a crédito." },
  { emoji: "💍", nombre: "Joyería y accesorios", texto: "Piezas con código y cuotas." },
  { emoji: "🧴", nombre: "Cosméticos", texto: "Muchos productos, con alerta de stock bajo." },
  { emoji: "🛍️", nombre: "Bazares y misceláneas", texto: "Escanea y vende rápido." },
  { emoji: "📦", nombre: "Venta por catálogo", texto: "Revendedores con su propio precio." },
  { emoji: "🚚", nombre: "Pequeños distribuidores", texto: "Compras, proveedores y cobranza." },
];

const PREGUNTAS = [
  { p: "¿Tengo que instalar algo?", r: "No. Cuadra funciona en el navegador del celular, la tablet o la computadora. Si quieres, lo agregas a la pantalla de inicio como una app." },
  { p: "¿Necesito comprar una lectora de códigos?", r: "No. La cámara del celular o de la computadora lee códigos de barras y QR. Si ya tienes una lectora USB o Bluetooth, también funciona." },
  { p: "¿Mis productos no tienen código, sirve igual?", r: "Sí. Cuadra genera etiquetas con código de barras o QR para imprimir, o puedes buscar los productos por nombre." },
  { p: "¿Cómo es la demo?", r: "Es un negocio ficticio con productos, ventas y clientes de ejemplo. Dejas tu nombre, tu negocio y tu WhatsApp, y entras en 20 segundos, sin claves; la próxima vez entras directo desde el mismo navegador. La comparten todos los visitantes, así que no cargues datos reales." },
  { p: "¿En qué países funciona?", r: "Hoy está listo para Venezuela, con dólares, bolívares y USDT y la tasa del BCV del día. Estamos preparando Argentina, Perú, Colombia y Chile, con la moneda de cada país." },
  { p: "¿Emite facturas fiscales?", r: "Todavía no. Cuadra es tu control de inventario, ventas y cobranza, y convive con el sistema de facturación que ya usas." },
  { p: "¿Cuánto cuesta?", r: "Depende del tamaño de tu negocio. Escríbenos por Instagram o por correo y te armamos un plan, con la carga inicial de tus productos incluida si la necesitas." },
];

function Titular({ antetitulo, titulo, texto, claro = false }: { antetitulo: string; titulo: ReactNode; texto?: string; claro?: boolean }) {
  return (
    <Revelar className="mx-auto max-w-3xl text-center">
      <p className={`marca-espaciada text-xs font-semibold ${claro ? "text-[#2dd4bf]" : "text-marca"}`}>{antetitulo}</p>
      <h2 className={`marca-titulo mt-4 text-3xl leading-tight sm:text-5xl ${claro ? "text-white" : "text-texto"}`}>{titulo}</h2>
      {texto && <p className={`mt-5 text-lg leading-relaxed ${claro ? "text-white/70" : "text-texto-suave"}`}>{texto}</p>}
    </Revelar>
  );
}

export function SitioCuadra() {
  const enlaceInstagram = `https://www.instagram.com/${INSTAGRAM}/`;
  return (
    <div className="sitio">
      <NavegacionSitio />

      {/* ------------------------------------------------------------ héroe */}
      <section className="sitio-oscuro relative overflow-hidden pb-24 pt-28 lg:pb-32 lg:pt-40">
        <div className="sitio-cuadricula pointer-events-none absolute inset-0" />
        <div className="relative mx-auto grid max-w-7xl items-center gap-16 px-4 sm:px-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
          <div className="text-center lg:text-left">
            <p className="sitio-entrada inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-4 py-1.5 text-xs font-medium text-white/80">
              <Sparkles className="size-3.5 text-[#2dd4bf]" aria-hidden />
              Inventario y ventas desde tu celular
            </p>
            <h1 className="sitio-entrada marca-titulo mt-6 text-5xl leading-[1.05] sm:text-6xl lg:text-7xl" style={{ animationDelay: "120ms" }}>
              Con Cuadra,
              <br />
              <span className="sitio-degradado-texto">tu caja cuadra.</span>
            </h1>
            <p className="sitio-entrada mx-auto mt-6 max-w-xl text-lg leading-relaxed text-white/70 lg:mx-0" style={{ animationDelay: "240ms" }}>
              Escanea tus productos con la cámara, vende al contado o a crédito, cobra lo que te deben y mira tus ganancias. Todo en un solo lugar, sin instalar nada.
            </p>
            <div className="sitio-entrada mt-9 flex flex-col items-center gap-3 sm:flex-row sm:justify-center lg:justify-start" style={{ animationDelay: "360ms" }}>
              <BotonDemo>Probar la demo gratis</BotonDemo>
              <a href="#funciones" className="rounded-2xl border border-white/15 px-6 py-3.5 font-semibold text-white transition hover:bg-white/5">
                Ver todo lo que hace
              </a>
            </div>
            <ul className="sitio-entrada mt-9 flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm text-white/60 lg:justify-start" style={{ animationDelay: "480ms" }}>
              {["Gratis, sin claves", "Sin comprar equipos", "Celular, tablet o PC"].map((t) => (
                <li key={t} className="flex items-center gap-1.5">
                  <Check className="size-4 text-[#2dd4bf]" aria-hidden />
                  {t}
                </li>
              ))}
            </ul>
          </div>
          <div className="sitio-entrada" style={{ animationDelay: "300ms" }}>
            <TelefonoEscaner />
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------ cinta */}
      <div className="sitio-cinta-contenedor overflow-hidden border-y border-borde bg-white py-5" aria-label="Lo que incluye Cuadra">
        <div className="sitio-cinta">
          {[...CINTA, ...CINTA].map((t, i) => (
            <span key={`${t}-${i}`} aria-hidden={i >= CINTA.length} className="mx-3 inline-flex items-center gap-2 whitespace-nowrap rounded-full bg-fondo px-4 py-2 text-sm font-medium text-texto">
              <span className="size-1.5 rounded-full bg-gradient-to-br from-[#8b5cf6] to-[#2dd4bf]" />
              {t}
            </span>
          ))}
        </div>
      </div>

      {/* ------------------------------------------------------------ funciones */}
      <section id="funciones" className="scroll-mt-20 px-4 py-24 sm:px-6 lg:py-32">
        <div className="mx-auto max-w-7xl">
          <Titular
            antetitulo="Funciones"
            titulo={<>Todo lo que tu negocio necesita, <span className="sitio-degradado-texto">en un solo lugar</span></>}
            texto="Recorre cada parte del sistema. Cuando quieras, ábrela en la demo y pruébala tú mismo."
          />
          <Revelar className="mt-14">
            <ExploradorFunciones funciones={FUNCIONES} />
          </Revelar>
        </div>
      </section>

      {/* ------------------------------------------------------------ extras */}
      <section className="px-4 pb-24 sm:px-6 lg:pb-32">
        <div className="mx-auto max-w-7xl">
          <Titular antetitulo="Y además" titulo="Pensado para el día a día" />
          <div className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {EXTRAS.map((e, i) => (
              <Revelar key={e.titulo} retraso={i * 80}>
                <article className="group h-full rounded-3xl border border-borde bg-white p-6 transition duration-300 hover:-translate-y-1 hover:border-marca/30 hover:shadow-[0_24px_60px_-30px_rgb(91_75_183/0.45)]">
                  <span className="grid size-12 place-items-center rounded-2xl bg-marca-suave text-marca transition group-hover:bg-marca group-hover:text-white [&>svg]:size-6">{e.icono}</span>
                  <h3 className="mt-5 text-lg font-semibold text-texto">{e.titulo}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-texto-suave">{e.texto}</p>
                </article>
              </Revelar>
            ))}
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------ cómo funciona */}
      <section id="como-funciona" className="sitio-oscuro relative scroll-mt-20 overflow-hidden px-4 py-24 sm:px-6 lg:py-32">
        <div className="sitio-cuadricula pointer-events-none absolute inset-0 opacity-60" />
        <div className="relative mx-auto max-w-6xl">
          <Titular claro antetitulo="Cómo funciona" titulo="Empiezas hoy mismo, en tres pasos" />
          <ol className="relative mt-16 grid gap-10 md:grid-cols-3">
            <div className="absolute left-[16%] right-[16%] top-8 hidden h-px bg-gradient-to-r from-[#8b5cf6] via-white/30 to-[#2dd4bf] md:block" aria-hidden />
            {PASOS.map((p, i) => (
              <Revelar key={p.numero} como="li" retraso={i * 150} className="relative text-center">
                <span className="relative mx-auto grid size-16 place-items-center rounded-2xl border border-white/15 bg-[#16171d] text-[#2dd4bf] shadow-[0_0_40px_-10px_rgb(45_212_191/0.6)] [&>svg]:size-7">
                  {p.icono}
                  <span className="absolute -right-2 -top-2 grid size-7 place-items-center rounded-full bg-marca text-xs font-bold text-white">{p.numero}</span>
                </span>
                <h3 className="mt-6 text-xl font-semibold text-white">{p.titulo}</h3>
                <p className="mx-auto mt-2 max-w-xs text-sm leading-relaxed text-white/65">{p.texto}</p>
              </Revelar>
            ))}
          </ol>
          <Revelar className="mt-16 flex justify-center">
            <BotonDemo variante="claro">Probarlo ahora</BotonDemo>
          </Revelar>
        </div>
      </section>

      {/* ------------------------------------------------------------ para quién */}
      <section id="para-quien" className="scroll-mt-20 px-4 py-24 sm:px-6 lg:py-32">
        <div className="mx-auto max-w-7xl">
          <Titular
            antetitulo="Para quién"
            titulo="Hecho para comercios que venden de verdad"
            texto="Si vendes productos, llevas inventario o fías a tus clientes, Cuadra es para ti."
          />
          <div className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {NEGOCIOS.map((n, i) => (
              <Revelar key={n.nombre} retraso={i * 70}>
                <div className="flex items-center gap-4 rounded-3xl border border-borde bg-white p-5 transition hover:border-marca/30">
                  <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-fondo text-3xl" aria-hidden>{n.emoji}</span>
                  <span>
                    <span className="block font-semibold text-texto">{n.nombre}</span>
                    <span className="block text-sm text-texto-suave">{n.texto}</span>
                  </span>
                </div>
              </Revelar>
            ))}
          </div>

          <Revelar className="mt-16">
            <div className="grid gap-6 rounded-[2rem] border border-borde bg-white p-6 sm:p-10 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
              <div>
                <p className="marca-espaciada text-xs font-semibold text-marca">Países</p>
                <h3 className="marca-titulo mt-3 text-2xl text-texto sm:text-3xl">Hoy en Venezuela. Muy pronto en toda la región.</h3>
                <p className="mt-3 max-w-2xl text-texto-suave">
                  En Venezuela ya trabaja con dólares, bolívares y USDT, con la tasa del BCV del día. Estamos preparando la moneda y los medios de pago de Argentina, Perú, Colombia y Chile.
                </p>
              </div>
              <ul className="flex flex-wrap gap-2 lg:max-w-xs lg:justify-end">
                {[
                  { pais: "🇻🇪 Venezuela", listo: true },
                  { pais: "🇦🇷 Argentina", listo: false },
                  { pais: "🇵🇪 Perú", listo: false },
                  { pais: "🇨🇴 Colombia", listo: false },
                  { pais: "🇨🇱 Chile", listo: false },
                ].map((p) => (
                  <li key={p.pais} className={`rounded-full px-4 py-2 text-sm font-medium ${p.listo ? "bg-ok-suave text-ok" : "bg-fondo text-texto-suave"}`}>
                    {p.pais} · {p.listo ? "disponible" : "próximamente"}
                  </li>
                ))}
              </ul>
            </div>
          </Revelar>
        </div>
      </section>

      {/* ------------------------------------------------------------ preguntas */}
      <section id="preguntas" className="scroll-mt-20 px-4 pb-24 sm:px-6 lg:pb-32">
        <div className="mx-auto max-w-3xl">
          <Titular antetitulo="Preguntas frecuentes" titulo="Lo que más nos preguntan" />
          <div className="mt-12 space-y-3">
            {PREGUNTAS.map((q, i) => (
              <Revelar key={q.p} retraso={i * 50}>
                <details className="sitio-pregunta group rounded-2xl border border-borde bg-white px-5 py-4 open:shadow-sm">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold text-texto [&::-webkit-details-marker]:hidden">
                    {q.p}
                    <span className="sitio-mas grid size-8 shrink-0 place-items-center rounded-full bg-marca-suave text-lg text-marca transition-transform duration-300">+</span>
                  </summary>
                  <p className="mt-3 leading-relaxed text-texto-suave">{q.r}</p>
                </details>
              </Revelar>
            ))}
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------ llamada final */}
      <section id="contacto" className="scroll-mt-20 px-4 pb-24 sm:px-6">
        <Revelar className="mx-auto max-w-6xl">
          <div className="sitio-oscuro relative overflow-hidden rounded-[2.5rem] px-6 py-16 text-center sm:px-12 sm:py-20">
            <div className="sitio-cuadricula pointer-events-none absolute inset-0" />
            <div className="relative">
              <Isotipo className="mx-auto size-16 sitio-flotar" />
              <h2 className="marca-titulo mx-auto mt-8 max-w-2xl text-3xl leading-tight text-white sm:text-5xl">
                Pruébalo hoy. <span className="sitio-degradado-texto">Es gratis.</span>
              </h2>
              <p className="mx-auto mt-5 max-w-xl text-lg text-white/70">
                Entra a la demo o escríbenos: te la mostramos y te ayudamos a cargar tus productos.
              </p>
              <div className="mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row">
                <BotonDemo variante="claro">Probar la demo gratis</BotonDemo>
                <a
                  href={enlaceInstagram}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-2xl border border-white/20 px-6 py-3.5 font-semibold text-white transition hover:bg-white/5"
                >
                  <Instagram className="size-5" aria-hidden />
                  Escríbenos por Instagram
                </a>
              </div>
            </div>
          </div>
        </Revelar>
      </section>

      {/* ------------------------------------------------------------ pie */}
      <footer className="border-t border-borde bg-white px-4 py-12 sm:px-6">
        <div className="mx-auto grid max-w-7xl gap-10 md:grid-cols-[minmax(0,1.4fr)_repeat(2,minmax(0,1fr))]">
          <div>
            <Marca fondo="claro" tamano="sm" />
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-texto-suave">
              Inventario con escáner, ventas, cobranza y caja para tu negocio. Un producto de Hideldev.
            </p>
          </div>
          <div>
            <p className="text-sm font-semibold text-texto">Producto</p>
            <ul className="mt-3 space-y-2 text-sm text-texto-suave">
              <li><a href="#funciones" className="hover:text-marca">Funciones</a></li>
              <li><a href="#como-funciona" className="hover:text-marca">Cómo funciona</a></li>
              <li><a href="#preguntas" className="hover:text-marca">Preguntas frecuentes</a></li>
              <li><Link href="/login" className="hover:text-marca">Entrar al sistema</Link></li>
            </ul>
          </div>
          <div>
            <p className="text-sm font-semibold text-texto">Contacto</p>
            <ul className="mt-3 space-y-2 text-sm">
              <li>
                <a href={enlaceInstagram} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 font-medium text-marca hover:underline">
                  <Instagram className="size-4" aria-hidden />@{INSTAGRAM}
                </a>
              </li>
              <li>
                <a href={`mailto:${CORREO}`} className="inline-flex items-center gap-2 font-medium text-marca hover:underline">
                  <Mail className="size-4" aria-hidden />
                  {CORREO}
                </a>
              </li>
            </ul>
          </div>
        </div>
        <div className="mx-auto mt-10 flex max-w-7xl flex-col items-center justify-between gap-3 border-t border-borde pt-6 text-xs text-texto-suave sm:flex-row">
          <p>© {new Date().getFullYear()} Cuadra, por Hideldev.</p>
          <p className="flex items-center gap-1.5">
            Con Cuadra, tu caja cuadra.
          </p>
        </div>
      </footer>
    </div>
  );
}
