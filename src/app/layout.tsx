import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { headers } from "next/headers";
import Link from "next/link";
import { ViewTransition } from "react";
import { config } from "@/lib/config";
import { nonceDePolitica } from "@/lib/csp";
import "./globals.css";
import NavSitio from "./NavSitio";
import SelectorTema, { scriptTema } from "./SelectorTema";

// Fuentes servidas desde el propio sitio (next/font): sin pedir nada a Google desde el navegador
// y sin salto de diseño mientras cargan. Geist y Geist Mono (licencia OFL) dan el aire de vercel.com.
// Las variables llevan nombre propio para no chocar con --font-sans/--font-mono de Kumo (Tailwind).
const sans = Geist({ subsets: ["latin"], variable: "--fuente-geist", display: "swap" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--fuente-geist-mono", display: "swap" });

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
    { media: "(prefers-color-scheme: light)", color: "#fafafa" },
    { media: "(prefers-color-scheme: dark)", color: "#000000" },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const nombre = config.evento.nombre;
  // Nonce de la CSP (lo pone worker-cloudflare.ts en la petición). Leer las cabeceras además obliga a
  // renderizar cada página por petición: una página estática no podría llevar un nonce nuevo.
  const nonce = nonceDePolitica((await headers()).get("content-security-policy"));
  return (
    <html lang="es" className={`${sans.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: scriptTema }} />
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
