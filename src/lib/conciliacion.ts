// Modos de la conciliación automática (módulo puro: lo usan el worker de Cloudflare, la ruta del cron y las pruebas).
//
// - rápido: cada 10 minutos, solo lo reciente. Recupera pronto un pago cuyo webhook se perdió
//   (y cuyo comprador cerró la pestaña antes de volver) y reintenta los correos recién fallados.
// - completo: una vez al día, los últimos 3 días, como siempre. También lo usan el botón de /admin y Vercel.

export type ModoConciliacion = "rapido" | "completo";

export type OpcionesConciliacion = {
  /** Compras pendientes/expiradas creadas en estas últimas horas que se consultan a Mercado Pago. */
  horasCompras: number;
  /** Máximo de compras consultadas por corrida (una llamada a Mercado Pago cada una, en serie). */
  maxCompras: number;
  /** Solo se reintentan correos de compras pagadas en estas últimas horas (null = todas). */
  horasCorreos: number | null;
  /** Máximo de correos reintentados por corrida. */
  maxCorreos: number;
};

export const OPCIONES: Record<ModoConciliacion, OpcionesConciliacion> = {
  rapido: { horasCompras: 2, maxCompras: 50, horasCorreos: 2, maxCorreos: 20 },
  completo: { horasCompras: 72, maxCompras: 500, horasCorreos: null, maxCorreos: 200 },
};

/**
 * Horarios de los Cron Triggers (UTC). Deben coincidir con "triggers.crons" de wrangler.jsonc
 * (lo comprueba tests/conciliacion.test.ts). El completo va a las 09:05 para no coincidir con
 * una corrida del rápido (que cae en minutos múltiplos de 10).
 */
export const CRON_RAPIDO = "*/10 * * * *";
export const CRON_COMPLETO = "5 9 * * *";

/** Modo según el Cron Trigger que disparó el worker. Ante un horario desconocido, el completo (lo de siempre). */
export function modoPorCron(cron: string | undefined): ModoConciliacion {
  return cron === CRON_RAPIDO ? "rapido" : "completo";
}

/** Modo pedido a la ruta del cron (?modo=rapido). Sin parámetro o desconocido, el completo (como el cron de Vercel). */
export function modoPorParametro(valor: string | null | undefined): ModoConciliacion {
  return valor === "rapido" ? "rapido" : "completo";
}
