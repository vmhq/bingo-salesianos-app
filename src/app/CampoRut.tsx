"use client";

import { useState } from "react";
import { formatearRutParcial, normalizarRut } from "@/lib/rut";
import Icono from "./Icono";

/**
 * Input de RUT que se formatea mientras se escribe (12.345.678-9) y muestra un check
 * cuando el dígito verificador es válido. Funciona controlado (value + onChange) o no controlado.
 */
export default function CampoRut({
  value, onChange, onBlur, id, name, required, placeholder = "12.345.678-9", invalido, etiqueta, descritoPor,
}: {
  value?: string;
  onChange?: (v: string) => void;
  onBlur?: () => void;
  id?: string;
  name?: string;
  required?: boolean;
  placeholder?: string;
  invalido?: boolean;
  /** aria-label cuando no hay <label> asociado */
  etiqueta?: string;
  /** id del mensaje de error asociado */
  descritoPor?: string;
}) {
  const [interno, setInterno] = useState("");
  const valor = value ?? interno;
  const valido = !!normalizarRut(valor);

  return (
    <div className="campo">
      <input
        id={id} name={name} required={required} placeholder={placeholder} aria-label={etiqueta}
        inputMode="text" autoComplete="off" autoCapitalize="characters" spellCheck={false}
        value={valor}
        onChange={(e) => {
          const v = formatearRutParcial(e.target.value);
          if (value === undefined) setInterno(v);
          onChange?.(v);
        }}
        onBlur={onBlur}
        aria-invalid={invalido || undefined}
        aria-describedby={descritoPor}
      />
      {valido && <span className="campo-ok"><Icono nombre="checkCirculo" etiqueta="RUT válido" /></span>}
    </div>
  );
}
