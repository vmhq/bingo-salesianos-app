"use client";

import { useCallback, useEffect, useState } from "react";
import { Badge } from "@cloudflare/kumo/components/badge";
import { Banner } from "@cloudflare/kumo/components/banner";
import { Button } from "@cloudflare/kumo/components/button";
import { Empty } from "@cloudflare/kumo/components/empty";
import { InlineCopyText } from "@cloudflare/kumo/components/inline-copy-text";
import { Table } from "@cloudflare/kumo/components/table";
import { contar } from "@/lib/plural";
import { motivoNoReembolsable } from "@/lib/reembolso";
import { formatearRut, normalizarRut } from "@/lib/rut";
import CampoRut from "../CampoRut";
import Icono from "../Icono";
import { notificar } from "../Notificaciones";
import { usarConfirmar, type OpcionesConfirmar } from "../kumo/DialogoConfirmar";
import SelectorCursoKumo from "../kumo/SelectorCursoKumo";
import { varianteEstadoCompra } from "../kumo/variantes";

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

/**
 * Recordatorio al autorizar un correo cuando ya hay otros: si la familia reclama porque alguien compró primero
 * con su RUT, el correo de esa persona sigue recibiendo el QR (que cubre todas las entradas) hasta quitarlo.
 */
function avisoOtrosCorreos(correos: string[]): string {
  return `Siguen autorizados: ${correos.join(", ")}. Si alguno no es de la familia (por ejemplo, otra persona ` +
    "compró primero con este RUT), quítalo: así su QR deja de servir.";
}

/** Corrección manual de un RUT: correos autorizados, compras con QR retenido, QR nuevo y datos del alumno. */
export default function GestionAlumno({ rutInicial = "" }: { rutInicial?: string }) {
  const [rut, setRut] = useState(rutInicial);
  const [ficha, setFicha] = useState<Ficha | null>(null);
  const [msg, setMsg] = useState<{ clase: "exito" | "error" | "aviso"; texto: string } | null>(null);
  const [cargando, setCargando] = useState(false);
  const [nuevoCorreo, setNuevoCorreo] = useState("");
  const [editando, setEditando] = useState(false);
  const { confirmar, dialogo } = usarConfirmar();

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

  async function accion(body: Record<string, unknown>, confirmacion?: OpcionesConfirmar) {
    if (!ficha) return;
    if (confirmacion) {
      const ok = await confirmar(confirmacion);
      if (!ok) return;
    }
    setCargando(true); setMsg(null);
    try {
      const r = await fetch("/api/admin/alumno", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rut: ficha.alumno.rut, ...body }),
      });
      const d = await r.json();
      if (r.status === 409 && d.requiereConfirmacion) {
        setCargando(false);
        // El reembolso afecta entradas ya usadas: se pide una segunda confirmación explícita
        const confirmarUsadas = await confirmar({
          titulo: "Entradas ya utilizadas",
          descripcion: d.error,
          etiquetaConfirmar: "Reembolsar de todas formas",
          peligroso: true,
        });
        if (confirmarUsadas) await accion({ ...body, aunqueUsadas: true });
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
    void accion(
      { accion: "reembolsar", compraId: c.id },
      {
        titulo: `Reembolsar $${c.monto.toLocaleString("es-CL")}`,
        descripcion: `Se devolverá el total por Mercado Pago a ${c.comprador_email || c.comprador_nombre}. Esta acción no se puede deshacer.`,
        aviso:
          "El QR entregado dejará de funcionar. Si al RUT le quedan entradas vigentes, se enviará un QR nuevo a sus correos autorizados.",
        etiquetaConfirmar: "Confirmar reembolso",
        peligroso: true,
      },
    );
  }

  function guardarAlumno(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void accion({ accion: "editar_alumno", nombre: f.get("nombre"), curso: f.get("curso") });
  }

  const a = ficha?.alumno;
  const retenidas = ficha?.compras.filter((c) => c.qr_retenido && c.estado === "pagado") || [];

  return (
    <div className="card" id="alumno">
      {dialogo}
      <h2><Icono nombre="candado" />Alumnos, correos y QR</h2>
      <p className="muted chico">
        Solo los correos autorizados de un RUT reciben su QR. El primero se autoriza solo con la primera compra pagada;
        si alguien paga con otro correo, su QR queda <strong>retenido</strong> hasta que lo revises aquí.
      </p>
      <form className="en-linea" role="search" onSubmit={(e) => { e.preventDefault(); buscar(rut); }}>
        <CampoRut value={rut} onChange={setRut} placeholder="RUT del alumno" etiqueta="RUT del alumno" />
        <Button type="submit" variant="primary" size="lg" disabled={cargando} loading={cargando} icon={<Icono nombre="buscar" />}>
          Buscar
        </Button>
      </form>
      {msg && (
        <div className="mt-12">
          <Banner
            variant={msg.clase === "error" ? "error" : "alert"}
            size="sm"
            icon={<Icono nombre={msg.clase === "error" ? "xCirculo" : "alerta"} />}
            description={msg.texto}
          />
        </div>
      )}

      {a && ficha && (
        <>
          <div className="mt-16">
            {editando ? (
              <form onSubmit={guardarAlumno}>
                <label htmlFor="ga-nombre">Nombre del alumno</label>
                <input id="ga-nombre" name="nombre" defaultValue={a.nombre} required minLength={3} maxLength={100} />
                <label htmlFor="ga-curso">Curso</label>
                <SelectorCursoKumo id="ga-curso" name="curso" required defaultValue={a.curso} />
                <div className="kumo-acciones-fila mt-12">
                  <Button type="submit" variant="primary" disabled={cargando} loading={cargando}>Guardar</Button>
                  <Button type="button" variant="secondary" onClick={() => setEditando(false)}>Cancelar</Button>
                </div>
              </form>
            ) : (
              <div>
                <div className="kumo-acciones-fila">
                  <strong>{a.nombre}</strong>
                  <Badge variant="info">{a.curso}</Badge>
                  <InlineCopyText
                    value={formatearRut(a.rut)}
                    className="kumo-copiar"
                    labels={{ copyAction: "Copiar RUT", copied: "RUT copiado" }}
                  >
                    {`RUT ${formatearRut(a.rut)}`}
                  </InlineCopyText>
                  <Badge variant="secondary">{`QR …${a.qr}`}</Badge>
                  <Button variant="secondary" size="sm" icon={<Icono nombre="lapiz" />} onClick={() => setEditando(true)}>
                    Corregir nombre/curso
                  </Button>
                </div>
                <p className="muted chico mt-8 mb-0">
                  {a.pagadas} con cartón · {a.presenciales} presenciales · {a.entregadas} cartones entregados · {a.ingresados} ingresaron
                </p>
              </div>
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
                <Button
                  variant="secondary-destructive"
                  size="xs"
                  disabled={cargando}
                  aria-label={`Quitar ${c}`}
                  onClick={() => void accion(
                    { accion: "quitar_correo", email: c },
                    {
                      titulo: "Quitar correo autorizado",
                      descripcion: `¿Quitar a ${c} de los correos autorizados de ${a.nombre}?`,
                      aviso:
                        "Sus compras quedarán retenidas, el QR anterior dejará de servir y se enviará un QR nuevo a los correos autorizados que queden.",
                      etiquetaConfirmar: "Quitar correo",
                      peligroso: true,
                    },
                  )}
                >
                  Quitar
                </Button>
              </li>
            ))}
          </ul>
          <form
            className="en-linea mt-8"
            onSubmit={(e) => {
              e.preventDefault();
              void accion(
                { accion: "agregar_correo", email: nuevoCorreo },
                ficha.correos.length > 0
                  ? {
                    titulo: "Autorizar otro correo",
                    descripcion: `¿Confirmas que ${nuevoCorreo} pertenece a la familia de ${a.nombre}?`,
                    aviso: avisoOtrosCorreos(ficha.correos),
                    etiquetaConfirmar: "Autorizar",
                  }
                  : undefined,
              );
            }}
          >
            <input type="email" value={nuevoCorreo} onChange={(e) => setNuevoCorreo(e.target.value)} placeholder="otro@correo.cl" aria-label="Correo a autorizar" required />
            <Button type="submit" variant="primary" size="lg" disabled={cargando} loading={cargando}>Autorizar</Button>
          </form>

          {retenidas.length > 0 && (
            <div className="mt-16">
              <Banner
                variant="alert"
                icon={<Icono nombre="alerta" />}
                title={`${contar(retenidas.length, "compra", "compras")} con QR retenido`}
                description={
                  <div>
                    <ul className="lista mt-8">
                      {retenidas.map((c) => (
                        <li key={c.id}>
                          <span>
                            {c.comprador_nombre} · {c.comprador_email} · {contar(c.cantidad, "entrada", "entradas")} · ${c.monto.toLocaleString("es-CL")}
                          </span>
                          <div className="kumo-acciones-fila mt-8">
                            <Button
                              variant="primary"
                              size="sm"
                              disabled={cargando || !c.comprador_email}
                              onClick={() => void accion(
                                { accion: "agregar_correo", email: c.comprador_email },
                                {
                                  titulo: "Autorizar correo y enviar QR",
                                  descripcion: `¿Confirmas que ${c.comprador_email} pertenece a la familia de ${a.nombre}?`,
                                  aviso: "Al autorizarlo recibirá el QR con acceso a TODAS las entradas vigentes de este RUT." +
                                    (ficha.correos.length > 0 ? ` ${avisoOtrosCorreos(ficha.correos)}` : ""),
                                  etiquetaConfirmar: "Autorizar y enviar QR",
                                },
                              )}
                            >
                              Autorizar y enviar QR
                            </Button>
                            {!motivoNoReembolsable(c) && (
                              <Button variant="secondary-destructive" size="sm" disabled={cargando} onClick={() => reembolsar(c)}>
                                Reembolsar
                              </Button>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                    <p className="chico mt-8 mb-0">
                      Las compras retenidas no suman cartones ni ingresos en la puerta hasta que las autorices. Si no es de la familia, reembolsa el pago.
                    </p>
                  </div>
                }
              />
            </div>
          )}

          <h3>QR</h3>
          <div className="kumo-acciones-fila">
            <Button
              variant="secondary"
              disabled={cargando}
              icon={<Icono nombre="actualizar" />}
              onClick={() => void accion(
                { accion: "regenerar_qr", enviar: true },
                {
                  titulo: "Regenerar QR y reenviar",
                  descripcion: `Se creará un código QR nuevo para ${a.nombre} y se enviará a sus correos autorizados.`,
                  aviso: "El código QR actual dejará de funcionar inmediatamente en la puerta.",
                  etiquetaConfirmar: "Regenerar QR",
                  peligroso: true,
                },
              )}
            >
              Regenerar QR y enviarlo
            </Button>
          </div>
          <p className="muted chico mt-8 mb-0">
            Úsalo si un QR llegó a quien no correspondía (por ejemplo, después de quitar un correo).
          </p>

          <h3>Compras de este RUT</h3>
          {ficha.compras.length === 0 ? (
            <Empty
              icon={<Icono nombre="recibo" />}
              title="Sin compras registradas"
              description="Este RUT aún no tiene compras asociadas."
            />
          ) : (
            <div className="kumo-tabla-wrap">
              <Table>
                <Table.Header>
                  <Table.Row>
                    <Table.Head>Fecha</Table.Head>
                    <Table.Head>Comprador</Table.Head>
                    <Table.Head>Cant.</Table.Head>
                    <Table.Head>Monto</Table.Head>
                    <Table.Head>Estado</Table.Head>
                    <Table.Head>QR</Table.Head>
                    <Table.Head />
                  </Table.Row>
                </Table.Header>
                <Table.Body>
                  {ficha.compras.map((c) => (
                    <Table.Row key={c.id}>
                      <Table.Cell data-etiqueta="Fecha">{new Date(c.created_at).toLocaleString("es-CL", { timeZone: "America/Santiago", dateStyle: "short", timeStyle: "short" })}</Table.Cell>
                      <Table.Cell data-etiqueta="Comprador">{c.comprador_nombre}<br /><span className="muted">{c.comprador_email || "—"}</span></Table.Cell>
                      <Table.Cell data-etiqueta="Cant.">{c.cantidad}</Table.Cell>
                      <Table.Cell data-etiqueta="Monto">${c.monto.toLocaleString("es-CL")}</Table.Cell>
                      <Table.Cell data-etiqueta="Estado">
                        <div className="pila">
                          <Badge variant={varianteEstadoCompra(c.estado)}>{c.estado}</Badge>
                          {c.mp_payment_id && (
                            <InlineCopyText
                              value={c.mp_payment_id}
                              className="kumo-copiar"
                              labels={{ copyAction: "Copiar ID de pago MP", copied: "ID MP copiado" }}
                            >
                              {`MP ${c.mp_payment_id}`}
                            </InlineCopyText>
                          )}
                        </div>
                      </Table.Cell>
                      <Table.Cell data-etiqueta="QR">
                        {c.estado !== "pagado" ? "—" : c.qr_retenido ? (
                          <Badge variant="warning">retenido</Badge>
                        ) : !c.comprador_email ? "—" : c.email_enviado_at ? (
                          <Badge variant="success">enviado</Badge>
                        ) : (
                          <Badge variant="error">sin enviar</Badge>
                        )}
                      </Table.Cell>
                      <Table.Cell data-etiqueta="Acción">
                        {!motivoNoReembolsable(c) && (
                          <Button variant="secondary-destructive" size="xs" disabled={cargando} onClick={() => reembolsar(c)}>
                            Reembolsar
                          </Button>
                        )}
                      </Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
              </Table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
