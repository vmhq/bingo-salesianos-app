// Worker de Cloudflare: reutiliza el que genera OpenNext y le agrega los crons de conciliación.
// @ts-ignore: .open-next/worker.js se genera al compilar (npm run deploy / npm run preview)
import { default as handler } from "./.open-next/worker.js";
import { modoPorCron } from "./src/lib/conciliacion";

type Env = { BASE_URL?: string; CRON_SECRET?: string };
type Contexto = { waitUntil(promesa: Promise<unknown>): void };
/** Evento de un Cron Trigger: `cron` es el horario de wrangler.jsonc que lo disparó. */
type EventoCron = { cron?: string };

export default {
  fetch: handler.fetch,

  /**
   * Cron Triggers de wrangler.jsonc: llaman a la misma ruta protegida que usa el cron de Vercel.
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
