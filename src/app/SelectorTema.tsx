"use client";

import { useEffect, useState } from "react";

type Tema = "sistema" | "claro" | "oscuro";
const CLAVE = "tema";

/**
 * Script en línea que se ejecuta antes de pintar la página para aplicar el tema guardado
 * (data-tema para globals.css y data-mode para Kumo) y evitar el "parpadeo" de colores al cargar.
 */
export const scriptTema = `try{var r=document.documentElement,t=localStorage.getItem("${CLAVE}");if(t==="claro"||t==="oscuro"){r.dataset.tema=t;r.dataset.mode=t==="oscuro"?"dark":"light"}else{r.dataset.mode=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}}catch(e){}`;

function aplicar(tema: Tema) {
  const raiz = document.documentElement;
  if (tema === "sistema") {
    delete raiz.dataset.tema;
    const oscuro = typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;
    raiz.dataset.mode = oscuro ? "dark" : "light";
  } else {
    raiz.dataset.tema = tema;
    raiz.dataset.mode = tema === "oscuro" ? "dark" : "light";
  }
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

  useEffect(() => {
    if (tema !== "sistema" || typeof window === "undefined") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const sincronizar = () => {
      document.documentElement.dataset.mode = mq.matches ? "dark" : "light";
    };
    sincronizar();
    mq.addEventListener("change", sincronizar);
    return () => mq.removeEventListener("change", sincronizar);
  }, [tema]);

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
