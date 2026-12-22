"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Badge } from "@cloudflare/kumo/components/badge";
import { Banner } from "@cloudflare/kumo/components/banner";
import { Button } from "@cloudflare/kumo/components/button";
import { InlineCopyText } from "@cloudflare/kumo/components/inline-copy-text";
import { MAX_NOMBRE_OPERADOR, nombreOperador } from "@/lib/operador";
import { contar } from "@/lib/plural";
import { formatearRut } from "@/lib/rut";
import CampoRut from "../CampoRut";
import Icono, { type NombreIcono } from "../Icono";
import { notificar } from "../Notificaciones";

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

/** Tono de la tarjeta de resultado: el acompañante va en azul para distinguirlo de un aviso */
function tonoDe(estado: Resultado["estado"]): Clase | "info" {
  return estado === "acompanante" ? "info" : claseDe(estado);
}

/** true si el resultado se muestra debajo de los controles y no al lado */
function enUnaColumna(resultado: HTMLElement | null, controles: HTMLElement | null): boolean {
  if (!resultado || !controles) return false;
  return resultado.getBoundingClientRect().top >= controles.getBoundingClientRect().bottom;
}

/** Contador con botones grandes, pensado para usar con una mano en la puerta */
function Contador({ etiqueta, valor, max, onCambio }: {
  etiqueta: string; valor: number; max: number; onCambio: (n: number) => void;
}) {
  return (
    <div className="fila-contador" role="group" aria-label={etiqueta}>
      <div>
        <div className="fila-contador-titulo">{etiqueta}</div>
        <div className="muted chico">de {contar(max, "pendiente", "pendientes")}</div>
      </div>
      <div className="contador">
        <button type="button" onClick={() => onCambio(Math.max(0, valor - 1))} aria-label={`Quitar: ${etiqueta}`}>−</button>
        <output aria-live="polite">{valor}</output>
        <button type="button" className="mas" onClick={() => onCambio(Math.min(max, valor + 1))} aria-label={`Agregar: ${etiqueta}`}>+</button>
      </div>
    </div>
  );
}

export default function Escaner({ children }: { children?: React.ReactNode }) {
  const [nombre, setNombre] = useState("");
  const puesto = nombreOperador(nombre);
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
  // En una columna (celular) el resultado queda bajo la cámara: cada lectura lo lleva a la vista
  const [lectura, setLectura] = useState(0);
  const resultado = useRef<HTMLDivElement>(null);
  const controles = useRef<HTMLDivElement>(null);
  const lector = useRef<import("html5-qrcode").Html5Qrcode | null>(null);
  const ocupado = useRef(false);
  const operacion = useRef<string | null>(null);
  const desmontado = useRef(false);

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

  useEffect(() => {
    if (lectura === 0 || !enUnaColumna(resultado.current, controles.current)) return;
    (document.activeElement as HTMLElement | null)?.blur(); // cierra el teclado del celular
    resultado.current?.scrollIntoView({ block: "start" });
  }, [lectura]);

  const consultar = useCallback(async (body: { codigo?: string; rut?: string }) => {
    if (ocupado.current) return;
    ocupado.current = true;
    operacion.current = null;
    setRes(null);
    setCargando(true); setError(""); setExito("");
    try {
      lector.current?.pause(true);
    } catch { /* */ }
    try {
      const r = await fetch("/api/staff/consultar", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, puesto }),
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
      setLectura((n) => n + 1);
    }
  }, [destellar, puesto]);

  async function iniciarCamara() {
    if (!puesto || camara === "iniciando" || camara === "activa") return;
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
    if (enUnaColumna(resultado.current, controles.current)) controles.current?.scrollIntoView({ block: "start" });
  }

  async function registrar() {
    if (!puesto || !res?.alumno || cartones + personas === 0) return;
    setCargando(true); setError("");
    operacion.current ??= crypto.randomUUID();
    try {
      const r = await fetch("/api/staff/entregar", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operacionId: operacion.current, alumnoId: res.alumno.id, cartones, personas, puesto }),
      });
      if (r.status === 401) { window.location.reload(); return; }
      const data = await r.json().catch(() => null);
      if (!r.ok || !data) throw new Error(data?.error || `Error del servidor (${r.status}). Reintenta.`);
      operacion.current = null;
      const partes = [];
      if (cartones > 0) partes.push(contar(cartones, "cartón entregado", "cartones entregados"));
      if (personas > 0) partes.push(contar(personas, "persona ingresada", "personas ingresadas"));
      const resumen = partes.join(" · ");
      setExito(resumen);
      notificar(resumen);
      const a = res.alumno;
      const nuevo: Alumno = {
        ...a, pagadas: data.pagadas, presenciales: data.presenciales, personas: data.pagadas * 2 + data.presenciales,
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

  const a = res?.alumno;
  const tono = res ? tonoDe(res.estado) : "bad";
  const [titulo, iconoTitulo]: [string, NombreIcono] =
    res?.estado === "ok" ? ["PAGADO", "check"]
      : res?.estado === "acompanante" ? ["INGRESO ACOMPAÑANTE", "personas"]
      : res?.estado === "completo" ? ["YA INGRESARON TODOS", "alerta"]
      : res?.estado === "sin_pago" ? ["SIN PAGO", "cerrar"] : ["NO VÁLIDO", "cerrar"];

  return (
    <main className="ancho staff escaner">
      {destello && <div key={destello.n} className={`destello ${destello.clase}`} aria-hidden="true" />}
      <div className="staff-titulo">
        <h1>Entrada al bingo</h1>
        {children}
      </div>

      <div className="staff-cols">
        <div className="staff-col card controles-escaner" ref={controles}>
          <div className="campo-puesto">
            <label htmlFor="puesto">Tu nombre <span className="muted">(mínimo 3 letras)</span></label>
            <div className="en-linea">
              <input id="puesto" value={nombre} placeholder="Ej. Ana Pérez" required autoComplete="off"
                maxLength={MAX_NOMBRE_OPERADOR} readOnly={camara === "activa" || camara === "iniciando" || cargando}
                onChange={(e) => setNombre(e.target.value)} />
              {camara === "activa" && (
                <Button type="button" disabled={cargando} onClick={() => window.location.reload()}>
                  Cambiar operador
                </Button>
              )}
            </div>
          </div>

          <div className={`visor ${camara}`}>
            <div id="lector" />
            {camara !== "activa" && (
              <div className="visor-vacio">
                <Icono nombre="escanear" />
                <button className="btn" onClick={iniciarCamara} disabled={!puesto || camara === "iniciando"} aria-busy={camara === "iniciando"}>
                  {camara !== "iniciando" && <Icono nombre="camara" />}
                  {camara === "iniciando" ? "Iniciando cámara…" : camara === "error" ? "Reintentar cámara" : "Activar cámara"}
                </button>
              </div>
            )}
            {camara === "activa" && <span className="visor-estado">Cámara activa</span>}
          </div>
          {camara === "error" && (
            <Banner
              variant="error"
              size="sm"
              icon={<Icono nombre="alerta" />}
              description="No se pudo abrir la cámara. Revisa los permisos o busca por RUT."
            />
          )}

          <form className="buscar-rut" onSubmit={(e) => { e.preventDefault(); if (rut && !cargando) { ocupado.current = false; consultar({ rut }); } }}>
            <label htmlFor="rut-alumno">RUT del alumno</label>
            <div className="en-linea">
              <CampoRut id="rut-alumno" value={rut} onChange={setRut} />
              <Button type="submit" variant="primary" size="lg" disabled={!rut || cargando} loading={cargando} icon={<Icono nombre="buscar" />}>
                Buscar
              </Button>
            </div>
          </form>
        </div>

        <div className="staff-col" aria-live="polite" ref={resultado}>
          {!res && !error && (
            <div className="espera">
              {cargando ? (
                <><Icono nombre="reloj" /><strong>Consultando…</strong></>
              ) : (
                <>
                  <Icono nombre="escanear" />
                  <strong>{camara === "activa" ? "Esperando un QR" : "Resultado de la consulta"}</strong>
                  <span>{!puesto
                    ? "Escribe al menos 3 letras de tu nombre para activar la cámara o registrar ingresos."
                    : camara === "activa"
                      ? "Acerca el código del apoderado a la cámara."
                      : "Escanea un código QR o busca al alumno por RUT."}</span>
                </>
              )}
            </div>
          )}
          {error && !res && (
            <Banner
              variant="error"
              icon={<Icono nombre="xCirculo" />}
              description={error}
              action={
                <Banner.Action onClick={siguiente}>
                  {camara === "activa" ? "Reanudar escáner" : "Continuar"}
                </Banner.Action>
              }
            />
          )}

          {res && (
            <section className={`res-card ${tono}`} aria-labelledby="res-titulo">
              <div className="res-cabeza">
                <span className="res-icono" aria-hidden="true"><Icono nombre={iconoTitulo} /></span>
                <h2 id="res-titulo">{titulo}</h2>
              </div>
              <div className="res-cuerpo">
                {a ? (
                  <>
                    <div>
                      <div className="alumno-nombre">{a.nombre}</div>
                      <div className="kumo-acciones-fila mt-8">
                        <Badge variant="info">{a.curso}</Badge>
                        <InlineCopyText
                          value={formatearRut(a.rut)}
                          className="kumo-copiar"
                          labels={{ copyAction: "Copiar RUT", copied: "RUT copiado" }}
                        >
                          {`RUT ${formatearRut(a.rut)}`}
                        </InlineCopyText>
                      </div>
                    </div>
                    <dl className="res-datos">
                      {a.pagadas > 0 && (
                        <div>
                          <dt>Cartones entregados</dt>
                          <dd>{a.entregadas}/{a.pagadas}</dd>
                        </div>
                      )}
                      <div>
                        <dt>Personas ingresadas</dt>
                        <dd>{a.ingresados}/{a.personas}</dd>
                      </div>
                    </dl>
                    {a.presenciales > 0 && (
                      <p className="muted chico mb-0">Incluye {contar(a.presenciales, "entrada presencial", "entradas presenciales")} sin cartón</p>
                    )}
                    {res.estado === "acompanante" && (
                      <p className="mb-0">
                        El cartón ya fue entregado. <strong>Solo marca el ingreso</strong> de quien llega ahora.
                      </p>
                    )}
                  </>
                ) : (
                  <p className="mb-0">{res.mensaje}</p>
                )}

                {a && (a.pendientes > 0 || a.personasPendientes > 0) && (
                  <div className="res-registro">
                    {a.pendientes > 0 && (
                      <Contador etiqueta="Cartones a entregar ahora" valor={cartones} max={a.pendientes} onCambio={setCartones} />
                    )}
                    {a.personasPendientes > 0 && (
                      <Contador etiqueta="Personas que ingresan ahora" valor={personas} max={a.personasPendientes} onCambio={setPersonas} />
                    )}
                  </div>
                )}
                {exito && <div className="exito"><Icono nombre="checkCirculo" />{exito}</div>}
                {error && <div className="error"><Icono nombre="xCirculo" />{error}</div>}
              </div>
              <div className="res-acciones">
                {a && (a.pendientes > 0 || a.personasPendientes > 0) && (
                  <button className="btn ok grande" onClick={registrar} disabled={!puesto || cargando || cartones + personas === 0} aria-busy={cargando}>
                    {cargando ? "Registrando…" : "Registrar"}
                  </button>
                )}
                <button className="btn sec grande" onClick={siguiente} disabled={cargando}>Siguiente<Icono nombre="flecha" /></button>
              </div>
            </section>
          )}
        </div>
      </div>
    </main>
  );
}
