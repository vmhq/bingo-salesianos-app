"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { formatearRut } from "@/lib/rut";
import CampoRut from "../CampoRut";
import Icono, { type NombreIcono } from "../Icono";

type Alumno = {
  id: string; rut: string; nombre: string; curso: string;
  pagadas: number; entregadas: number; pendientes: number; presenciales: number;
  personas: number; ingresados: number; personasPendientes: number;
};
type Clase = "ok" | "warn" | "bad";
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

function claseDe(estado: Resultado["estado"]): Clase {
  return estado === "ok" ? "ok" : estado === "acompanante" || estado === "completo" ? "warn" : "bad";
}

/** Contador con botones grandes, pensado para usar con una mano en la puerta */
function Contador({ etiqueta, icono, valor, max, onCambio }: {
  etiqueta: string; icono: NombreIcono; valor: number; max: number; onCambio: (n: number) => void;
}) {
  return (
    <div className="mt-12">
      <div className="contador-titulo"><Icono nombre={icono} />{etiqueta}</div>
      <div className="contador centrado">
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
  // Destello de pantalla completa con el color del resultado; la clave lo reinicia en cada lectura
  const [destello, setDestello] = useState<{ n: number; clase: Clase } | null>(null);
  const destellar = useCallback((clase: Clase) => setDestello((d) => ({ n: (d?.n ?? 0) + 1, clase })), []);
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
      destellar(claseDe(data.estado));
    } catch (e) {
      setError(e instanceof Error && e.message && e.name !== "TypeError"
        ? e.message
        : "Sin conexión. Reintenta o usa la lista de respaldo.");
      avisar(false);
      destellar("bad");
    } finally {
      setCargando(false);
    }
  }, [destellar]);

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
      setExito(partes.join(" · "));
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
      destellar("ok");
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
  const clase = res ? claseDe(res.estado) : "bad";
  const [titulo, iconoTitulo]: [string, NombreIcono] =
    res?.estado === "ok" ? ["PAGADO", "checkCirculo"]
      : res?.estado === "acompanante" ? ["INGRESO ACOMPAÑANTE", "personas"]
      : res?.estado === "completo" ? ["YA INGRESARON TODOS", "alerta"]
      : res?.estado === "sin_pago" ? ["SIN PAGO", "xCirculo"] : ["NO VÁLIDO", "xCirculo"];

  return (
    <main>
      {destello && <div key={destello.n} className={`destello ${destello.clase}`} aria-hidden="true" />}
      <div className="cabecera">
        <h1>Entrada al bingo</h1>
        <button className="btn sec pequeno" onClick={salir}><Icono nombre="salir" />Salir</button>
      </div>
      {children}
      <label htmlFor="puesto">Nombre del puesto / persona</label>
      <input id="puesto" value={puesto} placeholder="Ej: Puerta 1 - Ana"
        onChange={(e) => { setPuesto(e.target.value); guardar("bingo_puesto", e.target.value); }} />

      <div className="card lector">
        <div id="lector" />
        {camara !== "activa" && (
          <button className="btn" onClick={iniciarCamara} disabled={camara === "iniciando"} aria-busy={camara === "iniciando"}>
            {camara !== "iniciando" && <Icono nombre="camara" />}
            {camara === "iniciando" ? "Iniciando cámara…" : camara === "error" ? "Reintentar cámara" : "Activar cámara"}
          </button>
        )}
        {camara === "error" && <div className="error">No se pudo abrir la cámara. Revisa los permisos o busca por RUT.</div>}
      </div>

      {cargando && !res && <div className="aviso"><Icono nombre="reloj" />Consultando…</div>}
      {error && (
        <div className="error">
          {error}
          {!res && (
            <button type="button" className="btn sec pequeno mt-12" onClick={siguiente}>
              {camara === "activa" ? <><Icono nombre="escanear" />Reanudar escáner</> : "Continuar"}
            </button>
          )}
        </div>
      )}

      {res && (
        <div className={`resultado ${clase}`}>
          <div className="grande"><Icono nombre={iconoTitulo} />{titulo}</div>
          {a ? (
            <>
              <div className="nombre">{a.nombre}</div>
              <div>{a.curso} · RUT {formatearRut(a.rut)}</div>
              <div className="stats mt-12 izq">
                {a.pagadas > 0 && (
                  <div className="stat">
                    <div className="v">{a.entregadas}/{a.pagadas}</div>
                    <div className="l"><Icono nombre="ticket" />Cartones entregados</div>
                  </div>
                )}
                <div className="stat">
                  <div className="v">{a.ingresados}/{a.personas}</div>
                  <div className="l"><Icono nombre="personas" />Personas ingresadas</div>
                </div>
              </div>
              {a.presenciales > 0 && (
                <p className="muted mt-8 mb-0">
                  Incluye {a.presenciales} entrada(s) presencial(es) sin cartón
                </p>
              )}
              {res.estado === "acompanante" && (
                <p className="mt-12 mb-0 texto-normal">
                  El cartón ya fue entregado. <strong>Solo marca el ingreso</strong> de quien llega ahora.
                </p>
              )}
            </>
          ) : (
            <div>{res.mensaje}</div>
          )}

          {a && (a.pendientes > 0 || a.personasPendientes > 0) && (
            <div className="mt-8">
              {a.pendientes > 0 && (
                <Contador etiqueta="Cartones a entregar ahora" icono="ticket" valor={cartones} max={a.pendientes} onCambio={setCartones} />
              )}
              {a.personasPendientes > 0 && (
                <Contador etiqueta="Personas que ingresan ahora" icono="personas" valor={personas} max={a.personasPendientes} onCambio={setPersonas} />
              )}
              <button className="btn ok" onClick={registrar} disabled={cargando || cartones + personas === 0} aria-busy={cargando}>
                {cargando ? "Registrando…" : "Registrar"}
              </button>
            </div>
          )}
          {exito && <div className="exito"><Icono nombre="checkCirculo" />{exito}</div>}
          <button className="btn sec" onClick={siguiente}>Siguiente persona<Icono nombre="flecha" /></button>
        </div>
      )}

      <form className="card" onSubmit={(e) => { e.preventDefault(); if (rut) { ocupado.current = false; consultar({ rut }); } }}>
        <h2><Icono nombre="buscar" />Buscar por RUT del alumno</h2>
        <CampoRut value={rut} onChange={setRut} etiqueta="RUT del alumno" />
        <button className="btn sec" disabled={cargando}>Buscar</button>
      </form>
    </main>
  );
}
