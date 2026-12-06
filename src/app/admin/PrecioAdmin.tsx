"use client";

import { useState } from "react";
import { MONTO_MINIMO_POINT } from "@/lib/limites-point";

type Tipo = "online" | "presencial";

const INFO: Record<Tipo, { titulo: string; detalle: string }> = {
  online: { titulo: "🌐 Entrada online", detalle: "Con cartón · 2 personas · se paga en la web con Mercado Pago" },
  presencial: { titulo: "🏫 Entrada presencial", detalle: "Solo ingreso, sin cartón · 1 persona · efectivo o POS" },
};

function CampoPrecio({ tipo, inicial }: { tipo: Tipo; inicial: number }) {
  const [valor, setValor] = useState(String(inicial));
  const [actual, setActual] = useState(inicial);
  const [msg, setMsg] = useState<{ clase: "exito" | "error"; texto: string } | null>(null);
  const [guardando, setGuardando] = useState(false);

  const nuevo = Number(valor.replace(/\D/g, ""));
  const cambio = nuevo > 0 && nuevo !== actual;

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (!cambio) return;
    if (!confirm(`¿Cambiar el precio ${tipo} de $${actual.toLocaleString("es-CL")} a $${nuevo.toLocaleString("es-CL")}?`)) return;
    setGuardando(true); setMsg(null);
    try {
      const r = await fetch("/api/admin/precio", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tipo, precio: nuevo }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Error");
      setActual(d.precio);
      setMsg({ clase: "exito", texto: `✅ Actualizado a $${d.precio.toLocaleString("es-CL")}` });
    } catch (err) {
      setMsg({ clase: "error", texto: err instanceof Error ? err.message : "Error" });
    } finally {
      setGuardando(false);
    }
  }

  return (
    <form onSubmit={guardar}>
      <label htmlFor={`precio-${tipo}`}>{INFO[tipo].titulo}: <span className="muted">${actual.toLocaleString("es-CL")}</span></label>
      <p className="muted" style={{ margin: "0 0 6px", fontSize: "0.85rem" }}>{INFO[tipo].detalle}</p>
      <div style={{ display: "flex", gap: 8 }}>
        <input id={`precio-${tipo}`} inputMode="numeric" value={valor} onChange={(e) => setValor(e.target.value)} />
        <button className="btn pequeno" disabled={!cambio || guardando}>{guardando ? "Guardando…" : "Guardar"}</button>
      </div>
      {msg && <div className={msg.clase}>{msg.texto}</div>}
      {tipo === "presencial" && actual < MONTO_MINIMO_POINT && (
        <p className="muted" style={{ margin: "6px 0 0", fontSize: "0.85rem" }}>
          ⚠️ El POS Point no cobra menos de ${MONTO_MINIMO_POINT.toLocaleString("es-CL")}: con este precio, 1 entrada sola solo se puede pagar en efectivo.
        </p>
      )}
    </form>
  );
}

export default function PrecioAdmin({ online, presencial }: { online: number; presencial: number }) {
  return (
    <div className="card">
      <h2>💵 Precios</h2>
      <div className="fila">
        <CampoPrecio tipo="online" inicial={online} />
        <CampoPrecio tipo="presencial" inicial={presencial} />
      </div>
      <p className="muted" style={{ marginTop: 12, marginBottom: 0, fontSize: "0.85rem" }}>
        Los cambios aplican a las compras nuevas. Los pagos ya iniciados se cobran con el precio que tenían.
      </p>
    </div>
  );
}
