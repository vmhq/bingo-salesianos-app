// Worker de Cloudflare: reutiliza el que genera OpenNext, exporta el Durable Object BingoDB
// y agrega los crons de conciliación.
// @ts-ignore: .open-next/worker.js se genera al compilar (bun run deploy / bun run preview)
import { default as handler } from "./.open-next/worker.js";
import { modoPorCron } from "./src/lib/conciliacion";
import { nuevoNonce, politicaCsp } from "./src/lib/csp";
export { BingoDB } from "./src/bd/durable-object";

type Env = { BASE_URL?: string; CRON_SECRET?: string };
type Contexto = { waitUntil(promesa: Promise<unknown>): void };
/** Evento de un Cron Trigger: `cron` es el horario de wrangler.jsonc que lo disparó. */
type EventoCron = { cron?: string };

/**
 * CSP con nonce nuevo en cada petición (los archivos estáticos los sirve Cloudflare sin pasar por aquí).
 * Next.js lee el nonce desde la cabecera Content-Security-Policy de la PETICIÓN y lo agrega a sus scripts;
 * la misma política va en la respuesta y reemplaza la de respaldo de next.config.ts. Se hace aquí y no en un
 * proxy de Next porque en Next 16 el proxy corre solo en Node, que OpenNext soporta en Cloudflare a modo
 * experimental. Una cabecera CSP enviada por el cliente se sobrescribe.
 */
async function conCsp(req: Request, env: Env, ctx: Contexto): Promise<Response> {
  const politica = politicaCsp({ nonce: nuevoNonce() });
  const cabeceras = new Headers(req.headers);
  cabeceras.set("content-security-policy", politica);
  cabeceras.delete("content-security-policy-report-only");
  const res: Response = await handler.fetch(new Request(req, { headers: cabeceras }), env, ctx);
  // Las cabeceras de una respuesta pueden ser inmutables: se copia antes de modificarlas
  const respuesta = new Response(res.body, res);
  respuesta.headers.set("Content-Security-Policy", politica);
  return respuesta;
}

export default {
  fetch: conCsp,

  /**
   * Cron Triggers de wrangler.jsonc: llaman a la ruta protegida de conciliación.
   * El de cada 10 minutos pide el modo rápido; el diario, el completo (ver src/lib/conciliacion.ts).
   */
  async scheduled(evento: EventoCron, env: Env, ctx: Contexto) {
    const modo = modoPorCron(evento.cron);
    const url = new URL(`/api/cron/conciliar?modo=${modo}`, env.BASE_URL || "https://localhost");
    const res = await handler.fetch(
      new Request(url, { headers: { authorization: `Bearer ${env.CRON_SECRET || ""}` } }),
      env,
      ctx,
    );
    const cuerpo = await res.text();
    if (!res.ok) throw new Error(`Cron conciliar (${modo}) ${res.status}: ${cuerpo.slice(0, 300)}`);
    console.log(`Cron conciliar (${modo})`, cuerpo);
  },
};
