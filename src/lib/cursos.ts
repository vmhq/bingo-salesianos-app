/**
 * Cursos válidos de Salesianos Alameda. El curso se elige de esta lista (no se escribe a mano)
 * para que los datos queden uniformes.
 * - 7º y 8º Básico: A–D (se agrupan en HC, pero su nombre no lleva "HC").
 * - 1º a 4º Medio HC: A–D.
 * - 1º a 4º Medio TP: A–E.
 * Formato: "1º Medio C HC" (número, nivel, letra y al final la modalidad).
 */
const letras = (hasta: string) => "ABCDE".slice(0, "ABCDE".indexOf(hasta) + 1).split("");
const MEDIOS = ["1º", "2º", "3º", "4º"];

export type GrupoCursos = { grupo: string; cursos: string[] };

export const GRUPOS_CURSOS: GrupoCursos[] = [
  {
    grupo: "Humanista-Científico (HC)",
    cursos: [
      ...["7º", "8º"].flatMap((n) => letras("D").map((l) => `${n} Básico ${l}`)),
      ...MEDIOS.flatMap((n) => letras("D").map((l) => `${n} Medio ${l} HC`)),
    ],
  },
  {
    grupo: "Técnico-Profesional (TP)",
    cursos: MEDIOS.flatMap((n) => letras("E").map((l) => `${n} Medio ${l} TP`)),
  },
];

export const CURSOS: string[] = GRUPOS_CURSOS.flatMap((g) => g.cursos);
const SET = new Set(CURSOS);

export function esCursoValido(curso: string): boolean {
  return SET.has(curso);
}
