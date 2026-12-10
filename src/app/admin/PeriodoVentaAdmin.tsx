"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import Icono from "../Icono";
import { notificar } from "../Notificaciones";

/** Fechas de la venta online. `inicio` y `termino` llegan ya convertidas a la hora de la zona del evento. */
export default function PeriodoVentaAdmin({ inicio, termino, zona, resumen }: {
  inicio: string; termino: string; zona: string; resumen: string;
}) {
  const router = useRouter();
  const [valores, setValores] = useState({ inicio, termino });
  const [guardando, setGuardando] = useState(false);
  const cambio = valores.inicio !== inicio || valores.termino !== termino;

  async function enviar(nuevos: { inicio: string; termino: string }) {
    setGuardando(true);
    try {
      const r = await fetch("/api/admin/venta", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(nuevos),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Error");
      notificar("Periodo de venta guardado");
      router.refresh();
    } catch (err) {
      notificar(err instanceof Error ? err.message : "Error", "error");
    } finally {
      setGuardando(false);
    }
  }

  function guardar(e: React.FormEvent) {
    e.preventDefault();
    enviar(valores);
  }

  function quitarPeriodo() {
    if (!confirm("Se borrarán las fechas de inicio y término. La venta online quedará abierta sin límite de fechas, salvo que esté cerrada con VENTAS_ABIERTAS=false. ¿Continuar?")) return;
    setValores({ inicio: "", termino: "" });
    enviar({ inicio: "", termino: "" });
  }

  return (
    <form className="card" onSubmit={guardar}>
      <h2><Icono nombre="calendario" />Periodo de venta online</h2>
      <p className="muted chico">{resumen}</p>
      <div className="fila">
        <div>
          <label htmlFor="venta-inicio">Inicio</label>
          <input id="venta-inicio" type="datetime-local" value={valores.inicio}
            onChange={(e) => setValores({ ...valores, inicio: e.target.value })} />
        </div>
        <div>
          <label htmlFor="venta-termino">Término</label>
          <input id="venta-termino" type="datetime-local" value={valores.termino}
            onChange={(e) => setValores({ ...valores, termino: e.target.value })} />
        </div>
      </div>
      <p className="muted chico mt-8">
        Horas en {zona}. Deja una fecha vacía para no poner límite por ese lado. La venta presencial no cambia,
        y una compra ya iniciada se puede pagar mientras dure su reserva.
      </p>
      <div className="acciones">
        <button className="btn pequeno" disabled={!cambio || guardando} aria-busy={guardando}>{guardando ? "Guardando…" : "Guardar periodo"}</button>
        {/* Siempre visible: sin fechas guardadas queda desactivado, porque ya no hay periodo que quitar */}
        <button type="button" className="btn sec pequeno" disabled={guardando || (!inicio && !termino)} onClick={quitarPeriodo}>Dejar sin periodo</button>
      </div>
    </form>
  );
}
