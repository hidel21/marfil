import type { Metadata, Viewport } from "next";
import { Cormorant_Garamond, Jost } from "next/font/google";
import "./globals.css";
import { Proveedores } from "./proveedores";

/**
 * Las dos voces de la marca. `next/font` las descarga al compilar y las sirve desde la
 * propia app: la usuaria no depende de Google Fonts para ver la interfaz, y no hay salto
 * de tipografía al cargar.
 */
const titulos = Cormorant_Garamond({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  style: ["normal", "italic"],
  variable: "--fuente-titulos",
  display: "swap",
});
const texto = Jost({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--fuente-texto",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Zafiro Shop · Gestión de la tienda",
    template: "%s · Zafiro Shop",
  },
  description: "Ventas, inventario, compras, caja y cobranza de Zafiro Shop.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#073d32",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es-VE" className={`${titulos.variable} ${texto.variable}`}>
      <body className="min-h-dvh antialiased">
        <Proveedores>{children}</Proveedores>
      </body>
    </html>
  );
}
