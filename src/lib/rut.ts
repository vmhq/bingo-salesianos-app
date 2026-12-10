// Utilidades de RUT chileno (módulo 11)

export function limpiarRut(input: string): string {
  return input.replace(/[^0-9kK]/g, "").toUpperCase();
}

export function calcularDv(cuerpo: string): string {
  let suma = 0;
  let mult = 2;
  for (let i = cuerpo.length - 1; i >= 0; i--) {
    suma += Number(cuerpo[i]) * mult;
    mult = mult === 7 ? 2 : mult + 1;
  }
  const res = 11 - (suma % 11);
  if (res === 11) return "0";
  if (res === 10) return "K";
  return String(res);
}

/** Devuelve el RUT normalizado ("12345678-K") o null si no es válido. */
export function normalizarRut(input: string): string | null {
  const limpio = limpiarRut(input);
  if (limpio.length < 2) return null;
  const cuerpo = limpio.slice(0, -1).replace(/^0+/, "");
  const dv = limpio.slice(-1);
  if (!/^\d{6,8}$/.test(cuerpo)) return null;
  if (calcularDv(cuerpo) !== dv) return null;
  return `${cuerpo}-${dv}`;
}

/** "12345678-K" -> "12.345.678-K" */
export function formatearRut(rut: string): string {
  const [cuerpo, dv] = rut.split("-");
  if (!cuerpo || !dv) return rut;
  return `${cuerpo.replace(/\B(?=(\d{3})+(?!\d))/g, ".")}-${dv}`;
}

/**
 * Formatea un RUT mientras se escribe: "123456785" -> "12.345.678-5".
 * Toma el último carácter como dígito verificador, descarta K que no estén al final
 * y corta en 9 caracteres (8 del cuerpo + DV). No valida: para eso está normalizarRut.
 */
export function formatearRutParcial(input: string): string {
  const limpio = limpiarRut(input);
  const dv = limpio.slice(-1);
  const cuerpo = limpio.slice(0, -1).replace(/K/g, "");
  const total = (cuerpo + dv).slice(0, 9);
  if (total.length <= 1) return total;
  return `${total.slice(0, -1).replace(/\B(?=(\d{3})+(?!\d))/g, ".")}-${total.slice(-1)}`;
}
