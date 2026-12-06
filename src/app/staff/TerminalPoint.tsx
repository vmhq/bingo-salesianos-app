"use client";

import { useEffect, useState } from "react";

type Terminal = { id: string; operating_mode?: string; pos_id?: number | string | null; store_id?: number | string | null };

function leer(k: string) { try { return localStorage.getItem(k) || ""; } catch { return ""; } }
function guardar(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* */ } }

/** Selector del POS Point de esta caja (se recuerda en el navegador) */
export default function TerminalPoint({ valor, onCambio }: { valor: string; onCambio: (id: string) => void }) {
  const [terminales, setTerminales] = useState<Terminal[] | null>(null);
  const [error, setError] = useState("");
  const [cargando, setCargando] = useState(false);
  const [manual, setManual] = useState(false);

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
    const aviso = modo === "PDV"
      ? "El POS quedará conectado a esta app y no podrá cobrar por su cuenta hasta volverlo a modo normal. Después reinícialo. ¿Continuar?"
      : "El POS volverá a cobrar por su cuenta (sin la app). Después reinícialo. ¿Continuar?";
    if (!confirm(aviso)) return;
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
      alert(modo === "PDV"
        ? "Listo. Reinicia el POS y verifica en Más opciones > Configuraciones > Modo de vinculación que diga «Punto de Venta (PDV)»."
        : "Listo. Reinicia el POS.");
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
    <div style={{ marginTop: 12 }}>
      <label htmlFor="terminal">POS Point de esta caja</label>
      {!manual && terminales && terminales.length > 0 ? (
        <select id="terminal" value={valor} onChange={(e) => elegir(e.target.value)}>
          <option value="">— Elige el POS —</option>
          {terminales.map((t) => (
            <option key={t.id} value={t.id}>
              {t.id.split("__").pop()} · {t.operating_mode === "PDV" ? "conectado ✅" : "modo normal ⚠️"}
            </option>
          ))}
        </select>
      ) : (
        <input id="terminal" value={valor} placeholder="ID del terminal (ej: NEWLAND_N950__N950NC...)" onChange={(e) => elegir(e.target.value.trim())} />
      )}
      {cargando && <p className="muted" style={{ margin: "6px 0 0" }}>Consultando POS…</p>}
      {terminales && terminales.length === 0 && !error && (
        <div className="aviso">No hay POS asociados a esta cuenta de Mercado Pago. Revisa que el Point esté vinculado a una caja en la app de Mercado Pago.</div>
      )}
      {actual && !actual.pos_id && (
        <div className="aviso">
          Este POS <strong>no está asociado a una caja</strong> de Mercado Pago, y sin eso los cobros fallan en la máquina.
          Crea una sucursal y una caja en Mercado Pago (Tu negocio &gt; Sucursales y cajas) y vuelve a vincular el POS a esa caja.
        </div>
      )}
      {actual && actual.operating_mode !== "PDV" && (
        <div className="aviso">
          Este POS está en <strong>modo normal</strong>: no recibirá cobros de la app.{" "}
          <button type="button" className="btn pequeno" style={{ marginTop: 8 }} onClick={() => cambiarModo(actual.id, "PDV")}>Conectar a la app (modo PDV)</button>
        </div>
      )}
      {actual && actual.operating_mode === "PDV" && (
        <p className="muted" style={{ margin: "6px 0 0", fontSize: "0.85rem" }}>
          ✅ Conectado{actual.pos_id ? ` · caja ${actual.pos_id}${actual.store_id ? ` · sucursal ${actual.store_id}` : ""}` : ""}.{" "}
          <button type="button" className="btn sec pequeno" style={{ padding: "4px 8px" }} onClick={() => cambiarModo(actual.id, "STANDALONE")}>Volver a modo normal</button>
        </p>
      )}
      {error && <div className="error">{error}</div>}
      {manual && !error && <p className="muted" style={{ margin: "6px 0 0", fontSize: "0.85rem" }}>Ingresa el ID del terminal manualmente.</p>}
    </div>
  );
}
