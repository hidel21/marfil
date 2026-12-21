import type { Metadata } from "next";
import { ComprobarSitio } from "@/components/sitio/interactivos";
import { SitioCuadra } from "@/components/sitio/sitio";
import "./sitio.css";

/**
 * La raíz: en la demo es el sitio comercial de Cuadra; en la instalación de un negocio
 * real, `ComprobarSitio` lleva directo al panel (la API dice que no es una demo).
 */
export const metadata: Metadata = {
  title: { absolute: "Cuadra · Inventario, ventas y cobranza desde tu celular" },
  description:
    "Escanea tus productos con la cámara, vende al contado o a crédito, cobra lo que te deben y mira tus ganancias. Prueba la demo gratis: deja tus datos y entra en 20 segundos.",
  openGraph: {
    title: "Cuadra · Con Cuadra, tu caja cuadra",
    description: "Inventario con escáner, ventas, cobranza y caja para tu negocio. Prueba la demo gratis.",
    type: "website",
    locale: "es",
  },
};

export default function Inicio() {
  return (
    <>
      <ComprobarSitio />
      <SitioCuadra />
    </>
  );
}
