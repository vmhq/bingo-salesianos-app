import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { config } from "./config";

let cliente: SupabaseClient | null = null;

export function db(): SupabaseClient {
  if (!cliente) {
    cliente = createClient(config.supabaseUrl(), config.supabaseSecret(), {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return cliente;
}

export type TipoEntrada = "carton" | "ingreso";

export type Alumno = {
  id: string;
  rut: string;
  nombre: string;
  curso: string;
  qr_token: string;
};

export type ResumenAlumno = Alumno & {
  pagadas: number;
  entregadas: number;
  ingresados: number;
  /** entradas presenciales (solo ingreso, 1 persona c/u) */
  presenciales: number;
  emails: string | null;
  created_at: string;
};

export type Compra = {
  id: string;
  alumno_id: string | null;
  tipo_entrada: TipoEntrada;
  cantidad: number;
  precio_unitario: number;
  monto: number;
  comprador_nombre: string;
  comprador_email: string | null;
  comprador_telefono: string | null;
  estado: "pendiente" | "pagado" | "rechazado" | "expirado" | "reembolsado";
  mp_preference_id: string | null;
  mp_payment_id: string | null;
  mp_status: string | null;
  pagado_at: string | null;
  email_enviado_at: string | null;
  email_error: string | null;
  medio_pago: "mercadopago" | "efectivo" | "pos";
  referencia: string | null;
  registrado_por: string | null;
  mp_order_id: string | null;
  entregar_al_pagar: boolean;
  /** pago registrado, pero el correo no está autorizado para el RUT: no se muestra ni envía el QR */
  qr_retenido: boolean;
  created_at: string;
};

export async function resumenPorId(alumnoId: string | null): Promise<ResumenAlumno | null> {
  if (!alumnoId) return null;
  const { data, error } = await db().from("resumen_alumnos").select("*").eq("id", alumnoId).maybeSingle();
  if (error) throw error;
  return data as ResumenAlumno | null;
}

export async function resumenPorToken(token: string): Promise<ResumenAlumno | null> {
  if (!/^[a-f0-9]{32}$/.test(token)) return null;
  const { data, error } = await db().from("resumen_alumnos").select("*").eq("qr_token", token).maybeSingle();
  if (error) throw error;
  return data as ResumenAlumno | null;
}

export async function resumenPorRut(rut: string): Promise<ResumenAlumno | null> {
  const { data, error } = await db().from("resumen_alumnos").select("*").eq("rut", rut).maybeSingle();
  if (error) throw error;
  return data as ResumenAlumno | null;
}

export async function registrarEvento(origen: string, paymentId: string | null, resultado: string, detalle?: unknown) {
  try {
    await db().from("eventos_pago").insert({ origen, payment_id: paymentId, resultado, detalle: detalle ?? null });
  } catch (e) {
    console.error("No se pudo registrar evento", e);
  }
}

export type Estadisticas = {
  vendidas: number; presenciales: number; reservadas: number; recaudado: number; compras: number; alumnos: number;
  entregadas: number; ingresados: number; correos_fallidos: number; retenidas: number; pendientes: number; reembolsadas: number;
  por_medio: Partial<Record<MedioPago, { entradas: number; monto: number }>>;
  hoy_por_medio: Partial<Record<MedioPago, { entradas: number; monto: number; ventas: number }>>;
};

export type MedioPago = "mercadopago" | "efectivo" | "pos";
export const NOMBRE_MEDIO: Record<MedioPago, string> = { mercadopago: "Mercado Pago", efectivo: "Efectivo", pos: "POS" };

export async function estadisticas(reservaMin: number): Promise<Estadisticas> {
  const { data, error } = await db().rpc("estadisticas", { p_reserva_min: reservaMin });
  if (error) throw error;
  return data as Estadisticas;
}

/** Correos autorizados de un alumno (el de la primera compra pagada + los que agregue el admin). */
export async function correosAutorizados(alumnoId: string): Promise<string[]> {
  const { data, error } = await db().from("correos_autorizados").select("email").eq("alumno_id", alumnoId).order("created_at");
  if (error) throw error;
  return (data || []).map((f) => f.email as string);
}
