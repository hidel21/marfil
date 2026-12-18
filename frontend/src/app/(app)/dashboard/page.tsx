"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Check, CircleDollarSign, HandCoins, PackageSearch, ScanLine, ShoppingBag, ShoppingCart, UsersRound } from "lucide-react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Dinero } from "@/components/dinero";
import { Boton, Cargando, ErrorCarga, Insignia, Tarjeta, Titulo, Vacio } from "@/components/ui";
import { useCaja, useDashboard, useDatosPago, useVerificacion } from "@/hooks/datos";
import { useSesion } from "@/hooks/sesion";
import { api } from "@/lib/api";
import { fecha, fechaCorta } from "@/lib/formato";
import { CLAVE_GUIA_OCULTA, CLAVE_PRECIOS_REVISADOS, useMarcaGuia } from "@/lib/guia";

/**
 * Inicio: lo primero que ve la dueña.
 *
 * Arriba, las dos cosas que hace todos los días: vender y registrar un pago. Debajo,
 * mientras haga falta, los primeros pasos para dejar la tienda lista. Después, cómo
 * va el mes. Antes la entrada al sistema llevaba a la cobranza y el resumen era una
 * pantalla más: no había un lugar desde donde empezar.
 */
export default function Inicio() {
  const { yo } = useSesion();
  const consulta = useDashboard(30);
  const esAdmin = yo?.rol === "admin";
  const verificacion = useVerificacion("pendiente", esAdmin);
  const porVerificar = Number(verificacion.data?.resumen.pendientes ?? 0);

  return (
    <>
      <Titulo detalle="Esto es lo que está pasando en tu negocio.">
        Hola{yo?.nombre ? `, ${yo.nombre.split(" ")[0]}` : ""}
      </Titulo>

      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <Link href="/inventario/escanear">
          <Boton className="min-h-16 w-full text-base">
            <ScanLine className="size-5" />
            Escanear productos
          </Boton>
        </Link>
        <Link href="/ventas/nueva">
          <Boton variante="secundario" className="min-h-16 w-full text-base">
            <ShoppingCart className="size-5" />
            Nueva venta
          </Boton>
        </Link>
        <Link href="/abonos/nuevo">
          <Boton variante="secundario" className="min-h-16 w-full text-base">
            <HandCoins className="size-5" />
            Registrar pago
          </Boton>
        </Link>
      </div>

      {esAdmin && <PrimerosPasos />}

      {consulta.isError ? (
        <ErrorCarga que="el resumen" onReintentar={() => consulta.refetch()} />
      ) : consulta.isLoading || !consulta.data ? (
        <Cargando que="Preparando el resumen" />
      ) : (
        <Resumen datos={consulta.data} veCostos={Boolean(yo?.ve_costos)} esAdmin={esAdmin} porVerificar={porVerificar} />
      )}
    </>
  );
}

function Resumen({
  datos,
  veCostos,
  esAdmin,
  porVerificar,
}: {
  datos: NonNullable<ReturnType<typeof useDashboard>["data"]>;
  veCostos: boolean;
  esAdmin: boolean;
  porVerificar: number;
}) {
  const { metricas: m, actividad, top_productos: top, ventas_recientes: recientes } = datos;
  const serie = actividad.map((p) => ({ ...p, ventas_usd: Number(p.ventas_usd), cobrado_usd: Number(p.cobrado_usd) }));

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi etiqueta="Vendiste este mes" valor={<Dinero valor={m.ventas_mes_usd} cero="$0.00" />} icono={<ShoppingBag />} />
        <Kpi etiqueta="Te pagaron este mes" valor={<Dinero valor={m.cobrado_mes_usd} cero="$0.00" />} icono={<CircleDollarSign />} />
        <Kpi
          etiqueta="Te deben"
          valor={<Dinero valor={m.por_cobrar_usd} cero="$0.00" />}
          detalle={m.clientes_deudores === 1 ? "1 cliente" : `${m.clientes_deudores} clientes`}
          icono={<UsersRound />}
          href="/cobranza"
        />
        {veCostos ? (
          <Kpi etiqueta="Ganancia del mes (antes de gastos)" valor={<Dinero valor={m.ganancia_bruta_mes_usd} cero="$0.00" />} icono={<PackageSearch />} />
        ) : (
          <Kpi etiqueta="Ventas del mes" valor={String(actividad.reduce((a, d) => a + d.ventas, 0))} icono={<PackageSearch />} />
        )}
      </div>

      {esAdmin && (porVerificar > 0 || m.stock_bajo > 0 || m.productos_sin_costo > 0) && (
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {porVerificar > 0 && (
            <Accion
              href="/pagos/confirmar"
              titulo={porVerificar === 1 ? "1 pago por verificar en el banco" : `${porVerificar} pagos por verificar en el banco`}
              texto="Confirma que la plata llegó de verdad."
            />
          )}
          {m.productos_sin_costo > 0 && (
            <Accion
              href="/productos/revision"
              titulo={m.productos_sin_costo === 1 ? "1 producto sin costo" : `${m.productos_sin_costo} productos sin costo`}
              texto="Sin el costo no se puede calcular su precio."
            />
          )}
          {m.stock_bajo > 0 && (
            <Accion
              href="/productos"
              titulo={m.stock_bajo === 1 ? "1 producto por agotarse" : `${m.stock_bajo} productos por agotarse`}
              texto="Revisa qué conviene volver a comprar."
            />
          )}
        </div>
      )}

      <div className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,1.65fr)_minmax(18rem,.75fr)]">
        <Tarjeta>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-semibold">Últimos 30 días</h2>
              <p className="text-sm text-texto-suave">Lo que vendiste y lo que te pagaron, día por día</p>
            </div>
            <div className="flex gap-3 text-sm text-texto-suave">
              <span><i className="mr-1 inline-block size-2.5 rounded-full bg-marca" />Vendido</span>
              <span><i className="mr-1 inline-block size-2.5 rounded-full bg-acento" />Cobrado</span>
            </div>
          </div>
          <div className="h-72 w-full" aria-label="Gráfico de ventas y cobros diarios">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={serie} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                <CartesianGrid stroke="#e4dacb" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="fecha" tickFormatter={fechaCorta} tick={{ fontSize: 12 }} minTickGap={28} />
                <YAxis tick={{ fontSize: 12 }} tickFormatter={(v) => `$${v}`} />
                <Tooltip labelFormatter={(v) => fecha(String(v))} formatter={(v, n) => [`$${Number(v).toFixed(2)}`, n === "ventas_usd" ? "Vendido" : "Cobrado"]} />
                <Line type="monotone" dataKey="ventas_usd" stroke="#0b5d4b" strokeWidth={2.5} dot={false} />
                <Line type="monotone" dataKey="cobrado_usd" stroke="#b89b6a" strokeWidth={2.5} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Tarjeta>

        <Tarjeta>
          <h2 className="font-semibold">Lo más vendido</h2>
          <p className="mb-4 text-sm text-texto-suave">En los últimos 30 días</p>
          {top.length ? (
            <ol className="space-y-4">
              {top.map((p, i) => (
                <li key={p.nombre} className="flex items-center gap-3">
                  <span className="grid size-8 shrink-0 place-items-center rounded-full bg-marca-suave text-sm font-bold text-marca">{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{p.nombre}</p>
                    <p className="text-xs text-texto-suave">{p.unidades === 1 ? "1 unidad" : `${p.unidades} unidades`}</p>
                  </div>
                  <Dinero valor={p.ventas_usd} className="text-sm font-semibold" />
                </li>
              ))}
            </ol>
          ) : (
            <Vacio titulo="Todavía no hay ventas" detalle="Cuando vendas, aquí verás tus productos estrella." />
          )}
        </Tarjeta>
      </div>

      {recientes.length > 0 && (
        <Tarjeta className="mt-5 overflow-hidden p-0 sm:p-0">
          <div className="flex items-center justify-between px-4 py-4 sm:px-5">
            <h2 className="font-semibold">Últimas ventas</h2>
            <Link href="/cobranza" className="min-h-11 content-center text-sm font-semibold text-marca">Ver quién te debe</Link>
          </div>
          <div className="divide-y divide-borde/70">
            {recientes.map((v) => (
              <div key={v.id} className="grid gap-2 px-4 py-3 sm:grid-cols-[1fr_auto_auto] sm:items-center sm:px-5">
                <div>
                  <p className="text-sm font-medium">{v.cliente}</p>
                  <p className="text-xs text-texto-suave">{fecha(v.fecha)}</p>
                </div>
                <Dinero valor={v.total_usd} className="text-sm font-semibold" />
                <Insignia tono={Number(v.saldo_usd) > 0 ? "ambar" : "ok"}>
                  {Number(v.saldo_usd) > 0 ? `Debe $${Number(v.saldo_usd).toFixed(2)}` : "Pagada"}
                </Insignia>
              </div>
            ))}
          </div>
        </Tarjeta>
      )}
    </>
  );
}


/**
 * Los primeros pasos, hasta que estén hechos.
 *
 * Cada paso se marca solo cuando se cumple (hay datos de pago, hay productos, hay dinero
 * inicial en caja); el de los precios no se puede deducir, así que se marca al pasar
 * por esa pantalla o con «Ya los revisé». Desaparece cuando todo está hecho, o si la
 * dueña lo cierra.
 */
function PrimerosPasos() {
  const datosPago = useDatosPago(true);
  const prendas = useQuery({
    queryKey: ["productos", "hay"],
    queryFn: () => api.get<unknown[]>("/productos", { limite: 1, incluir_descatalogados: true }),
    staleTime: 60_000,
  });
  const caja = useCaja({});
  const [oculto, ocultar] = useMarcaGuia(CLAVE_GUIA_OCULTA);
  const [precios, marcarPrecios] = useMarcaGuia(CLAVE_PRECIOS_REVISADOS);

  const pasos = [
    {
      hecho: Boolean(datosPago.data?.completo),
      titulo: "Configura cómo te pagan",
      texto: "Banco, cédula y teléfono del pago móvil, para los recordatorios.",
      href: "/ajustes/pagos",
    },
    {
      hecho: precios,
      titulo: "Revisa tus precios",
      texto: "Cuánto le ganas a cada producto cuando te pagan en bolívares y en dólares.",
      href: "/ajustes/politica",
      marcar: marcarPrecios,
    },
    {
      hecho: (prendas.data?.length ?? 0) > 0,
      titulo: "Agrega tus primeros productos",
      texto: "Con su talla, color, costo y cuántas tienes.",
      href: "/productos",
    },
    {
      hecho: (caja.data?.por_tipo ?? []).some((t) => t.tipo === "aporte" || t.tipo === "ajuste"),
      titulo: "Anota el dinero con el que empiezas",
      texto: "Así la caja muestra lo que de verdad tienes.",
      href: "/caja",
    },
  ];
  const listos = pasos.filter((p) => p.hecho).length;
  if (oculto || listos === pasos.length) return null;

  return (
    <Tarjeta className="mb-5 border-marca/30">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="marca-titulo text-xl">Deja tu negocio listo</p>
          <p className="text-sm text-texto-suave">{listos} de {pasos.length} pasos hechos</p>
        </div>
        <button
          type="button"
          className="min-h-11 text-sm text-texto-suave underline"
          onClick={ocultar}
        >
          Ocultar esta guía
        </button>
      </div>
      <ol className="space-y-2">
        {pasos.map((p) => (
          <li key={p.titulo} className="flex items-center gap-3 rounded-xl border border-borde p-3">
            <span className={`grid size-8 shrink-0 place-items-center rounded-full ${p.hecho ? "bg-ok text-white" : "border-2 border-borde"}`}>
              {p.hecho && <Check className="size-4" />}
            </span>
            <div className="min-w-0 flex-1">
              <p className={`text-sm font-medium ${p.hecho ? "text-texto-suave line-through" : ""}`}>{p.titulo}</p>
              {!p.hecho && <p className="text-xs text-texto-suave">{p.texto}</p>}
            </div>
            {!p.hecho && (
              <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center">
                {p.marcar && (
                  <button type="button" onClick={p.marcar} className="min-h-11 px-2 text-xs text-texto-suave underline">
                    Ya los revisé
                  </button>
                )}
                <Link href={p.href}>
                  <Boton variante="secundario">Hacerlo</Boton>
                </Link>
              </div>
            )}
          </li>
        ))}
      </ol>
    </Tarjeta>
  );
}

function Kpi({ etiqueta, valor, detalle, icono, href }: { etiqueta: string; valor: React.ReactNode; detalle?: string; icono: React.ReactNode; href?: string }) {
  const cuerpo = (
    <Tarjeta className="relative h-full overflow-hidden">
      <div className="absolute -right-5 -top-5 size-24 rounded-full bg-acento-suave/65" />
      <div className="relative flex items-start justify-between">
        <div>
          <p className="text-sm font-medium text-texto-suave">{etiqueta}</p>
          <div className="marca-titulo mt-2 text-3xl">{valor}</div>
          {detalle && <p className="mt-1 text-sm text-texto-suave">{detalle}</p>}
        </div>
        <span className="grid size-10 place-items-center rounded-xl bg-navegacion text-[#f6f1ea] [&>svg]:size-5">{icono}</span>
      </div>
    </Tarjeta>
  );
  return href ? <Link href={href}>{cuerpo}</Link> : cuerpo;
}

function Accion({ href, titulo, texto }: { href: string; titulo: string; texto: string }) {
  return (
    <Link href={href} className="group flex min-h-16 items-center gap-3 rounded-2xl border border-marca/20 bg-marca-suave/60 p-4">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{titulo}</p>
        <p className="text-sm text-texto-suave">{texto}</p>
      </div>
      <ArrowRight className="size-5 text-marca transition group-hover:translate-x-1" />
    </Link>
  );
}
