import "server-only";
import { config } from "./config";
import { db } from "./db";
import { estadoVenta, leerPeriodo, type EstadoVenta, type PeriodoVenta } from "./periodo-venta";

const CLAVE = "venta_periodo";

export async function periodoVenta(): Promise<PeriodoVenta> {
  return leerPeriodo(await db().obtenerConfiguracion(CLAVE));
}

export async function guardarPeriodoVenta(periodo: PeriodoVenta, quien: string) {
  await db().guardarConfiguracion(CLAVE, periodo, quien);
}

/** Estado de la venta online según VENTAS_ABIERTAS y las fechas de /admin. */
export async function ventaActual(): Promise<{ estado: EstadoVenta; periodo: PeriodoVenta }> {
  const periodo = await periodoVenta();
  return { estado: estadoVenta(config.ventasAbiertas, periodo), periodo };
}
