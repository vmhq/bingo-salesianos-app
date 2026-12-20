import type { NextConfig } from "next";
import { politicaCsp } from "./src/lib/csp";

/** Cabeceras de seguridad para todas las páginas */
const seguridad = [
  // Política de respaldo (con 'unsafe-inline'): en Cloudflare, worker-cloudflare.ts la reemplaza en cada
  // respuesta por una con nonce. `next dev` agrega 'unsafe-eval', que React usa solo en desarrollo.
  { key: "Content-Security-Policy", value: politicaCsp({ desarrollo: process.env.NODE_ENV !== "production" }) },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // La cámara solo la usa el escáner de /staff (mismo sitio); el resto queda bloqueado
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

/** Páginas privadas o con datos de alumnos: que no las indexen buscadores ni envíen la URL como referer */
const privado = [
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
  { key: "Referrer-Policy", value: "no-referrer" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      { source: "/:path*", headers: seguridad },
      ...["/entrada/:path*", "/compra/:path*", "/admin/:path*", "/admin", "/staff/:path*", "/staff", "/api/:path*"]
        .map((source) => ({ source, headers: privado })),
    ];
  },
};

export default nextConfig;
