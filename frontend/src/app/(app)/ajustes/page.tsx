"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import {
  BadgeCheck,
  Bot,
  ClipboardCheck,
  CreditCard,
  KeyRound,
  Landmark,
  MessageSquare,
  RefreshCw,
  Tags,
  Users,
  WalletCards,
} from "lucide-react";
import { Insignia, Tarjeta, Titulo } from "@/components/ui";
import { useCalidad, useDatosPago, useVerificacion } from "@/hooks/datos";
import { useSesion } from "@/hooks/sesion";

/**
 * Configuración: lo que se arregla una vez y lo que casi no se mira.
 *
 * Arriba, lo que la dueña necesita para operar. Abajo, «Avanzado»: socios, auditoría,
 * automatizaciones. Esas pantallas salieron del menú porque en una tienda con una sola
 * dueña no se usan a diario, pero siguen aquí.
 */
export default function Configuracion() {
  // La cuenta demo no ve lo que el servidor le niega: contraseña, usuarios y cobros.
  const demo = Boolean(useSesion().yo?.es_demo);
  const datosPago = useDatosPago();
  const calidad = useCalidad(true);
  const verificacion = useVerificacion("pendiente");
  const criticas = (calidad.data ?? []).filter((t) => t.severidad === "critica").length;
  const porVerificar = Number(verificacion.data?.resumen.pendientes ?? 0);

  return (
    <>
      <Titulo>Configuración</Titulo>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {!demo && <Opcion
          href="/ajustes/pagos"
          icono={<CreditCard />}
          titulo="Cómo te pagan"
          texto="Banco, cédula y teléfono del pago móvil. Salen en los recordatorios de cobro."
          aviso={datosPago.data && !datosPago.data.completo ? "faltan datos" : undefined}
        />}
        <Opcion href="/ajustes/politica" icono={<Landmark />} titulo="Tus precios" texto="Cuánto le ganas a cada producto en bolívares y en dólares." />
        <Opcion href="/ajustes/atributos" icono={<Tags />} titulo="Tallas, colores y más" texto="Los datos de cada producto: talla, color y los que quieras agregar." />
        <Opcion href="/pagos/confirmar" icono={<BadgeCheck />} titulo="Pagos por verificar" texto="Confirma en el banco que la plata de cada pago llegó." aviso={porVerificar > 0 ? String(porVerificar) : undefined} />
        <Opcion href="/recordatorios" icono={<MessageSquare />} titulo="Recordatorios de cobro" texto="Los mensajes de WhatsApp para recordar los pagos." />
        {!demo && <Opcion href="/ajustes/mi-clave" icono={<KeyRound />} titulo="Mi contraseña" texto="Cambiarla cierra tus otras sesiones abiertas." />}
      </div>

      <h2 className="marca-titulo mb-3 mt-8 text-xl">Avanzado</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {!demo && <Opcion href="/ajustes/usuarios" icono={<Users />} titulo="Personas con acceso" texto="Cuentas para tu equipo. Cada persona elige su contraseña al entrar." />}
        <Opcion href="/socios" icono={<WalletCards />} titulo="Socios" texto="El capital de cada socio y cómo se reparte la ganancia." />
        <Opcion href="/ajustes/tasas" icono={<RefreshCw />} titulo="Tasas de cambio" texto="Se actualizan solas. Aquí se corrige la de un día si hace falta." />
        <Opcion
          href="/auditoria"
          icono={<ClipboardCheck />}
          titulo="Revisión de datos"
          texto="Quién hizo qué y cuándo, y diferencias que conviene revisar."
          aviso={criticas > 0 ? String(criticas) : undefined}
        />
        <Opcion href="/ajustes/automatizaciones" icono={<Bot />} titulo="Tareas automáticas" texto="El estado de lo que el sistema hace solo cada día." />
      </div>
    </>
  );
}

function Opcion({ href, icono, titulo, texto, aviso }: { href: string; icono: ReactNode; titulo: string; texto: string; aviso?: string }) {
  return (
    <Link href={href}>
      <Tarjeta className="h-full transition hover:border-marca">
        <div className="flex items-start justify-between">
          <span className="text-marca [&>svg]:size-6">{icono}</span>
          {aviso && <Insignia tono="critico">{aviso}</Insignia>}
        </div>
        <p className="mt-3 font-semibold">{titulo}</p>
        <p className="mt-1 text-sm text-texto-suave">{texto}</p>
      </Tarjeta>
    </Link>
  );
}
