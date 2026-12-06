/**
 * Límites de monto del POS Point de Mercado Pago en Chile (CLP).
 * La API Orders acepta montos menores y la orden llega al terminal, pero el pago falla ahí.
 * Fuente: https://www.mercadopago.cl/ayuda/620 (pago mínimo $1.000, máximo $11.000.000).
 *
 * Módulo puro: lo usan el servidor y la pantalla de venta presencial.
 */
export const MONTO_MINIMO_POINT = 1_000;
export const MONTO_MAXIMO_POINT = 11_000_000;
/** Tope por compra en la tabla `compras` (check `cantidad between 1 and 50` en 0001_esquema.sql). */
export const MAX_CANTIDAD_COMPRA = 50;

const clp = (n: number) => `$${n.toLocaleString("es-CL")}`;

/** Devuelve el motivo si el monto no se puede cobrar en el POS Point, o null si está bien. */
export function errorMontoPoint(monto: number): string | null {
  if (!Number.isInteger(monto) || monto < MONTO_MINIMO_POINT) {
    return `El POS Point no cobra montos menores a ${clp(MONTO_MINIMO_POINT)} (el total es ${clp(monto)}). Sube la cantidad o cobra en efectivo.`;
  }
  if (monto > MONTO_MAXIMO_POINT) {
    return `El POS Point no cobra montos mayores a ${clp(MONTO_MAXIMO_POINT)}. Divide el cobro en partes.`;
  }
  return null;
}
