"use client";

import { useState } from "react";
import { Badge } from "@cloudflare/kumo/components/badge";
import { Banner } from "@cloudflare/kumo/components/banner";
import { Button } from "@cloudflare/kumo/components/button";
import { MONTO_MINIMO_POINT } from "@/lib/limites-point";
import Icono, { type NombreIcono } from "../Icono";
import { notificar } from "../Notificaciones";
import { usarConfirmar } from "../kumo/DialogoConfirmar";

type Tipo = "online" | "presencial";

const INFO: Record<Tipo, { titulo: string; icono: NombreIcono; detalle: string }> = {
  online: { titulo: "Entrada online", icono: "web", detalle: "Con cartón · 2 personas · se paga en la web con Mercado Pago" },
  presencial: { titulo: "Entrada presencial", icono: "colegio", detalle: "Solo ingreso, sin cartón · 1 persona · efectivo o POS" },
};

function CampoPrecio({ tipo, inicial }: { tipo: Tipo; inicial: number }) {
  const [valor, setValor] = useState(String(inicial));
  const [actual, setActual] = useState(inicial);
  const [guardando, setGuardando] = useState(false);
  const { confirmar, dialogo } = usarConfirmar();

  const nuevo = Number(valor.replace(/\D/g, ""));
  const cambio = nuevo > 0 && nuevo !== actual;

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (!cambio) return;
    const ok = await confirmar({
      titulo: `Cambiar precio ${tipo}`,
      descripcion: `El valor de la entrada ${tipo} pasará de $${actual.toLocaleString("es-CL")} a $${nuevo.toLocaleString("es-CL")}.`,
      aviso: "Aplica solo a las compras nuevas. Los pagos ya iniciados conservan su monto anterior.",
      etiquetaConfirmar: "Guardar precio",
    });
    if (!ok) return;
    setGuardando(true);
    try {
      const r = await fetch("/api/admin/precio", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tipo, precio: nuevo }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Error");
      setActual(d.precio);
      notificar(`Precio ${tipo} actualizado a $${d.precio.toLocaleString("es-CL")}`);
    } catch (err) {
      notificar(err instanceof Error ? err.message : "Error", "error");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <form className="campo-precio" onSubmit={guardar}>
      {dialogo}
      <label htmlFor={`precio-${tipo}`} className="con-icono mt-0">
        <Icono nombre={INFO[tipo].icono} />
        {INFO[tipo].titulo}
        <Badge variant="secondary">Actual ${actual.toLocaleString("es-CL")}</Badge>
      </label>
      <p className="muted chico mt-0 mb-8">{INFO[tipo].detalle}</p>
      <div className="en-linea">
        <input id={`precio-${tipo}`} inputMode="numeric" value={valor} onChange={(e) => setValor(e.target.value)} />
        <Button type="submit" variant="primary" size="lg" disabled={!cambio || guardando} loading={guardando}>
          {guardando ? "Guardando…" : "Guardar"}
        </Button>
      </div>
      {tipo === "presencial" && actual < MONTO_MINIMO_POINT && (
        <div className="mt-8">
          <Banner
            variant="alert"
            size="sm"
            icon={<Icono nombre="alerta" />}
            description={`El POS Point no cobra menos de $${MONTO_MINIMO_POINT.toLocaleString("es-CL")}: con este precio, 1 entrada sola solo se puede pagar en efectivo.`}
          />
        </div>
      )}
    </form>
  );
}

export default function PrecioAdmin({ online, presencial }: { online: number; presencial: number }) {
  return (
    <div className="card">
      <h2><Icono nombre="precio" />Precios</h2>
      <div className="precios">
        <CampoPrecio tipo="online" inicial={online} />
        <CampoPrecio tipo="presencial" inicial={presencial} />
      </div>
      <p className="muted chico mt-12 mb-0">
        Los cambios aplican a las compras nuevas. Los pagos ya iniciados se cobran con el precio que tenían.
      </p>
    </div>
  );
}
