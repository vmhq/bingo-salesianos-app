"use client";

import { useState } from "react";
import { Combobox } from "@cloudflare/kumo/components/combobox";
import { CURSOS, esCursoValido } from "@/lib/cursos";

/**
 * Selector de cursos con búsqueda instantánea usando Kumo Combobox (para /admin y /staff).
 * Acepta modo controlado (`value`/`onChange`) o formulario con `name` + `defaultValue`.
 */
export default function SelectorCursoKumo(props: {
  id?: string;
  name?: string;
  required?: boolean;
  value?: string;
  defaultValue?: string;
  onChange?: (valor: string) => void;
}) {
  const controlado = props.value !== undefined;
  const [interno, setInterno] = useState(() =>
    props.defaultValue && esCursoValido(props.defaultValue) ? props.defaultValue : "",
  );
  const actual = controlado ? (props.value ?? "") : interno;

  function cambiar(nuevo: unknown) {
    const texto = typeof nuevo === "string" ? nuevo : "";
    if (!controlado) setInterno(texto);
    props.onChange?.(texto);
  }

  return (
    <div className="kumo-campo">
      {props.name && <input type="hidden" name={props.name} value={actual} required={props.required} />}
      <Combobox
        items={CURSOS}
        value={actual || null}
        onValueChange={cambiar}
        size="lg"
      >
        <Combobox.TriggerValue
          id={props.id}
          className="w-full"
          placeholder="— Elige o busca el curso —"
        />
        <Combobox.Content>
          <Combobox.Input placeholder="Buscar curso (ej: 3º Medio B, TP)…" />
          <Combobox.Empty>No se encontró ese curso.</Combobox.Empty>
          <Combobox.List>
            {(curso: string) => (
              <Combobox.Item key={curso} value={curso}>
                {curso}
              </Combobox.Item>
            )}
          </Combobox.List>
        </Combobox.Content>
      </Combobox>
    </div>
  );
}
