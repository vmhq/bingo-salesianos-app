import type { Metadata, Viewport } from "next";
import { Fraunces, Inter } from "next/font/google";
import Link from "next/link";
import { ViewTransition } from "react";
import { config } from "@/lib/config";
import "./globals.css";
import NavSitio from "./NavSitio";
import SelectorTema, { scriptTema } from "./SelectorTema";

// Fuentes servidas desde el propio sitio (next/font): sin pedir nada a Google desde el navegador
// y sin salto de diseño mientras cargan
const serif = Fraunces({ subsets: ["latin"], axes: ["opsz"], variable: "--font-serif", display: "swap" });
const sans = Inter({ subsets: ["latin"], variable: "--font-sans", display: "swap" });

const ORGANIZA = "Centro de Padres y Madres de Salesianos Alameda";
const DIRECCION = "Ricardo Cumming 4, Santiago";

export function generateMetadata(): Metadata {
  const nombre = config.evento.nombre;
  return {
    title: { default: nombre, template: `%s - ${nombre}` },
    description: `Compra tu entrada para el ${nombre}. Organiza: ${ORGANIZA}.`,
    robots: { index: false },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#181a36" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const nombre = config.evento.nombre;
  return (
    <html lang="es" className={`${serif.variable} ${sans.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: scriptTema }} />
      </head>
      <body>
        <header className="topbar">
          <div className="topbar-in">
            <Link href="/" className="marca">
              <img src="/logo-salesianos-160.png" alt="" width={30} height={38} className="logo-borde" />
              <span className="marca-nombre">{nombre}</span>
            </Link>
            <nav className="nav-sitio" aria-label="Sitio">
              <NavSitio />
              <SelectorTema />
              <div id="sesion-staff" />
            </nav>
          </div>
        </header>
        {/* Fundido suave al navegar entre páginas (sin efecto en navegadores que no lo soportan) */}
        <ViewTransition>{children}</ViewTransition>
        <footer className="pie">
          <div className="pie-in">
            <span><strong>{ORGANIZA}</strong></span>
            <span>{DIRECCION}</span>
          </div>
        </footer>
      </body>
    </html>
  );
}
