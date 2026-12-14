export const MAX_NOMBRE_OPERADOR = 30;

export function nombreOperador(valor: unknown): string {
  if (typeof valor !== "string") return "";
  const nombre = valor.trim().replace(/\s+/g, " ");
  if (nombre.length > MAX_NOMBRE_OPERADOR) return "";
  const letras = nombre.match(/\p{L}/gu);
  return letras && letras.length >= 3 ? nombre : "";
}
