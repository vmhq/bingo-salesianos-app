// Módulo puro (sin server-only ni BD) para poder probarlo con node:test.

function host(valor: string): string | null {
  try {
    return new URL(valor).host.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Defensa contra CSRF: la cookie de sesión es SameSite=Lax, que NO protege de otros subdominios
 * del mismo dominio (son "same-site"). El navegador envía Origin en todo POST y una página ajena no
 * puede falsificarla, así que una petición cuyo Origin no sea este sitio se trata como sin sesión.
 * Sin cabecera Origin (navegación normal, GET del mismo sitio, cron, curl) se deja pasar.
 */
export function origenConfiable(origin: string | null, hostPeticion: string | null, baseUrl: string): boolean {
  if (origin === null) return true;
  const h = host(origin); // "null" (origen opaco) o un valor raro no se puede leer: se rechaza
  if (!h) return false;
  return h === hostPeticion?.trim().toLowerCase() || h === host(baseUrl);
}
