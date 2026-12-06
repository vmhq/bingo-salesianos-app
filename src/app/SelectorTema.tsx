"use client";

import { useEffect, useState } from "react";

type Tema = "sistema" | "claro" | "oscuro";
const CLAVE = "tema";

/**
 * Script en línea que se ejecuta antes de pintar la página para aplicar el tema guardado
 * y evitar el "parpadeo" de colores al cargar.
 */
export const scriptTema = `try{var t=localStorage.getItem("${CLAVE}");if(t==="claro"||t==="oscuro")document.documentElement.dataset.tema=t}catch(e){}`;

function aplicar(tema: Tema) {
  const raiz = document.documentElement;
  if (tema === "sistema") delete raiz.dataset.tema;
  else raiz.dataset.tema = tema;
  try {
    if (tema === "sistema") localStorage.removeItem(CLAVE);
    else localStorage.setItem(CLAVE, tema);
  } catch {
    // almacenamiento bloqueado (modo privado): el tema solo dura esta visita
  }
}

const OPCIONES: { tema: Tema; etiqueta: string; icono: React.ReactNode }[] = [
  {
    tema: "sistema",
    etiqueta: "Según el dispositivo",
    icono: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="2" y="4" width="20" height="13" rx="2" />
        <path d="M8 21h8M12 17v4" />
      </svg>
    ),
  },
  {
    tema: "claro",
    etiqueta: "Modo día",
    icono: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
      </svg>
    ),
  },
  {
    tema: "oscuro",
    etiqueta: "Modo oscuro",
    icono: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
      </svg>
    ),
  },
];

/** Botones circulares para elegir el tema: seguir al dispositivo, día u oscuro. */
export default function SelectorTema() {
  const [tema, setTema] = useState<Tema>("sistema");

  useEffect(() => {
    const t = document.documentElement.dataset.tema;
    if (t === "claro" || t === "oscuro") setTema(t);
  }, []);

  return (
    <div className="tema" role="group" aria-label="Tema de colores">
      {OPCIONES.map((o) => (
        <button
          key={o.tema}
          type="button"
          title={o.etiqueta}
          aria-label={o.etiqueta}
          aria-pressed={tema === o.tema}
          onClick={() => {
            setTema(o.tema);
            aplicar(o.tema);
          }}
        >
          {o.icono}
        </button>
      ))}
    </div>
  );
}
