"use client";

import { useEffect, useState } from "react";

const MINUTO = 60_000;

/** Días, horas y minutos que faltan para que abra la venta. Se calcula solo en el navegador. */
export default function CuentaRegresiva({ hasta }: { hasta: string }) {
  const [ahora, setAhora] = useState<number | null>(null);

  useEffect(() => {
    setAhora(Date.now());
    const t = setInterval(() => setAhora(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);

  const resto = ahora === null ? null : Math.max(0, Date.parse(hasta) - ahora);
  const partes = [
    { etiqueta: "días", valor: resto === null ? null : Math.floor(resto / (1440 * MINUTO)) },
    { etiqueta: "horas", valor: resto === null ? null : Math.floor(resto / (60 * MINUTO)) % 24 },
    { etiqueta: "min", valor: resto === null ? null : Math.floor(resto / MINUTO) % 60 },
  ];
  const leible = resto === null ? undefined : partes.map((p) => `${p.valor} ${p.etiqueta}`).join(", ");

  return (
    <div className="cuenta" role="timer" aria-label={leible ? `Faltan ${leible}` : "Tiempo para que abra la venta"}>
      {partes.map((p) => (
        <div className="cuenta-celda" key={p.etiqueta} aria-hidden="true">
          <span className="cuenta-valor">{p.valor ?? "–"}</span>
          <span className="cuenta-etiqueta">{p.etiqueta}</span>
        </div>
      ))}
    </div>
  );
}
