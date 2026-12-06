/** true si el correo de la compra sigue autorizado para el RUT (el admin puede haberlo quitado después de pagar). */
export function correoVigente(email: string | null, autorizados: string[]): boolean {
  return !!email && autorizados.includes(email.toLowerCase());
}

/**
 * true si la compra es la primera pagada del RUT (ninguna otra se pagó antes o al mismo tiempo).
 * Solo esa muestra el QR en la página de retorno: en las siguientes, quien paga podría haber escrito
 * un correo autorizado que no es suyo, así que el QR (que cubre todas las entradas) va solo por correo.
 */
export function esPrimeraCompraPagada(
  compra: { id: string; pagado_at: string | null },
  pagadas: { id: string; pagado_at: string | null }[],
): boolean {
  if (!compra.pagado_at) return false;
  const propia = Date.parse(compra.pagado_at);
  return !pagadas.some((o) => o.id !== compra.id && !(o.pagado_at && Date.parse(o.pagado_at) > propia));
}

/**
 * Datos para armar un reenvío de QR a un correo autorizado.
 * Si el correo fue autorizado manualmente en /admin sin haber hecho una compra propia,
 * igual puede reenviar el QR (sin fila de "Esta compra").
 */
export function datosReenvio<T extends string>(
  compra: { comprador_nombre: string; cantidad: number; tipo_entrada: T } | undefined,
): { compradorNombre: string; cantidadCompra: number; tipo?: T } {
  if (!compra) return { compradorNombre: "", cantidadCompra: 0 };
  return { compradorNombre: compra.comprador_nombre, cantidadCompra: compra.cantidad, tipo: compra.tipo_entrada };
}
