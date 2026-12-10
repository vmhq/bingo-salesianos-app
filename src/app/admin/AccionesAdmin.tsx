"use client";

import { useState } from "react";
import Icono from "../Icono";
import { notificar } from "../Notificaciones";

export default function AccionesAdmin() {
  const [cargando, setCargando] = useState<"conciliar" | "sesiones" | null>(null);

  async function conciliar() {
    setCargando("conciliar");
    try {
      const r = await fetch("/api/admin/conciliar", { method: "POST" });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Error");
      notificar(`Revisadas ${d.revisadas} compras pendientes o expiradas · ${d.correos} correos reenviados · ${d.expiradas} expiradas`);
      setTimeout(() => window.location.reload(), 1500);
    } catch (e) {
      notificar(e instanceof Error ? e.message : "Error", "error");
    } finally {
      setCargando(null);
    }
  }

  async function cerrarSesiones() {
    if (!confirm(
      "Se cerrarán TODAS las sesiones abiertas (staff de la puerta y directiva) y tendrán que volver a entrar con la contraseña. " +
      "Tú seguirás dentro. ¿Continuar?",
    )) return;
    setCargando("sesiones");
    try {
      const r = await fetch("/api/admin/sesiones", { method: "POST" });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Error");
      notificar("Sesiones cerradas. Si cambiaste una contraseña, recuerda actualizar el secreto en Cloudflare.");
    } catch (e) {
      notificar(e instanceof Error ? e.message : "Error", "error");
    } finally {
      setCargando(null);
    }
  }

  return (
    <div className="card">
      <h2>Acciones</h2>
      <div className="lista-acciones">
        <button className="btn pequeno" onClick={conciliar} disabled={!!cargando} aria-busy={cargando === "conciliar"}>
          {cargando === "conciliar" ? "Conciliando…" : <><Icono nombre="actualizar" />Conciliar con Mercado Pago</>}
        </button>
        <a className="btn sec pequeno" href="/api/admin/export"><Icono nombre="descargar" />Descargar lista de pagados (CSV)</a>
        <a className="btn sec pequeno" href="/api/admin/respaldo"><Icono nombre="baseDatos" />Descargar respaldo BD (JSON)</a>
        <button className="btn sec pequeno peligro-texto" onClick={cerrarSesiones} disabled={!!cargando} aria-busy={cargando === "sesiones"}>
          {cargando !== "sesiones" && <Icono nombre="salir" />}Cerrar todas las sesiones
        </button>
      </div>
      <p className="muted chico mt-12 mb-0">
        Descarga la lista justo antes del evento como respaldo por si falla internet en la entrada.
        Usa “Cerrar todas las sesiones” si alguien perdió un celular con la sesión abierta o se filtró una contraseña.
      </p>
    </div>
  );
}
