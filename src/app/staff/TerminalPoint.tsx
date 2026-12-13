"use client";

import { useEffect, useState } from "react";
import { Badge } from "@cloudflare/kumo/components/badge";
import { Banner } from "@cloudflare/kumo/components/banner";
import { Button } from "@cloudflare/kumo/components/button";
import Icono from "../Icono";
import { notificar } from "../Notificaciones";
import { usarConfirmar } from "../kumo/DialogoConfirmar";

type Terminal = { id: string; operating_mode?: string; pos_id?: number | string | null; store_id?: number | string | null };

function leer(k: string) { try { return localStorage.getItem(k) || ""; } catch { return ""; } }
function guardar(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* */ } }

/** Selector del POS Point de esta caja (se recuerda en el navegador) */
export default function TerminalPoint({ valor, onCambio }: { valor: string; onCambio: (id: string) => void }) {
  const [terminales, setTerminales] = useState<Terminal[] | null>(null);
  const [error, setError] = useState("");
  const [cargando, setCargando] = useState(false);
  const [manual, setManual] = useState(false);
  const { confirmar, dialogo } = usarConfirmar();

  async function cargar() {
    setCargando(true); setError("");
    try {
      const r = await fetch("/api/staff/pos/terminales");
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Error");
      setTerminales(d.terminales);
      const guardado = leer("bingo_terminal");
      if (!valor && guardado) onCambio(guardado);
      else if (!valor && d.terminales.length === 1) elegir(d.terminales[0].id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo listar los POS");
      setManual(true);
    } finally {
      setCargando(false);
    }
  }

  function elegir(id: string) {
    onCambio(id);
    guardar("bingo_terminal", id);
  }

  async function cambiarModo(id: string, modo: "PDV" | "STANDALONE") {
    const ok = await confirmar({
      titulo: modo === "PDV" ? "Conectar POS a la app (modo PDV)" : "Volver POS a modo normal",
      descripcion:
        modo === "PDV"
          ? "El POS quedará conectado a esta app y no podrá cobrar por su cuenta hasta volverlo a modo normal."
          : "El POS dejará de recibir cobros desde esta app y volverá a cobrar por su cuenta.",
      aviso: "Después de confirmar, reinicia el terminal POS para que aplique el cambio.",
      etiquetaConfirmar: modo === "PDV" ? "Conectar a la app" : "Volver a modo normal",
    });
    if (!ok) return;
    setCargando(true); setError("");
    try {
      const r = await fetch("/api/staff/pos/terminales", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, modo }),
      });
      const d = await r.json();
      if (!r.ok) {
        throw new Error(
          modo === "STANDALONE"
            ? "Mercado Pago no permitió volver al modo normal por la app. Hazlo en el POS: Más opciones > Configuraciones > Modo de vinculación."
            : d.error || "Error",
        );
      }
      notificar(
        modo === "PDV"
          ? "Listo. Reinicia el POS y verifica en Más opciones > Configuraciones > Modo de vinculación que diga «Punto de Venta (PDV)»."
          : "Listo. Reinicia el POS para volver a modo normal.",
      );
      await cargar();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
      setCargando(false);
    }
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { cargar(); }, []);

  const actual = terminales?.find((t) => t.id === valor);

  return (
    <div className="mt-12">
      {dialogo}
      <label htmlFor="terminal">POS Point de esta caja</label>
      {!manual && terminales && terminales.length > 0 ? (
        <select id="terminal" value={valor} onChange={(e) => elegir(e.target.value)}>
          <option value="">— Elige el POS —</option>
          {terminales.map((t) => (
            <option key={t.id} value={t.id}>
              {t.id.split("__").pop()} · {t.operating_mode === "PDV" ? "conectado" : "modo normal (no recibe cobros)"}
            </option>
          ))}
        </select>
      ) : (
        <input id="terminal" value={valor} placeholder="ID del terminal (ej: NEWLAND_N950__N950NC...)" onChange={(e) => elegir(e.target.value.trim())} />
      )}
      {cargando && <p className="muted mt-8 mb-0">Consultando POS…</p>}
      {terminales && terminales.length === 0 && !error && (
        <div className="mt-8">
          <Banner
            variant="alert"
            size="sm"
            icon={<Icono nombre="alerta" />}
            description="No hay POS asociados a esta cuenta de Mercado Pago. Revisa que el Point esté vinculado a una caja en la app de Mercado Pago."
          />
        </div>
      )}
      {actual && !actual.pos_id && (
        <div className="mt-8">
          <Banner
            variant="alert"
            size="sm"
            icon={<Icono nombre="alerta" />}
            title="POS sin caja asociada"
            description="Este POS no está asociado a una caja de Mercado Pago, y sin eso los cobros fallan en la máquina. Crea una sucursal y una caja en Mercado Pago (Tu negocio > Sucursales y cajas) y vuelve a vincular el POS."
          />
        </div>
      )}
      {actual && actual.operating_mode !== "PDV" && (
        <div className="mt-8">
          <Banner
            variant="alert"
            size="sm"
            icon={<Icono nombre="alerta" />}
            title="POS en modo normal"
            description="No recibirá cobros de la app hasta conectarlo en modo PDV."
            action={
              <Banner.Action onClick={() => void cambiarModo(actual.id, "PDV")}>
                Conectar a la app (PDV)
              </Banner.Action>
            }
          />
        </div>
      )}
      {actual && actual.operating_mode === "PDV" && (
        <div className="kumo-acciones-fila mt-8">
          <Badge variant="success">Conectado (PDV)</Badge>
          {actual.pos_id && (
            <span className="muted chico">
              {`Caja ${actual.pos_id}${actual.store_id ? ` · sucursal ${actual.store_id}` : ""}`}
            </span>
          )}
          <Button type="button" variant="secondary" size="xs" onClick={() => void cambiarModo(actual.id, "STANDALONE")}>
            Volver a modo normal
          </Button>
        </div>
      )}
      {error && (
        <div className="mt-8">
          <Banner variant="error" size="sm" icon={<Icono nombre="xCirculo" />} description={error} />
        </div>
      )}
      {manual && !error && <p className="muted chico mt-8 mb-0">Ingresa el ID del terminal manualmente.</p>}
    </div>
  );
}
