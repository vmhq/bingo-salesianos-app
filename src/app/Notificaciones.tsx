"use client";

import { useEffect, useState } from "react";
import Icono from "./Icono";

/** Avisos flotantes ("toasts") para confirmar acciones del panel sin mover el resto de la página. */
type Clase = "exito" | "error" | "aviso";
type Notificacion = { id: number; clase: Clase; texto: string };

const oyentes = new Set<(n: Notificacion) => void>();
let siguienteId = 1;

export function notificar(texto: string, clase: Clase = "exito") {
  const n = { id: siguienteId++, clase, texto };
  oyentes.forEach((o) => o(n));
}

const ICONO = { exito: "checkCirculo", error: "xCirculo", aviso: "alerta" } as const;

export default function Notificaciones() {
  const [lista, setLista] = useState<Notificacion[]>([]);

  useEffect(() => {
    const oyente = (n: Notificacion) => {
      setLista((l) => [...l.slice(-2), n]);
      // Los errores quedan más tiempo en pantalla para alcanzar a leerlos
      setTimeout(() => setLista((l) => l.filter((x) => x.id !== n.id)), n.clase === "error" ? 9000 : 5000);
    };
    oyentes.add(oyente);
    return () => { oyentes.delete(oyente); };
  }, []);

  return (
    <div className="notificaciones" role="status" aria-live="polite">
      {lista.map((n) => (
        <div key={n.id} className={`notificacion ${n.clase}`}>
          <Icono nombre={ICONO[n.clase]} />
          <span>{n.texto}</span>
          <button type="button" aria-label="Cerrar" onClick={() => setLista((l) => l.filter((x) => x.id !== n.id))}>×</button>
        </div>
      ))}
    </div>
  );
}
