import { esCursoValido, GRUPOS_CURSOS } from "@/lib/cursos";

/** Lista desplegable de cursos (agrupada por HC / TP). Sirve en formularios controlados o no controlados. */
export default function SelectorCurso(props: {
  id: string;
  name?: string;
  required?: boolean;
  value?: string;
  /** valor inicial en modo no controlado (si no es un curso válido, queda sin elegir) */
  defaultValue?: string;
  onChange?: (v: string) => void;
}) {
  const controlado = props.value !== undefined;
  return (
    <select
      id={props.id}
      name={props.name}
      required={props.required}
      {...(controlado ? { value: props.value } : { defaultValue: props.defaultValue && esCursoValido(props.defaultValue) ? props.defaultValue : "" })}
      onChange={props.onChange ? (e) => props.onChange!(e.target.value) : undefined}
    >
      <option value="" disabled={props.required}>— Elige el curso —</option>
      {GRUPOS_CURSOS.map((g) => (
        <optgroup key={g.grupo} label={g.grupo}>
          {g.cursos.map((c) => <option key={c} value={c}>{c}</option>)}
        </optgroup>
      ))}
    </select>
  );
}
