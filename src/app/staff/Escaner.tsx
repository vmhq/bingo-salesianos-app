"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { formatearRut } from "@/lib/rut";

type Alumno = {
  id: string; rut: string; nombre: string; curso: string;
  pagadas: number; entregadas: number; pendientes: number; presenciales: number;
  personas: number; ingresados: number; personasPendientes: number;
};
type Resultado = {
  estado: "ok" | "acompanante" | "completo" | "sin_pago" | "no_encontrado" | "invalido";
  mensaje: string;
  alumno?: Alumno;
};

function leer(k: string) {
  try { return localStorage.getItem(k) || ""; } catch { return ""; }
}
function guardar(k: string, v: string) {
  try { localStorage.setItem(k, v); } catch { /* sin almacenamiento */ }
}
let audioCtx: AudioContext | null = null;

function avisar(ok: boolean) {
  try { navigator.vibrate?.(ok ? 80 : [120, 80, 120]); } catch { /* */ }
  try {
    const ctx = audioCtx ?? (audioCtx = new AudioContext());
    if (ctx.state === "suspended") void ctx.resume();
    const o = ctx.createOscillator();
    o.frequency.value = ok ? 880 : 220;
    o.connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + (ok ? 0.12 : 0.35));
  } catch { /* */ }
}

/** Contador con botones grandes, pensado para usar con una mano en la puerta */
function Contador({ etiqueta, valor, max, onCambio }: { etiqueta: string; valor: number; max: number; onCambio: (n: number) => void }) {
  return (
    <div style={{ marginTop: 12 }}>
      <div style={{ fontWeight: 700, color: "var(--text)" }}>{etiqueta}</div>
      <div className="contador" style={{ justifyContent: "center", marginTop: 6 }}>
        <button type="button" onClick={() => onCambio(Math.max(0, valor - 1))} aria-label={`Quitar ${etiqueta}`}>−</button>
        <output>{valor}</output>
        <button type="button" onClick={() => onCambio(Math.min(max, valor + 1))} aria-label={`Agregar ${etiqueta}`}>+</button>
        <span className="muted">de {max}</span>
      </div>
    </div>
  );
}

export default function Escaner({ children }: { children?: React.ReactNode }) {
  const [puesto, setPuesto] = useState("");
  const [res, setRes] = useState<Resultado | null>(null);
  const [cartones, setCartones] = useState(0);
  const [personas, setPersonas] = useState(0);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState("");
  const [exito, setExito] = useState("");
  const [camara, setCamara] = useState<"apagada" | "iniciando" | "activa" | "error">("apagada");
  const [rut, setRut] = useState("");
  const lector = useRef<import("html5-qrcode").Html5Qrcode | null>(null);
  const ocupado = useRef(false);
  const desmontado = useRef(false);

  useEffect(() => setPuesto(leer("bingo_puesto")), []);

  useEffect(() => {
    desmontado.current = false;
    return () => {
      desmontado.current = true;
      const l = lector.current;
      lector.current = null;
      if (l) {
        Promise.resolve(l.isScanning ? l.stop() : undefined)
          .catch(() => {})
          .finally(() => { try { l.clear(); } catch { /* */ } });
      }
    };
  }, []);

  const consultar = useCallback(async (body: { codigo?: string; rut?: string }) => {
    if (ocupado.current) return;
    ocupado.current = true;
    setCargando(true); setError(""); setExito("");
    try {
      lector.current?.pause(true);
    } catch { /* */ }
    try {
      const r = await fetch("/api/staff/consultar", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      if (r.status === 401) { window.location.reload(); return; }
      // Un 502 o una página de error no traen JSON: no mostrar el error de parseo al staff
      const data = (await r.json().catch(() => null)) as (Resultado & { error?: string }) | null;
      if (!r.ok || !data) throw new Error(data?.error || `Error del servidor (${r.status}). Reintenta.`);
      setRes(data);
      const a = data.alumno;
      if (a) {
        // Primera vez: todos los cartones pendientes y 2 personas por cartón.
        // Acompañante que llega después: 0 cartones y 1 persona.
        const c = a.pendientes;
        setCartones(c);
        setPersonas(c > 0 ? Math.min(a.personasPendientes, c * 2) : Math.min(1, a.personasPendientes));
      }
      avisar(data.estado === "ok" || data.estado === "acompanante");
    } catch (e) {
      setError(e instanceof Error && e.message && e.name !== "TypeError"
        ? e.message
        : "Sin conexión. Reintenta o usa la lista de respaldo.");
      avisar(false);
    } finally {
      setCargando(false);
    }
  }, []);

  async function iniciarCamara() {
    if (camara === "iniciando" || camara === "activa") return;
    setCamara("iniciando");
    try {
      const { Html5Qrcode } = await import("html5-qrcode");
      if (desmontado.current) return;
      const l = new Html5Qrcode("lector", { verbose: false });
      lector.current = l;
      await l.start(
        { facingMode: "environment" },
        { fps: 10, qrbox: { width: 240, height: 240 } },
        (texto) => consultar({ codigo: texto }),
        () => {},
      );
      if (desmontado.current) {
        l.stop().catch(() => {}).finally(() => { try { l.clear(); } catch { /* */ } });
        return;
      }
      setCamara("activa");
    } catch (e) {
      console.error(e);
      lector.current = null;
      if (!desmontado.current) setCamara("error");
    }
  }

  function siguiente() {
    setRes(null); setError(""); setExito(""); setRut("");
    ocupado.current = false;
    try { lector.current?.resume(); } catch { /* */ }
  }

  async function registrar() {
    if (!res?.alumno || cartones + personas === 0) return;
    setCargando(true); setError("");
    try {
      const r = await fetch("/api/staff/entregar", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ alumnoId: res.alumno.id, cartones, personas, puesto }),
      });
      if (r.status === 401) { window.location.reload(); return; }
      const data = await r.json().catch(() => null);
      if (!r.ok || !data) throw new Error(data?.error || `Error del servidor (${r.status}). Reintenta.`);
      const partes = [];
      if (cartones > 0) partes.push(`${cartones} cartón(es) entregado(s)`);
      if (personas > 0) partes.push(`${personas} persona(s) ingresada(s)`);
      setExito(`✅ ${partes.join(" · ")}`);
      const a = res.alumno;
      const nuevo: Alumno = {
        ...a,
        entregadas: data.entregadas, pendientes: data.pagadas - data.entregadas,
        ingresados: data.ingresados, personasPendientes: data.pagadas * 2 + (data.presenciales ?? 0) - data.ingresados,
      };
      setRes({
        ...res, alumno: nuevo,
        estado: nuevo.pendientes > 0 ? "ok" : nuevo.personasPendientes > 0 ? "acompanante" : "completo",
      });
      setCartones(0); setPersonas(0);
      avisar(true);
    } catch (e) {
      setError(e instanceof Error && e.message && e.name !== "TypeError"
        ? e.message
        : "Sin conexión. Reintenta.");
      avisar(false);
    } finally {
      setCargando(false);
    }
  }

  async function salir() {
    await fetch("/api/staff/logout", { method: "POST" });
    window.location.reload();
  }

  const a = res?.alumno;
  const clase = res?.estado === "ok" ? "ok" : res?.estado === "acompanante" || res?.estado === "completo" ? "warn" : "bad";
  const titulo =
    res?.estado === "ok" ? "PAGADO ✅"
      : res?.estado === "acompanante" ? "INGRESO ACOMPAÑANTE 👥"
      : res?.estado === "completo" ? "YA INGRESARON TODOS ⚠️"
      : res?.estado === "sin_pago" ? "SIN PAGO ❌" : "NO VÁLIDO ❌";

  return (
    <main>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <h1>Entrada al bingo</h1>
        <button className="btn sec pequeno" onClick={salir}>Salir</button>
      </div>
      {children}
      <label htmlFor="puesto">Nombre del puesto / persona</label>
      <input id="puesto" value={puesto} placeholder="Ej: Puerta 1 - Ana"
        onChange={(e) => { setPuesto(e.target.value); guardar("bingo_puesto", e.target.value); }} />

      <div className="card" style={{ padding: 12 }}>
        <div id="lector" />
        {camara !== "activa" && (
          <button className="btn" onClick={iniciarCamara} disabled={camara === "iniciando"}>
            {camara === "iniciando" ? "Iniciando cámara…" : camara === "error" ? "Reintentar cámara 📷" : "Activar cámara 📷"}
          </button>
        )}
        {camara === "error" && <div className="error">No se pudo abrir la cámara. Revisa los permisos o busca por RUT.</div>}
      </div>

      {cargando && !res && <div className="aviso">Consultando…</div>}
      {error && (
        <div className="error">
          {error}
          {!res && (
            <button type="button" className="btn sec pequeno" style={{ marginTop: 10 }} onClick={siguiente}>
              {camara === "activa" ? "Reanudar escáner 📷" : "Continuar"}
            </button>
          )}
        </div>
      )}

      {res && (
        <div className={`resultado ${clase}`}>
          <div className="grande">{titulo}</div>
          {a ? (
            <>
              <div className="nombre">{a.nombre}</div>
              <div>{a.curso} · RUT {formatearRut(a.rut)}</div>
              <div className="stats" style={{ marginTop: 12, textAlign: "left" }}>
                {a.pagadas > 0 && (
                  <div className="stat">
                    <div className="v">{a.entregadas}/{a.pagadas}</div>
                    <div className="l">🎟️ Cartones entregados</div>
                  </div>
                )}
                <div className="stat">
                  <div className="v">{a.ingresados}/{a.personas}</div>
                  <div className="l">👥 Personas ingresadas</div>
                </div>
              </div>
              {a.presenciales > 0 && (
                <p className="muted" style={{ margin: "8px 0 0" }}>
                  Incluye {a.presenciales} entrada(s) presencial(es) sin cartón
                </p>
              )}
              <div>
              </div>
              {res.estado === "acompanante" && (
                <p style={{ marginTop: 12, marginBottom: 0, color: "var(--text)" }}>
                  El cartón ya fue entregado. <strong>Solo marca el ingreso</strong> de quien llega ahora.
                </p>
              )}
            </>
          ) : (
            <div>{res.mensaje}</div>
          )}

          {a && (a.pendientes > 0 || a.personasPendientes > 0) && (
            <div style={{ marginTop: 8 }}>
              {a.pendientes > 0 && (
                <Contador etiqueta="🎟️ Cartones a entregar ahora" valor={cartones} max={a.pendientes} onCambio={setCartones} />
              )}
              {a.personasPendientes > 0 && (
                <Contador etiqueta="👥 Personas que ingresan ahora" valor={personas} max={a.personasPendientes} onCambio={setPersonas} />
              )}
              <button className="btn ok" onClick={registrar} disabled={cargando || cartones + personas === 0}>
                {cargando ? "Registrando…" : "Registrar"}
              </button>
            </div>
          )}
          {exito && <div className="exito">{exito}</div>}
          <button className="btn sec" onClick={siguiente}>Siguiente persona ➡️</button>
        </div>
      )}

      <form className="card" onSubmit={(e) => { e.preventDefault(); if (rut) { ocupado.current = false; consultar({ rut }); } }}>
        <h2>Buscar por RUT del alumno</h2>
        <input value={rut} onChange={(e) => setRut(e.target.value)} placeholder="12.345.678-9" />
        <button className="btn sec" disabled={cargando}>Buscar</button>
      </form>
    </main>
  );
}
