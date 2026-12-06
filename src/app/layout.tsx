import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { config } from "@/lib/config";
import "./globals.css";
import SelectorTema, { scriptTema } from "./SelectorTema";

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
    { media: "(prefers-color-scheme: dark)", color: "#151517" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const nombre = config.evento.nombre;
  return (
    <html lang="es" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: scriptTema }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,600;9..144,700&family=Inter:wght@400;500;600;700&display=swap"
        />
      </head>
      <body>
        <header className="topbar">
          <div className="topbar-in">
            <Link href="/" className="marca">
              <img src="/logo-salesianos-160.png" alt="Salesianos Alameda" width={32} height={40} className="logo-borde" />
              <span>{nombre}</span>
            </Link>
            <SelectorTema />
          </div>
        </header>
        {children}
        <footer className="pie">
          <div className="pie-in">
            <img src="/logo-salesianos-160.png" alt="" width={35} height={44} className="logo-borde" />
            <div>
              <strong>{ORGANIZA}</strong>
              {nombre}
              <span className="direccion">{DIRECCION}</span>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
