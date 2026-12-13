"use client";

import { useState } from "react";
import { Button, LinkButton } from "@cloudflare/kumo/components/button";
import Icono from "../Icono";
import { notificar } from "../Notificaciones";
import { usarConfirmar } from "../kumo/DialogoConfirmar";

export default function AccionesAdmin() {
  const [cargando, setCargando] = useState<"conciliar" | "sesiones" | null>(null);
  const { confirmar, dialogo } = usarConfirmar();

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
    const ok = await confirmar({
      titulo: "Cerrar todas las sesiones",
      descripcion:
        "Se cerrarán todas las sesiones abiertas del staff de la puerta y de la directiva. Tendrán que volver a ingresar con la contraseña.",
      aviso: "Tu sesión actual seguirá activa. Si cambiaste una contraseña, actualiza también el secreto en Cloudflare.",
      etiquetaConfirmar: "Cerrar sesiones",
      peligroso: true,
    });
    if (!ok) return;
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
      {dialogo}
      <h2><Icono nombre="actualizar" />Acciones</h2>
      <div className="kumo-lista-acciones">
        <Button
          variant="primary"
          size="lg"
          loading={cargando === "conciliar"}
          disabled={!!cargando}
          icon={<Icono nombre="actualizar" />}
          onClick={conciliar}
        >
          {cargando === "conciliar" ? "Conciliando…" : "Conciliar con Mercado Pago"}
        </Button>
        <LinkButton
          variant="secondary"
          size="lg"
          href="/api/admin/export"
          icon={<Icono nombre="descargar" />}
        >
          Descargar lista de pagados (CSV)
        </LinkButton>
        <LinkButton
          variant="secondary"
          size="lg"
          href="/api/admin/respaldo"
          icon={<Icono nombre="baseDatos" />}
        >
          Descargar respaldo BD (JSON)
        </LinkButton>
        <Button
          variant="secondary-destructive"
          size="lg"
          loading={cargando === "sesiones"}
          disabled={!!cargando}
          icon={<Icono nombre="salir" />}
          onClick={cerrarSesiones}
        >
          Cerrar todas las sesiones
        </Button>
      </div>
      <p className="muted chico mt-12 mb-0">
        Descarga la lista justo antes del evento como respaldo por si falla internet en la entrada.
        Usa “Cerrar todas las sesiones” si alguien perdió un celular con la sesión abierta o se filtró una contraseña.
      </p>
    </div>
  );
}
