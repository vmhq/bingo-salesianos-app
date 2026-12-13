export const MAX_NOMBRE_OPERADOR = 30;

export function nombreOperador(valor: unknown): string {
  if (typeof valor !== "string") return "";
  const nombre = valor.trim().replace(/\s+/g, " ");
  return nombre.length <= MAX_NOMBRE_OPERADOR && /\p{L}/u.test(nombre) ? nombre : "";
}
