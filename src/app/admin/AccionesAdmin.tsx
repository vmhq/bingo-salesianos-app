"use client";

import { useState } from "react";

export default function AccionesAdmin() {
  const [msg, setMsg] = useState("");
  const [cargando, setCargando] = useState(false);

  async function conciliar() {
    setCargando(true); setMsg("");
    try {
      const r = await fetch("/api/admin/conciliar", { method: "POST" });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Error");
      setMsg(`Revisadas ${d.revisadas} compras pendientes o expiradas · ${d.correos} correos reenviados · ${d.expiradas} expiradas`);
      setTimeout(() => window.location.reload(), 1500);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Error");
    } finally {
      setCargando(false);
    }
  }

  async function cerrarSesiones() {
    if (!confirm(
      "Se cerrarán TODAS las sesiones abiertas (staff de la puerta y directiva) y tendrán que volver a entrar con la contraseña. " +
      "Tú seguirás dentro. ¿Continuar?",
    )) return;
    setCargando(true); setMsg("");
    try {
      const r = await fetch("/api/admin/sesiones", { method: "POST" });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Error");
      setMsg("✅ Sesiones cerradas. Si cambiaste una contraseña, recuerda actualizar el secreto en Cloudflare.");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Error");
    } finally {
      setCargando(false);
    }
  }

  return (
    <div className="card">
      <h2>Acciones</h2>
      <div className="acciones">
        <button className="btn pequeno" onClick={conciliar} disabled={cargando}>
          {cargando ? "Conciliando…" : "🔄 Conciliar con Mercado Pago"}
        </button>
        <a className="btn sec pequeno" href="/api/admin/export">⬇️ Descargar lista de pagados (CSV)</a>
        <a className="btn sec pequeno" href="/api/admin/respaldo">💾 Descargar respaldo BD (JSON)</a>
        <button className="btn sec pequeno" onClick={cerrarSesiones} disabled={cargando}>🚪 Cerrar todas las sesiones</button>
      </div>
      {msg && <div className="aviso">{msg}</div>}
      <p className="muted" style={{ marginTop: 12, marginBottom: 0, fontSize: "0.85rem" }}>
        Descarga la lista justo antes del evento como respaldo por si falla internet en la entrada.
        Usa “Cerrar todas las sesiones” si alguien perdió un celular con la sesión abierta o se filtró una contraseña.
      </p>
    </div>
  );
}
