import type { NextConfig } from "next";

/** Cabeceras de seguridad para todas las páginas */
const seguridad = [
  // Restringe orígenes externos y evita clickjacking (compatible con Next.js, Turnstile, Google Fonts y cámara QR)
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      "img-src 'self' data: blob:",
      "media-src 'self' blob:",
      "frame-src https://challenges.cloudflare.com",
      "connect-src 'self' https://challenges.cloudflare.com",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "object-src 'none'",
      "form-action 'self'",
    ].join("; "),
  },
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
