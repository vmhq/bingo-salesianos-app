// Módulo puro (sin server-only ni BD) para poder probarlo con node:test.

/** true si el código corre en Cloudflare Workers (allí navigator.userAgent es fijo). */
export function enCloudflareWorkers(): boolean {
  return typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";
}

/**
 * IP del cliente según el entorno. En Cloudflare solo se confía en `cf-connecting-ip`, porque
 * Cloudflare la sobrescribe siempre y NO borra un `x-real-ip` inventado por el cliente (que
 * permitiría saltarse el límite de peticiones). En desarrollo local (`next dev`) se aceptan las
 * cabeceras habituales de proxy local.
 */
export function ipDesdeCabeceras(cabeceras: { get(nombre: string): string | null }, enCloudflare: boolean): string {
  const ip = enCloudflare
    ? cabeceras.get("cf-connecting-ip")
    : cabeceras.get("x-real-ip") || cabeceras.get("x-forwarded-for")?.split(",")[0];
  return (ip || "desconocida").trim().slice(0, 64);
}
