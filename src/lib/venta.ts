import "server-only";
import { config } from "./config";
import { db } from "./db";
import { estadoVenta, leerPeriodo, type EstadoVenta, type PeriodoVenta } from "./periodo-venta";

const CLAVE = "venta_periodo";

export async function periodoVenta(): Promise<PeriodoVenta> {
  const { data, error } = await db().from("configuracion").select("valor").eq("clave", CLAVE).maybeSingle();
  if (error) throw error;
  return leerPeriodo(data?.valor);
}

export async function guardarPeriodoVenta(periodo: PeriodoVenta, quien: string) {
  const { error } = await db().from("configuracion").upsert({
    clave: CLAVE, valor: periodo, updated_at: new Date().toISOString(), updated_by: quien,
  });
  if (error) throw error;
}

/** Estado de la venta online según VENTAS_ABIERTAS y las fechas de /admin. */
export async function ventaActual(): Promise<{ estado: EstadoVenta; periodo: PeriodoVenta }> {
  const periodo = await periodoVenta();
  return { estado: estadoVenta(config.ventasAbiertas, periodo), periodo };
}
