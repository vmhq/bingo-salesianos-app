// Módulo puro: lo usan el servidor, los componentes de cliente y las pruebas.

/** Cantidad con su texto concordado: contar(1, "cartón", "cartones") → "1 cartón". */
export function contar(n: number, singular: string, plural: string): string {
  return `${n.toLocaleString("es-CL")} ${segun(n, singular, plural)}`;
}

/** Solo el texto concordado, para cuando el número se muestra aparte. */
export function segun(n: number, singular: string, plural: string): string {
  return n === 1 ? singular : plural;
}
