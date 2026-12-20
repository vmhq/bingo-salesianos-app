import "server-only";
import { config } from "./config";
import { db } from "./db";
import { enCloudflareWorkers, ipDesdeCabeceras } from "./plataforma";

/** IP del cliente, leída de la cabecera que fija Cloudflare (o proxy local en desarrollo). */
export function ipCliente(req: Request): string {
  return ipDesdeCabeceras(req.headers, enCloudflareWorkers());
}

/**
 * Límite de peticiones por clave (atómico en la BD). Si la BD falla, deja pasar (no se bloquean
 * ventas por un error del limitador), pero queda en el log.
 */
export async function permitirPeticion(clave: string, max: number, ventanaMin: number): Promise<boolean> {
  try {
    return await db().permitirPeticion(clave, max, ventanaMin);
  } catch (error) {
    console.error("permitir_peticion", clave, error);
    return true;
  }
}

/** Clave pública de Turnstile para enviar al cliente; vacía si falta cualquiera de las dos variables. */
export function siteKeyCaptcha(): string {
  return config.turnstileSecretKey() ? config.turnstileSiteKey() : "";
}

/** CAPTCHA (Cloudflare Turnstile): activo solo si están TURNSTILE_SECRET_KEY y TURNSTILE_SITE_KEY. */
export function captchaActivo(): boolean {
  return !!siteKeyCaptcha();
}

/**
 * Verifica el token de Turnstile. Si Cloudflare no responde, por defecto deja pasar (falla abierta) para
 * no frenar ventas: el límite por IP sigue protegiendo. Con `fallaAbierta: false` (login) se rechaza.
 */
export async function verificarCaptcha(
  token: string | undefined, ip: string, { fallaAbierta = true }: { fallaAbierta?: boolean } = {},
): Promise<boolean> {
  if (!captchaActivo()) return true;
  if (!token || token.length > 2048) return false;
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: new URLSearchParams({ secret: config.turnstileSecretKey(), response: token, remoteip: ip }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`siteverify ${res.status}`);
    const d = (await res.json()) as { success?: boolean };
    return d.success === true;
  } catch (e) {
    console.error("verificarCaptcha", e);
    return fallaAbierta;
  }
}
