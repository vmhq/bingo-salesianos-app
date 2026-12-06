// Módulo puro (sin server-only ni BD) para poder probarlo con node:test.

function parsear(valor: string): URL | null {
  try {
    return new URL(valor);
  } catch {
    return null;
  }
}

/**
 * Defensa contra CSRF: la cookie de sesión es SameSite=Lax, que NO protege de otros subdominios
 * del mismo dominio (son "same-site"). El navegador envía Origin en todo POST y Fetch Metadata
 * (Sec-Fetch-Site / Sec-Fetch-Mode), que una página ajena no puede falsificar.
 * - Si viene Origin: debe coincidir exactamente en esquema y host con BASE_URL, o con el Host de
 *   la petición cuando es desarrollo local (localhost / 127.0.0.1) o mismo protocolo.
 * - Si viene Sec-Fetch-Site distinto de "same-origin" y "none": solo se permite en navegaciones
 *   GET de nivel superior (Sec-Fetch-Mode: navigate y sin Origin), para que abrir /admin o /staff
 *   desde un enlace externo o marcador siga funcionando.
 */
export function origenConfiable(
  origin: string | null,
  hostPeticion: string | null,
  baseUrl: string,
  secFetchSite: string | null = null,
  secFetchMode: string | null = null,
): boolean {
  if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
    if (origin !== null || secFetchMode !== "navigate") return false;
  }
  if (origin === null) return true;

  const o = parsear(origin); // "null" (origen opaco) o un valor raro no se puede leer: se rechaza
  if (!o) return false;
  const base = parsear(baseUrl);
  if (base && o.origin.toLowerCase() === base.origin.toLowerCase()) return true;

  const hReq = hostPeticion?.trim().toLowerCase();
  if (!hReq || o.host.toLowerCase() !== hReq) return false;
  // Si el host coincide con BASE_URL pero el esquema difiere (ej. http:// contra https://), se rechaza
  if (base && o.host.toLowerCase() === base.host.toLowerCase() && o.protocol !== base.protocol) return false;
  return true;
}
