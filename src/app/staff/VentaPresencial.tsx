"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@cloudflare/kumo/components/badge";
import { Banner } from "@cloudflare/kumo/components/banner";
import { Button } from "@cloudflare/kumo/components/button";
import { Tabs } from "@cloudflare/kumo/components/tabs";
import { formatearRut, normalizarRut } from "@/lib/rut";
import TerminalPoint from "./TerminalPoint";
import { esCursoValido } from "@/lib/cursos";
import CampoRut from "../CampoRut";
import Icono from "../Icono";
import { notificar } from "../Notificaciones";
import { usarConfirmar } from "../kumo/DialogoConfirmar";
import SelectorCursoKumo from "../kumo/SelectorCursoKumo";
import { errorMontoPoint, MAX_CANTIDAD_COMPRA } from "@/lib/limites-point";

/**
 * Venta presencial: SOLO INGRESO (sin cartón), 1 persona por entrada.
 * RUT del alumno opcional. Por defecto el ingreso se marca al pagar.
 */
type Medio = "point" | "efectivo" | "pos";

type Resultado = {
  duplicado?: boolean; monto: number; cantidad: number; ingresar: boolean; medio: Medio;
  correo: "enviado" | "sin_correo" | "error" | "ya_registrada" | "retenido";
  alumno: { nombre: string; curso: string; rut: string } | null;
};

type Cobro = { compraId: string; monto: number; estado: string; aviso?: string; sondeoDetenido?: boolean };

const NOMBRE: Record<Medio, string> = { point: "POS Point", efectivo: "Efectivo", pos: "POS (manual)" };

function leer(k: string) { try { return localStorage.getItem(k) || ""; } catch { return ""; } }
function guardar(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* */ } }

export default function VentaPresencial({ precio }: { precio: number }) {
  const router = useRouter();
  const { confirmar, dialogo } = usarConfirmar();
  const [id, setId] = useState(() => crypto.randomUUID());
  const [medio, setMedio] = useState<Medio>("point");
  const [terminal, setTerminal] = useState("");
  const [cantidad, setCantidad] = useState(1);
  const [ingresar, setIngresar] = useState(true);
  const [conAlumno, setConAlumno] = useState(false);
  const [rut, setRut] = useState("");
  const [nombre, setNombre] = useState("");
  const [curso, setCurso] = useState("");
  const [email, setEmail] = useState("");
  const [referencia, setReferencia] = useState("");
  const [infoRut, setInfoRut] = useState("");
  const [puesto, setPuesto] = useState("");
  const [error, setError] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [res, setRes] = useState<Resultado | null>(null);
  const [cobro, setCobro] = useState<Cobro | null>(null);
  const sondeo = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => setPuesto(leer("bingo_puesto")), []);
  useEffect(() => () => { if (sondeo.current) clearInterval(sondeo.current); }, []);

  const total = cantidad * precio;
  const errorPoint = medio === "point" ? errorMontoPoint(total) : null;

  async function buscarRut() {
    setInfoRut("");
    if (!rut) return;
    const n = normalizarRut(rut);
    if (!n) { setInfoRut("RUT no válido"); return; }
    setRut(formatearRut(n));
    try {
      const r = await fetch("/api/staff/consultar", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rut: n }),
      });
      const d = await r.json();
      if (d.alumno) {
        if (!nombre) setNombre(d.alumno.nombre);
        if (!curso && esCursoValido(d.alumno.curso)) setCurso(d.alumno.curso);
        setInfoRut(`Ya registrado: ${d.alumno.nombre} (${d.alumno.curso})`);
      } else {
        setInfoRut("Alumno nuevo");
      }
    } catch { /* sin conexión: se puede seguir igual */ }
  }

  function datosBase() {
    const usarAlumno = conAlumno && rut.trim() !== "";
    return {
      id, cantidad, ingresar, puesto,
      rut: usarAlumno ? rut : "", alumnoNombre: usarAlumno ? nombre : "", curso: usarAlumno ? curso : "",
      email: usarAlumno ? email.trim() : "",
    };
  }

  async function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    if (conAlumno && rut && !normalizarRut(rut)) { setError("El RUT del alumno no es válido (o desmarca “Asociar a un alumno”)."); return; }
    if (medio === "point" && !terminal) { setError("Elige el POS Point de esta caja."); return; }
    if (errorPoint) { setError(errorPoint); return; }

    if (medio === "point") {
      setEnviando(true);
      try {
        const r = await fetch("/api/staff/pos/cobrar", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...datosBase(), terminalId: terminal }),
        });
        if (r.status === 401) { window.location.reload(); return; }
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || "Error");
        setCobro({ compraId: d.compraId, monto: d.monto ?? total, estado: "esperando" });
        iniciarSondeo(d.compraId);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Error inesperado");
        setId(crypto.randomUUID());
      } finally {
        setEnviando(false);
      }
      return;
    }

    const ok = await confirmar({
      titulo: `Registrar $${total.toLocaleString("es-CL")} (${medio === "pos" ? "POS manual" : "Efectivo"})`,
      descripcion: `¿Confirmas el registro de ${cantidad} entrada(s) presencial(es) por $${total.toLocaleString("es-CL")} en ${medio === "pos" ? "POS (manual)" : "efectivo"}?`,
      aviso: ingresar ? `Se marcará el ingreso inmediato de ${cantidad} persona(s) (sin cartón).` : undefined,
      etiquetaConfirmar: "Registrar pago",
    });
    if (!ok) return;
    setEnviando(true);
    try {
      const r = await fetch("/api/staff/venta-presencial", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...datosBase(), medio, referencia }),
      });
      if (r.status === 401) { window.location.reload(); return; }
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Error");
      setRes({ ...d, medio, cantidad, ingresar });
      notificar(`Venta registrada: $${total.toLocaleString("es-CL")} (${NOMBRE[medio]})`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error inesperado. Revisa la conexión y reintenta (no se duplicará).");
    } finally {
      setEnviando(false);
    }
  }

  function detenerSondeo() {
    if (sondeo.current) {
      clearInterval(sondeo.current);
      sondeo.current = null;
    }
  }

  async function consultarEstado(compraId: string): Promise<boolean> {
    try {
      const r = await fetch(`/api/staff/pos/estado?compra=${encodeURIComponent(compraId)}`);
      if (r.status === 401) {
        detenerSondeo();
        window.location.reload();
        return true;
      }
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.estado) {
        setCobro((c) => c && { ...c, aviso: d.error || "No se pudo consultar el estado, reintentando…" });
        return false;
      }
      if (d.estado === "pagado") {
        detenerSondeo();
        setCobro(null);
        setRes({ ...d, medio: "point" });
        notificar(`Cobro POS aprobado: $${(d.monto ?? total).toLocaleString("es-CL")}`);
        router.refresh();
        return true;
      }
      const terminado = ["rechazado", "cancelado", "expirado", "error_monto"].includes(d.estado);
      if (terminado) detenerSondeo();
      setCobro((c) => c && { ...c, estado: d.estado, aviso: d.aviso, sondeoDetenido: false });
      return terminado;
    } catch {
      setCobro((c) => c && { ...c, aviso: "Sin conexión, reintentando…" });
      return false;
    }
  }

  function iniciarSondeo(compraId: string) {
    detenerSondeo();
    const t0 = Date.now();
    sondeo.current = setInterval(async () => {
      const terminado = await consultarEstado(compraId);
      if (!terminado && Date.now() - t0 > 6 * 60_000) {
        detenerSondeo();
        setCobro((c) => c && {
          ...c,
          sondeoDetenido: true,
          aviso: "Pasaron 6 minutos sin confirmación automática. Revisa el POS o consulta el estado manualmente.",
        });
      }
    }, 3000);
  }

  async function consultarAhora() {
    if (!cobro) return;
    setCobro((c) => c && { ...c, aviso: "Consultando estado…", sondeoDetenido: false });
    const terminado = await consultarEstado(cobro.compraId);
    if (!terminado) iniciarSondeo(cobro.compraId);
  }

  async function cancelarCobro() {
    if (!cobro) return;
    try {
      const r = await fetch("/api/staff/pos/cancelar", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ compra: cobro.compraId }),
      });
      if (r.status === 401) { detenerSondeo(); window.location.reload(); return; }
      const d = await r.json().catch(() => ({}));
      if (d.estado === "pagado") { await consultarEstado(cobro.compraId); return; }
      if (!r.ok) { setCobro((c) => c && { ...c, aviso: d.error || "No se pudo cancelar. Cancélalo en el POS." }); return; }
      const estado = d.estado || "cancelado";
      if (["rechazado", "cancelado", "expirado", "error_monto"].includes(estado)) detenerSondeo();
      setCobro((c) => c && { ...c, estado, aviso: undefined, sondeoDetenido: false });
    } catch {
      setCobro((c) => c && { ...c, aviso: "No se pudo cancelar. Cancélalo en el POS." });
    }
  }

  function reintentar() {
    detenerSondeo();
    setCobro(null); setError(""); setId(crypto.randomUUID());
  }

  function nuevaVenta() {
    detenerSondeo();
    setId(crypto.randomUUID());
    setRut(""); setNombre(""); setCurso(""); setEmail(""); setReferencia(""); setInfoRut("");
    setCantidad(1); setIngresar(true); setConAlumno(false); setRes(null); setCobro(null); setError("");
  }

  if (res) {
    return (
      <div className="card staff-col venta-form" aria-live="polite">
        <div className="resultado ok">
          <div className="grande"><Icono nombre={res.duplicado ? "alerta" : "checkCirculo"} />{res.duplicado ? "YA REGISTRADA" : "PAGO REGISTRADO"}</div>
          {res.alumno && (
            <>
              <div className="nombre">{res.alumno.nombre}</div>
              <div>{res.alumno.curso} · RUT {formatearRut(res.alumno.rut)}</div>
            </>
          )}
          <div className="mt-8 texto-grande">
            {res.cantidad} entrada(s) presencial(es) · <strong>${res.monto.toLocaleString("es-CL")}</strong> · <Badge variant="secondary">{NOMBRE[res.medio]}</Badge>
          </div>
          {res.ingresar && !res.duplicado ? (
            <div className="exito"><Icono nombre="personas" />Pueden ingresar {res.cantidad} persona(s) · sin cartón</div>
          ) : !res.duplicado && (
            <div className="mt-12 izq">
              <Banner
                variant="alert"
                size="sm"
                icon={<Icono nombre="alerta" />}
                description={`Ingreso NO marcado: ${res.alumno ? "deberán pasar por el escáner con el RUT o QR del alumno." : "márcalo en la puerta."}`}
              />
            </div>
          )}
          {res.correo === "enviado" && <div className="exito"><Icono nombre="correo" />QR enviado por correo</div>}
          {res.correo === "error" && (
            <div className="mt-8 izq">
              <Banner variant="alert" size="sm" description="El correo aún no se envía." />
            </div>
          )}
          {res.correo === "retenido" && (
            <div className="mt-8 izq">
              <Banner
                variant="alert"
                size="sm"
                icon={<Icono nombre="candado" />}
                description="QR no enviado: ese correo no está autorizado para este RUT. Si la persona es de la familia, autorízalo en Panel → Alumnos y QR."
              />
            </div>
          )}
        </div>
        <button className="btn" onClick={nuevaVenta}><Icono nombre="mas" />Nueva venta</button>
      </div>
    );
  }

  if (cobro) {
    const fallido = ["rechazado", "cancelado", "expirado", "error_monto"].includes(cobro.estado);
    return (
      <div className="card staff-col venta-form" aria-live="polite">
        <div className={`resultado ${fallido ? "bad" : "warn"}`}>
          {!fallido ? (
            <>
              <div className="grande"><Icono nombre="tarjeta" />${cobro.monto.toLocaleString("es-CL")}</div>
              <div className="nombre">
                {cobro.estado === "en_terminal" ? "Pase la tarjeta en el POS"
                  : cobro.estado === "accion_requerida" ? "El POS pide una confirmación: revísalo"
                  : cobro.estado === "cancelacion_solicitada" ? "Cancelación solicitada, esperando al POS…"
                  : "Enviando cobro al POS…"}
              </div>
              <div className="mt-8">{cantidad} entrada(s) presencial(es){conAlumno && nombre ? ` · ${nombre}` : ""}</div>
              {cobro.estado === "esperando" && (
                <p className="mt-8 mb-0">Si el cobro no aparece en el POS, presiona <strong>Actualizar</strong> o el <strong>botón verde</strong> del terminal.</p>
              )}
              <p className="muted mt-12 mb-0" aria-busy={!cobro.sondeoDetenido}>
                {cobro.sondeoDetenido
                  ? "El sondeo automático se detuvo. Usa el botón de abajo para consultar de nuevo."
                  : "Esta pantalla se actualiza sola cuando Mercado Pago confirma el pago."}
              </p>
            </>
          ) : (
            <>
              <div className="grande">
                <Icono nombre={cobro.estado === "error_monto" ? "alerta" : "xCirculo"} />
                {cobro.estado === "rechazado" ? "PAGO RECHAZADO" : cobro.estado === "error_monto" ? "MONTO DISTINTO" : "COBRO CANCELADO"}
              </div>
              <div>
                {cobro.estado === "error_monto"
                  ? "El monto cobrado no coincide. Revisa el panel antes de dejar ingresar."
                  : "No se registró ninguna venta. Puedes reintentar o cobrar en efectivo."}
              </div>
            </>
          )}
          {cobro.aviso && (
            <div className="mt-12 izq">
              <Banner variant="alert" size="sm" description={cobro.aviso} />
            </div>
          )}
        </div>
        {fallido ? (
          <>
            <button className="btn" onClick={reintentar}><Icono nombre="actualizar" />Reintentar (mismos datos)</button>
            <button className="btn sec" onClick={nuevaVenta}>Nueva venta</button>
          </>
        ) : (
          <>
            {cobro.sondeoDetenido && (
              <button className="btn" onClick={consultarAhora}><Icono nombre="actualizar" />Consultar estado ahora</button>
            )}
            <button className="btn sec" onClick={cancelarCobro} disabled={cobro.estado === "cancelacion_solicitada"}>Cancelar cobro</button>
          </>
        )}
      </div>
    );
  }

  return (
    <form className="card staff-col venta-form" onSubmit={enviar}>
      {dialogo}
      <p className="muted mt-0">
        Solo ingreso, <strong className="texto-normal">sin cartón</strong> · 1 persona por entrada ·{" "}
        <strong className="texto-normal">${precio.toLocaleString("es-CL")}</strong> c/u
      </p>

      <div role="group" aria-labelledby="vp-medio">
        <div id="vp-medio" className="etiqueta">Medio de pago</div>
        <Tabs
          variant="segmented"
          value={medio === "pos" ? "point" : medio}
          onValueChange={(v) => setMedio(v as Medio)}
          tabs={[
            { value: "point", label: <span className="con-icono"><Icono nombre="tarjeta" />POS Point</span> },
            { value: "efectivo", label: <span className="con-icono"><Icono nombre="billete" />Efectivo</span> },
          ]}
        />
        {medio === "pos" && (
          <div className="mt-8">
            <Badge variant="warning">Modo manual de POS activo</Badge>
          </div>
        )}
      </div>
      {medio === "point" && <TerminalPoint valor={terminal} onCambio={setTerminal} />}

      <div className="cantidad" role="group" aria-labelledby="vp-cantidad" aria-describedby="vp-cantidad-detalle">
        <div>
          <div id="vp-cantidad" className="cantidad-titulo">Entradas</div>
          <div id="vp-cantidad-detalle" className="muted chico">{cantidad} {cantidad === 1 ? "persona" : "personas"} · sin cartón</div>
        </div>
        <div className="contador pildora">
          <button type="button" onClick={() => setCantidad((c) => Math.max(1, c - 1))} aria-label="Quitar una entrada">−</button>
          <output aria-live="polite">{cantidad}</output>
          <button type="button" className="mas" onClick={() => setCantidad((c) => Math.min(MAX_CANTIDAD_COMPRA, c + 1))} aria-label="Agregar una entrada">+</button>
        </div>
      </div>

      <label className="casilla">
        <input type="checkbox" checked={ingresar} onChange={(e) => setIngresar(e.target.checked)} />
        Marcar el ingreso {medio === "point" ? "apenas se apruebe el pago" : "ahora"}
      </label>

      <label className="casilla">
        <input type="checkbox" checked={conAlumno} onChange={(e) => setConAlumno(e.target.checked)} />
        Asociar a un alumno (opcional)
      </label>
      {conAlumno && (
        <div className="subgrupo">
          <label htmlFor="vp-rut" className="mt-0">RUT del alumno</label>
          <CampoRut id="vp-rut" value={rut} onChange={setRut} onBlur={buscarRut} invalido={infoRut === "RUT no válido"} />
          {infoRut && (
            <div className="mt-8">
              <Badge variant={infoRut === "RUT no válido" ? "error" : "info"}>{infoRut}</Badge>
            </div>
          )}
          <div className="fila">
            <div>
              <label htmlFor="vp-nombre">Nombre del alumno</label>
              <input id="vp-nombre" maxLength={100} value={nombre} onChange={(e) => setNombre(e.target.value)} />
            </div>
            <div>
              <label htmlFor="vp-curso">Curso</label>
              <SelectorCursoKumo id="vp-curso" value={curso} onChange={setCurso} />
            </div>
          </div>
          <label htmlFor="vp-email">Correo para enviar el QR del alumno (opcional)</label>
          <input id="vp-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Útil si no marcas el ingreso ahora" />
        </div>
      )}

      {medio === "pos" && (
        <>
          <label htmlFor="vp-ref">N° de comprobante POS (opcional)</label>
          <input id="vp-ref" maxLength={60} value={referencia} onChange={(e) => setReferencia(e.target.value)} />
        </>
      )}

      <label htmlFor="vp-puesto">Caja / persona que registra</label>
      <input id="vp-puesto" value={puesto} placeholder="Ej: Caja 1 - Ana" maxLength={30}
        onChange={(e) => { setPuesto(e.target.value); guardar("bingo_puesto", e.target.value); }} />

      <div className="total">
        <span>Total a cobrar</span>
        <strong>${total.toLocaleString("es-CL")}</strong>
      </div>

      {errorPoint && !error && (
        <div className="mt-12">
          <Banner variant="error" size="sm" icon={<Icono nombre="alerta" />} description={errorPoint} />
        </div>
      )}
      {error && (
        <div className="mt-12">
          <Banner variant="error" size="sm" icon={<Icono nombre="xCirculo" />} description={error} />
        </div>
      )}
      <button className="btn ok grande" type="submit" disabled={enviando || !!errorPoint} aria-busy={enviando}>
        {enviando
          ? "Enviando…"
          : medio === "point" ? <><Icono nombre="tarjeta" />Cobrar en POS</> : medio === "pos" ? "Registrar pago POS (manual)" : "Registrar pago en efectivo"}
      </button>
      <div className="kumo-acciones-fila mt-12">
        {medio === "pos" ? (
          <Button type="button" variant="secondary" size="sm" onClick={() => setMedio("point")}>
            Volver al cobro automático
          </Button>
        ) : (
          <>
            <span className="muted chico">¿El POS no responde o se cobró por fuera?</span>
            <Button type="button" variant="secondary" size="xs" onClick={() => setMedio("pos")}>
              Registrar POS manualmente
            </Button>
          </>
        )}
      </div>
    </form>
  );
}
