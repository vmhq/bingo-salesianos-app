import "server-only";
import { armarRemitente } from "./remitente";
import { enCloudflareWorkers } from "./plataforma";
import { resolverZona } from "./periodo-venta";
import { MAX_CANTIDAD_COMPRA } from "./limites-point";

function env(nombre: string): string {
  return (process.env[nombre] || "").trim();
}

function req(nombre: string): string {
  const v = process.env[nombre];
  if (!v) throw new Error(`Falta la variable de entorno ${nombre}`);
  return v;
}

function num(nombre: string, def: number): number {
  const v = Number(process.env[nombre]);
  return Number.isFinite(v) && v > 0 ? v : def;
}

export const config = {
  get baseUrl(): string {
    const url =
      process.env.BASE_URL ||
      (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "") ||
      "";
    // En Cloudflare no hay URL automática: sin BASE_URL los QR apuntarían a localhost
    if (!url && enCloudflareWorkers()) throw new Error("Falta la variable de entorno BASE_URL");
    return (url || "http://localhost:3000").replace(/\/$/, "");
  },
  get evento() {
    return {
      nombre: process.env.EVENTO_NOMBRE || "Bingo Salesianos",
      fecha: process.env.EVENTO_FECHA || "",
      lugar: process.env.EVENTO_LUGAR || "",
    };
  },
  get precio(): number {
    return num("PRECIO_ENTRADA", 1000);
  },
  get maxPorCompra(): number {
    return Math.min(num("MAX_POR_COMPRA", 10), MAX_CANTIDAD_COMPRA);
  },
  get reservaMin(): number {
    return num("RESERVA_MINUTOS", 30);
  },
  /** Cierre manual de la venta online; las fechas se configuran en /admin (ver venta.ts) */
  get ventasAbiertas(): boolean {
    return process.env.VENTAS_ABIERTAS !== "false";
  },
  /** Zona en la que se escriben y muestran las fechas de la venta online */
  get zonaHoraria(): string {
    return resolverZona(process.env.ZONA_HORARIA);
  },
  supabaseUrl: () => req("SUPABASE_URL"),
  supabaseSecret: () => req("SUPABASE_SECRET_KEY"),
  mpAccessToken: () => req("MP_ACCESS_TOKEN"),
  mpWebhookSecret: () => process.env.MP_WEBHOOK_SECRET || "",
  /** Respaldo de Cloudflare Email (o el único proveedor fuera de Cloudflare) */
  resendKey: () => process.env.RESEND_API_KEY || "",
  /** "resend" = no usar Cloudflare Email aunque exista el binding (p. ej. si su beta falla) */
  emailProveedor: () => env("EMAIL_PROVEEDOR").toLowerCase(),
  /** Remitente: EMAIL_FROM_NOMBRE (opcional) + dirección de EMAIL_FROM ("Nombre <correo>" o solo el correo) */
  emailFrom: () => armarRemitente(process.env.EMAIL_FROM_NOMBRE, process.env.EMAIL_FROM),
  emailReplyTo: () => process.env.EMAIL_REPLY_TO || "",
  staffPassword: () => req("STAFF_PASSWORD"),
  adminPassword: () => req("ADMIN_PASSWORD"),
  sessionSecret: () => req("SESSION_SECRET"),
  cronSecret: () => process.env.CRON_SECRET || "",
  /** Clave pública de Turnstile leída en runtime (acepta TURNSTILE_SITE_KEY o NEXT_PUBLIC_TURNSTILE_SITE_KEY) */
  turnstileSiteKey: () => env("TURNSTILE_SITE_KEY") || env("NEXT_PUBLIC_TURNSTILE_SITE_KEY"),
  turnstileSecretKey: () => env("TURNSTILE_SECRET_KEY"),
};
