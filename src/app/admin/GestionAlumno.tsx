"use client";

import { useCallback, useEffect, useState } from "react";
import { motivoNoReembolsable } from "@/lib/reembolso";
import { formatearRut, normalizarRut } from "@/lib/rut";
import SelectorCurso from "../SelectorCurso";
import CampoRut from "../CampoRut";
import Icono from "../Icono";
import { notificar } from "../Notificaciones";

type Ficha = {
  alumno: {
    id: string; rut: string; nombre: string; curso: string; qr: string;
    pagadas: number; presenciales: number; entregadas: number; ingresados: number;
  };
  correos: string[];
  compras: {
    id: string; created_at: string; comprador_nombre: string; comprador_email: string | null; cantidad: number;
    monto: number; estado: string; medio_pago: string; tipo_entrada: string; qr_retenido: boolean; email_enviado_at: string | null; mp_payment_id: string | null;
  }[];
};

/** Corrección manual de un RUT: correos autorizados, compras con QR retenido, QR nuevo y datos del alumno. */
export default function GestionAlumno({ rutInicial = "" }: { rutInicial?: string }) {
  const [rut, setRut] = useState(rutInicial);
  const [ficha, setFicha] = useState<Ficha | null>(null);
  const [msg, setMsg] = useState<{ clase: "exito" | "error" | "aviso"; texto: string } | null>(null);
  const [cargando, setCargando] = useState(false);
  const [nuevoCorreo, setNuevoCorreo] = useState("");
  const [editando, setEditando] = useState(false);

  const buscar = useCallback(async (valor: string) => {
    setMsg(null); setFicha(null); setEditando(false);
    const n = normalizarRut(valor);
    if (!n) { setMsg({ clase: "error", texto: "RUT no válido" }); return; }
    setRut(formatearRut(n));
    setCargando(true);
    try {
      const r = await fetch(`/api/admin/alumno?rut=${encodeURIComponent(n)}`);
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Error");
      setFicha(d);
    } catch (e) {
      setMsg({ clase: "error", texto: e instanceof Error ? e.message : "Error" });
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => { if (rutInicial) buscar(rutInicial); }, [rutInicial, buscar]);

  async function accion(body: Record<string, unknown>, confirmar?: string) {
    if (!ficha || (confirmar && !confirm(confirmar))) return;
    setCargando(true); setMsg(null);
    try {
      const r = await fetch("/api/admin/alumno", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rut: ficha.alumno.rut, ...body }),
      });
      const d = await r.json();
      if (r.status === 409 && d.requiereConfirmacion) {
        // El reembolso afecta entradas ya usadas: se pide una segunda confirmación
        if (confirm(d.error)) await accion({ ...body, aunqueUsadas: true });
        return;
      }
      if (!r.ok) throw new Error(d.error || "Error");
      setFicha(d);
      notificar(d.mensaje);
      setNuevoCorreo(""); setEditando(false);
    } catch (e) {
      setMsg({ clase: "error", texto: e instanceof Error ? e.message : "Error" });
    } finally {
      setCargando(false);
    }
  }

  function reembolsar(c: Ficha["compras"][number]) {
    accion(
      { accion: "reembolsar", compraId: c.id },
      `¿Reembolsar $${c.monto.toLocaleString("es-CL")} a ${c.comprador_email || c.comprador_nombre}? Se devolverá el total por Mercado Pago y no se puede deshacer. El QR entregado dejará de funcionar; si al RUT le quedan entradas, se enviará uno nuevo a sus correos autorizados.`,
    );
  }

  function guardarAlumno(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    accion({ accion: "editar_alumno", nombre: f.get("nombre"), curso: f.get("curso") });
  }

  const a = ficha?.alumno;
  const retenidas = ficha?.compras.filter((c) => c.qr_retenido && c.estado === "pagado") || [];

  return (
    <div className="card" id="alumno">
      <h2><Icono nombre="candado" />Alumnos, correos y QR</h2>
      <p className="muted chico">
        Solo los correos autorizados de un RUT reciben su QR. El primero se autoriza solo con la primera compra pagada;
        si alguien paga con otro correo, su QR queda <strong>retenido</strong> hasta que lo revises aquí.
      </p>
      <form className="en-linea" role="search" onSubmit={(e) => { e.preventDefault(); buscar(rut); }}>
        <CampoRut value={rut} onChange={setRut} placeholder="RUT del alumno" etiqueta="RUT del alumno" />
        <button className="btn pequeno" disabled={cargando} aria-busy={cargando}>{!cargando && <Icono nombre="buscar" />}Buscar</button>
      </form>
      {msg && <div className={msg.clase}><Icono nombre={msg.clase === "error" ? "xCirculo" : "alerta"} />{msg.texto}</div>}

      {a && ficha && (
        <>
          <div className="mt-16">
            {editando ? (
              <form onSubmit={guardarAlumno}>
                <label htmlFor="ga-nombre">Nombre del alumno</label>
                <input id="ga-nombre" name="nombre" defaultValue={a.nombre} required minLength={3} maxLength={100} />
                <label htmlFor="ga-curso">Curso</label>
                <SelectorCurso id="ga-curso" name="curso" required defaultValue={a.curso} />
                <div className="acciones mt-12">
                  <button className="btn pequeno" disabled={cargando}>Guardar</button>
                  <button type="button" className="btn sec pequeno" onClick={() => setEditando(false)}>Cancelar</button>
                </div>
              </form>
            ) : (
              <p className="m-0">
                <strong>{a.nombre}</strong> · {a.curso} · <span className="muted">RUT {formatearRut(a.rut)} · QR …{a.qr}</span>{" "}
                <button className="btn sec mini" onClick={() => setEditando(true)}><Icono nombre="lapiz" />Corregir nombre/curso</button>
                <br />
                <span className="muted">
                  {a.pagadas} con cartón · {a.presenciales} presenciales · {a.entregadas} cartones entregados · {a.ingresados} ingresaron
                </span>
              </p>
            )}
          </div>

          <h3><Icono nombre="correo" /> Correos autorizados</h3>
          {ficha.correos.length === 0 && (
            <p className="muted m-0">Ninguno: el correo de la próxima compra pagada quedará autorizado.</p>
          )}
          <ul className="correos">
            {ficha.correos.map((c) => (
              <li key={c}>
                <span>{c}</span>
                <button
                  className="btn sec mini" disabled={cargando} aria-label={`Quitar ${c}`}
                  onClick={() => accion(
                    { accion: "quitar_correo", email: c },
                    `¿Quitar ${c}? Sus compras quedarán retenidas, el QR anterior dejará de servir y se enviará un QR nuevo a los correos autorizados que queden.`,
                  )}
                >Quitar</button>
              </li>
            ))}
          </ul>
          <form
            className="en-linea mt-8"
            onSubmit={(e) => { e.preventDefault(); accion({ accion: "agregar_correo", email: nuevoCorreo }); }}
          >
            <input type="email" value={nuevoCorreo} onChange={(e) => setNuevoCorreo(e.target.value)} placeholder="otro@correo.cl" aria-label="Correo a autorizar" required />
            <button className="btn pequeno" disabled={cargando}>Autorizar</button>
          </form>

          {retenidas.length > 0 && (
            <div className="aviso">
              <strong className="con-icono"><Icono nombre="alerta" />{retenidas.length} compra(s) con QR retenido</strong>
              <ul className="lista mt-8">
                {retenidas.map((c) => (
                  <li key={c.id}>
                    {c.comprador_nombre} · {c.comprador_email} · {c.cantidad} entrada(s) · ${c.monto.toLocaleString("es-CL")}{" "}
                    <button
                      className="btn mini" disabled={cargando || !c.comprador_email}
                      onClick={() => accion(
                        { accion: "agregar_correo", email: c.comprador_email },
                        `¿${c.comprador_email} es de la familia? Se autorizará y recibirá el QR (con acceso a TODAS las entradas de este RUT).`,
                      )}
                    >Autorizar y enviar QR</button>{" "}
                    {!motivoNoReembolsable(c) && (
                      <button className="btn sec mini" disabled={cargando} onClick={() => reembolsar(c)}>Reembolsar</button>
                    )}
                  </li>
                ))}
              </ul>
              <p className="muted chico mt-8 mb-0">
                Las compras retenidas no suman cartones ni ingresos en la puerta hasta que las autorices. Si no es de la familia, reembolsa el pago.
              </p>
            </div>
          )}

          <h3>QR</h3>
          <div className="acciones">
            <button
              className="btn sec pequeno" disabled={cargando}
              onClick={() => accion(
                { accion: "regenerar_qr", enviar: true },
                "Se creará un QR nuevo y el actual dejará de servir. Se enviará el nuevo a los correos autorizados. ¿Continuar?",
              )}
            ><Icono nombre="actualizar" />Regenerar QR y enviarlo</button>
          </div>
          <p className="muted chico mt-8 mb-0">
            Úsalo si un QR llegó a quien no correspondía (por ejemplo, después de quitar un correo).
          </p>

          <h3>Compras de este RUT</h3>
          <div className="tabla">
            <table>
              <thead><tr><th>Fecha</th><th>Comprador</th><th>Cant.</th><th>Monto</th><th>Estado</th><th>QR</th><th></th></tr></thead>
              <tbody>
                {ficha.compras.map((c) => (
                  <tr key={c.id}>
                    <td>{new Date(c.created_at).toLocaleString("es-CL", { timeZone: "America/Santiago", dateStyle: "short", timeStyle: "short" })}</td>
                    <td>{c.comprador_nombre}<br /><span className="muted">{c.comprador_email || "—"}</span></td>
                    <td>{c.cantidad}</td>
                    <td>${c.monto.toLocaleString("es-CL")}</td>
                    <td><span className={`chip ${c.estado}`}>{c.estado}</span></td>
                    <td>{c.estado !== "pagado" ? "—" : c.qr_retenido
                      ? <span className="con-icono"><Icono nombre="candado" />retenido</span>
                      : !c.comprador_email ? "—" : c.email_enviado_at
                        ? <span className="con-icono texto-ok"><Icono nombre="check" />enviado</span>
                        : <span className="con-icono texto-bad"><Icono nombre="xCirculo" />sin enviar</span>}</td>
                    <td>{!motivoNoReembolsable(c) && <button className="btn sec mini" disabled={cargando} onClick={() => reembolsar(c)}>Reembolsar</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
