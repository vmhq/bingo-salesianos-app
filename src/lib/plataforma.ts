// Módulo puro (sin server-only ni BD) para poder probarlo con node:test.

/** true si el código corre en Cloudflare Workers (allí navigator.userAgent es fijo). */
export function enCloudflareWorkers(): boolean {
  return typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";
}

/**
 * IP del cliente según la plataforma. Solo se confía en la cabecera que fija la propia plataforma,
 * porque las demás las puede inventar el cliente (y saltarse el límite de peticiones):
 * - Cloudflare: cf-connecting-ip (Cloudflare la sobrescribe siempre; NO borra un x-real-ip falso).
 * - Vercel: x-real-ip / x-forwarded-for (las fija Vercel).
 */
export function ipDesdeCabeceras(cabeceras: { get(nombre: string): string | null }, enCloudflare: boolean): string {
  const ip = enCloudflare
    ? cabeceras.get("cf-connecting-ip")
    : cabeceras.get("x-real-ip") || cabeceras.get("x-forwarded-for")?.split(",")[0];
  return (ip || "desconocida").trim().slice(0, 64);
}
