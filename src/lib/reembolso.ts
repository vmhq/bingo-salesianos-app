// Módulo puro (sin server-only ni BD): lo usan el servidor y el panel de /admin.

import { contar } from "./plural.ts";

type CompraReembolso = {
  estado: string;
  medio_pago: string;
  mp_payment_id: string | null;
  tipo_entrada: string;
  cantidad: number;
};

/** Devuelve por qué la compra no se puede reembolsar desde el panel, o null si se puede. */
export function motivoNoReembolsable(c: Pick<CompraReembolso, "estado" | "medio_pago" | "mp_payment_id">): string | null {
  if (c.medio_pago !== "mercadopago") return "Solo se pueden reembolsar compras online de Mercado Pago.";
  if (c.estado !== "pagado") return "Solo se pueden reembolsar compras pagadas.";
  if (!c.mp_payment_id) return "La compra no tiene un pago de Mercado Pago asociado.";
  return null;
}

/** Aviso si, sin esta compra, lo ya entregado o ingresado superaría lo que queda pagado (null si no). */
export function avisoEntradasUsadas(
  alumno: { pagadas: number; presenciales: number; entregadas: number; ingresados: number },
  c: Pick<CompraReembolso, "tipo_entrada" | "cantidad"> & { qr_retenido?: boolean },
): string | null {
  // Una compra retenida no sumaba al saldo utilizable en puerta, así que reembolsarla no reduce entradas activas
  if (c.qr_retenido) return null;
  const cartones = alumno.pagadas - (c.tipo_entrada === "carton" ? c.cantidad : 0);
  const presenciales = alumno.presenciales - (c.tipo_entrada === "ingreso" ? c.cantidad : 0);
  if (alumno.entregadas <= cartones && alumno.ingresados <= cartones * 2 + presenciales) return null;
  return `Este RUT ya usó entradas: ${contar(alumno.entregadas, "cartón entregado", "cartones entregados")} y ${contar(alumno.ingresados, "persona ingresada", "personas ingresadas")}. ` +
    `Con el reembolso le quedarían ${contar(cartones, "cartón", "cartones")} y ${contar(cartones * 2 + presenciales, "persona permitida", "personas permitidas")}. ¿Reembolsar de todos modos?`;
}
