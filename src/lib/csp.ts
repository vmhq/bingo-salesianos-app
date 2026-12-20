// Módulo puro (sin server-only ni BD) para poder probarlo con node:test. Lo usan next.config.ts
// (política de respaldo) y worker-cloudflare.ts (política con nonce por petición).

/** Turnstile (CAPTCHA) carga su script y su iframe desde este origen. */
const TURNSTILE = "https://challenges.cloudflare.com";

/** Nonce aleatorio de 128 bits en base64, distinto en cada petición. */
export function nuevoNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}

/**
 * Content-Security-Policy del sitio.
 * - Con `nonce` (producción en Cloudflare, ver worker-cloudflare.ts): solo corren los scripts que llevan ese
 *   nonce (Next.js lo agrega a los suyos al leerlo de la cabecera de la petición) y los que esos cargan
 *   ('strict-dynamic', p. ej. Turnstile). Un script inyectado por XSS no conoce el nonce y se bloquea.
 *   'self', el origen de Turnstile y 'unsafe-inline' quedan solo como respaldo para navegadores antiguos:
 *   los que entienden nonces y 'strict-dynamic' los ignoran.
 * - Sin `nonce` (`next dev` / `next start`, donde no corre el Worker): política de respaldo con 'unsafe-inline'.
 * - `desarrollo`: React usa eval() en `next dev` para reconstruir pilas de llamadas; nunca en producción.
 */
export function politicaCsp({ nonce, desarrollo = false }: { nonce?: string; desarrollo?: boolean } = {}): string {
  const scripts = nonce
    ? [`'nonce-${nonce}'`, "'strict-dynamic'", "'self'", TURNSTILE, "'unsafe-inline'"]
    : ["'self'", "'unsafe-inline'", TURNSTILE];
  if (desarrollo) scripts.push("'unsafe-eval'");
  return [
    "default-src 'self'",
    `script-src ${scripts.join(" ")}`,
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    `frame-src ${TURNSTILE}`,
    `connect-src 'self' ${TURNSTILE}`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "object-src 'none'",
    "form-action 'self'",
  ].join("; ");
}

/** Extrae el nonce de una política (lo que hace Next.js con la cabecera de la petición). */
export function nonceDePolitica(politica: string | null): string | undefined {
  return politica?.match(/'nonce-([A-Za-z0-9+/=]+)'/)?.[1];
}
