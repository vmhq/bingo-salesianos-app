"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/**
 * Enlaces de la cabecera para el sitio público. En /staff y /admin no se muestran: esas pantallas
 * tienen su propia navegación según la sesión.
 */
export default function NavSitio() {
  const ruta = usePathname();
  if (ruta.startsWith("/staff") || ruta.startsWith("/admin")) return null;
  return (
    <Link href="/reenviar" className="enlace-pildora" aria-current={ruta === "/reenviar" ? "page" : undefined}>
      Reenviar mi QR
    </Link>
  );
}
