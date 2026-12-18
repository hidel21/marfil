import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Proveedores } from "./proveedores";

/**
 * Geist para toda la interfaz y Geist Mono para códigos de barras y referencias: las
 * mismas familias del sitio de Hideldev. `next/font` las descarga al compilar y las
 * sirve desde la propia app: no se depende de Google Fonts al abrir la página ni hay
 * salto de tipografía al cargar.
 */
const texto = Geist({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--fuente-texto",
  display: "swap",
});
const mono = Geist_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--fuente-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Hideldev Stock · Inventario y ventas",
    template: "%s · Hideldev Stock",
  },
  description: "Inventario con lector de códigos QR y de barras, ventas, compras, caja y cobranza para tu negocio.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#16171d",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className={`${texto.variable} ${mono.variable}`}>
      <body className="min-h-dvh antialiased">
        <Proveedores>{children}</Proveedores>
      </body>
    </html>
  );
}
