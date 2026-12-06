import "server-only";
import { config } from "./config";
import { db } from "./db";

export const PRECIO_MIN = 100;
export const PRECIO_MAX = 1_000_000;

/** online = entrada con cartón (2 personas); presencial = solo ingreso (1 persona), efectivo o POS */
export type TipoPrecio = "online" | "presencial";
const CLAVE: Record<TipoPrecio, string> = { online: "precio_entrada", presencial: "precio_presencial" };

/** Precio vigente (CLP), editable desde /admin. Si no hay valor en la BD usa PRECIO_ENTRADA. */
export async function precioActual(tipo: TipoPrecio = "online"): Promise<number> {
  const v = Number(await db().obtenerConfiguracion(CLAVE[tipo]));
  return Number.isInteger(v) && v >= PRECIO_MIN ? v : config.precio;
}

export async function precios(): Promise<Record<TipoPrecio, number>> {
  const [online, presencial] = await Promise.all([precioActual("online"), precioActual("presencial")]);
  return { online, presencial };
}

export async function guardarPrecio(tipo: TipoPrecio, precio: number, quien: string) {
  await db().guardarConfiguracion(CLAVE[tipo], precio, quien);
}
