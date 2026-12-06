// Módulo puro (sin server-only ni BD) para poder probarlo con node:test.

/**
 * Celda de un CSV separado por ";". Los textos que Excel o Sheets tomarían por fórmula
 * (empiezan con = + - @, tabulación o retorno) llevan un apóstrofo delante: vienen de formularios
 * públicos (nombre del alumno) y se ejecutarían al abrir el archivo.
 */
export function celdaCsv(v: unknown): string {
  let s = String(v ?? "");
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
