"use client";

import { useState } from "react";
import Link from "next/link";
import { Badge } from "@cloudflare/kumo/components/badge";
import { Banner } from "@cloudflare/kumo/components/banner";
import { Button } from "@cloudflare/kumo/components/button";
import { Empty } from "@cloudflare/kumo/components/empty";
import { InlineCopyText } from "@cloudflare/kumo/components/inline-copy-text";
import { Table } from "@cloudflare/kumo/components/table";
import { Tabs } from "@cloudflare/kumo/components/tabs";
import { Tooltip } from "@cloudflare/kumo/components/tooltip";
import { formatearRut } from "@/lib/rut";
import type { Compra, EventoPago } from "@/bd/tipos";
import Icono from "../Icono";
import { varianteEstadoCompra, varianteMedioPago } from "../kumo/variantes";
import AccionesAdmin from "./AccionesAdmin";
import GestionAlumno from "./GestionAlumno";
import PeriodoVentaAdmin from "./PeriodoVentaAdmin";
import PrecioAdmin from "./PrecioAdmin";

/** RUT asociado a una alerta (p. ej. "correo_no_autorizado"), para buscarlo en la ficha del alumno. */
function rutDeEvento(e: EventoPago): string | null {
  const rut = (e.detalle as { rut?: unknown } | null)?.rut;
  return typeof rut === "string" && rut ? rut : null;
}

export type FilaCompraAdmin = Compra & { alumnos: { rut: string; nombre: string; curso: string } | null };

const NOMBRE_MEDIO: Record<string, string> = {
  mercadopago: "Mercado Pago",
  efectivo: "Efectivo",
  pos: "POS",
};

type Pestana = "compras" | "alumnos" | "config" | "alertas";

export default function SeccionesAdmin(props: {
  q: string;
  rutFicha: string;
  compras: FilaCompraAdmin[];
  retenidas: FilaCompraAdmin[];
  eventos: EventoPago[];
  precio: { online: number; presencial: number };
  periodoInicioLocal: string;
  periodoTerminoLocal: string;
  periodoClave: string;
  zona: string;
  resumenVenta: string;
}) {
  const [pestana, setPestana] = useState<Pestana>(() => (props.rutFicha ? "alumnos" : "compras"));
  const [rutActivo, setRutActivo] = useState(props.rutFicha);

  function abrirFicha(rut: string) {
    setRutActivo(rut);
    setPestana("alumnos");
  }

  return (
    <div className="kumo-tabs-admin">
      {props.retenidas.length > 0 && pestana !== "alumnos" && (
        <div className="mb-8">
          <Banner
            variant="alert"
            icon={<Icono nombre="candado" />}
            title={`${props.retenidas.length} compra(s) con QR retenido por revisar`}
            description="Hay pagos hechos con un correo distinto al autorizado para ese RUT. Revisa cada caso para autorizarlo o reembolsarlo."
            action={
              <Banner.Action onClick={() => setPestana("alumnos")}>
                Revisar ahora
              </Banner.Action>
            }
          />
        </div>
      )}

      <Tabs
        variant="segmented"
        value={pestana}
        onValueChange={(v) => setPestana(v as Pestana)}
        labels={{ scrollStart: "Desplazar pestañas a la izquierda", scrollEnd: "Desplazar pestañas a la derecha" }}
        tabs={[
          {
            value: "compras",
            label: (
              <span className="con-icono">
                <Icono nombre="recibo" />
                Compras
                <Badge variant="secondary">{props.compras.length}</Badge>
              </span>
            ),
          },
          {
            value: "alumnos",
            label: (
              <span className="con-icono">
                <Icono nombre="candado" />
                Alumnos y QR
                {props.retenidas.length > 0 && <Badge variant="warning">{props.retenidas.length}</Badge>}
              </span>
            ),
          },
          {
            value: "config",
            label: (
              <span className="con-icono">
                <Icono nombre="precio" />
                Precios y acciones
              </span>
            ),
          },
          {
            value: "alertas",
            label: (
              <span className="con-icono">
                <Icono nombre="alerta" />
                Alertas
                {props.eventos.length > 0 && <Badge variant="error">{props.eventos.length}</Badge>}
              </span>
            ),
          },
        ]}
      />

      {pestana === "compras" && (
        <div className="kumo-panel-tab">
          <div className="card">
            <h2><Icono nombre="recibo" />Compras recientes</h2>
            <form className="en-linea buscador" role="search">
              <input name="q" defaultValue={props.q} placeholder="Buscar por RUT o correo" aria-label="Buscar por RUT o correo" />
              <Button type="submit" variant="primary" size="lg" icon={<Icono nombre="buscar" />}>
                Buscar
              </Button>
              {props.q && (
                <Button type="button" variant="secondary" size="lg" onClick={() => { window.location.href = "/admin"; }}>
                  Limpiar
                </Button>
              )}
            </form>

            {props.compras.length === 0 ? (
              <div className="mt-16">
                <Empty
                  icon={<Icono nombre="buscar" />}
                  title={props.q ? "Sin coincidencias" : "Todavía no hay compras"}
                  description={
                    props.q
                      ? `No encontramos compras que coincidan con “${props.q}”.`
                      : "Cuando se registren compras online o presenciales aparecerán aquí."
                  }
                />
              </div>
            ) : (
              <div className="kumo-tabla-wrap mt-12">
                <Table>
                  <Table.Header>
                    <Table.Row>
                      <Table.Head>Fecha</Table.Head>
                      <Table.Head>Alumno</Table.Head>
                      <Table.Head>Comprador</Table.Head>
                      <Table.Head>Cant.</Table.Head>
                      <Table.Head>Monto</Table.Head>
                      <Table.Head>Medio / tipo</Table.Head>
                      <Table.Head>Cajero</Table.Head>
                      <Table.Head>Estado</Table.Head>
                      <Table.Head>Correo</Table.Head>
                    </Table.Row>
                  </Table.Header>
                  <Table.Body>
                    {props.compras.map((c) => (
                      <Table.Row key={c.id}>
                        <Table.Cell>
                          {new Date(c.created_at).toLocaleString("es-CL", { timeZone: "America/Santiago", dateStyle: "short", timeStyle: "short" })}
                        </Table.Cell>
                        <Table.Cell>
                          {c.alumnos ? (
                            <div className="pila">
                              <button
                                type="button"
                                className="boton-enlace"
                                onClick={() => abrirFicha(c.alumnos!.rut)}
                              >
                                {c.alumnos.nombre}
                              </button>
                              <span className="muted chico">
                                <InlineCopyText
                                  value={formatearRut(c.alumnos.rut)}
                                  className="kumo-copiar"
                                  labels={{ copyAction: "Copiar RUT", copied: "RUT copiado" }}
                                >
                                  {formatearRut(c.alumnos.rut)}
                                </InlineCopyText>
                                {" · "}
                                {c.alumnos.curso}
                              </span>
                            </div>
                          ) : (
                            <span className="muted">Sin alumno</span>
                          )}
                        </Table.Cell>
                        <Table.Cell>
                          {c.comprador_nombre}
                          {c.comprador_email && <><br /><span className="muted">{c.comprador_email}</span></>}
                        </Table.Cell>
                        <Table.Cell>{c.cantidad}</Table.Cell>
                        <Table.Cell>${c.monto.toLocaleString("es-CL")}</Table.Cell>
                        <Table.Cell>
                          <div className="pila">
                            <Badge variant={varianteMedioPago(c.medio_pago)}>{NOMBRE_MEDIO[c.medio_pago] ?? c.medio_pago}</Badge>
                            <span className="muted chico">{c.tipo_entrada === "ingreso" ? "solo ingreso" : "con cartón"}</span>
                          </div>
                        </Table.Cell>
                        <Table.Cell><Cajero registradoPor={c.registrado_por} /></Table.Cell>
                        <Table.Cell>
                          <div className="pila">
                            <Badge variant={varianteEstadoCompra(c.estado)}>{c.estado}</Badge>
                            {c.qr_retenido && c.estado === "pagado" && c.alumnos && (
                              <Button
                                variant="secondary"
                                size="xs"
                                icon={<Icono nombre="candado" />}
                                onClick={() => abrirFicha(c.alumnos!.rut)}
                              >
                                QR retenido
                              </Button>
                            )}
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
                        <Table.Cell>
                          {c.estado !== "pagado" || !c.comprador_email ? (
                            "—"
                          ) : c.email_enviado_at ? (
                            <Tooltip content="Correo enviado">
                              <span className="texto-ok"><Icono nombre="checkCirculo" etiqueta="Enviado" /></span>
                            </Tooltip>
                          ) : (
                            <Tooltip content={c.email_error || "Correo pendiente o fallido"}>
                              <button type="button" className="kumo-error-icono" aria-label={c.email_error || "Correo sin enviar"}>
                                <Icono nombre="xCirculo" />
                              </button>
                            </Tooltip>
                          )}
                        </Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                </Table>
              </div>
            )}
          </div>
        </div>
      )}

      {pestana === "alumnos" && (
        <div className="kumo-panel-tab">
          {props.retenidas.length > 0 && (
            <Banner
              variant="alert"
              icon={<Icono nombre="candado" />}
              title="QR retenidos por revisar"
              description={
                <div>
                  <p className="mt-0 mb-8">
                    Pagos con un correo que no está autorizado para ese RUT. Abre cada ficha para autorizarlo o reembolsarlo en Mercado Pago.
                  </p>
                  <ul className="lista">
                    {props.retenidas.map((c) => c.alumnos && (
                      <li key={c.id}>
                        <Link
                          href={`/admin?rut=${encodeURIComponent(c.alumnos.rut)}#alumno`}
                          className="enlace"
                          onClick={(e) => {
                            e.preventDefault();
                            abrirFicha(c.alumnos!.rut);
                          }}
                        >
                          {c.alumnos.nombre} ({formatearRut(c.alumnos.rut)})
                        </Link>{" "}
                        · pagó {c.comprador_nombre} &lt;{c.comprador_email}&gt; · {c.cantidad} entrada(s)
                      </li>
                    ))}
                  </ul>
                </div>
              }
            />
          )}

          <GestionAlumno key={rutActivo} rutInicial={rutActivo} />
        </div>
      )}

      {pestana === "config" && (
        <div className="kumo-panel-tab">
          <div className="staff-cols admin-cols">
            <div className="staff-col">
              <PrecioAdmin online={props.precio.online} presencial={props.precio.presencial} />
              <AccionesAdmin />
            </div>
            <div className="staff-col">
              <PeriodoVentaAdmin
                key={props.periodoClave}
                inicio={props.periodoInicioLocal}
                termino={props.periodoTerminoLocal}
                zona={props.zona}
                resumen={props.resumenVenta}
              />
            </div>
          </div>
        </div>
      )}

      {pestana === "alertas" && (
        <div className="kumo-panel-tab">
          <div className="card">
            <h2><Icono nombre="alerta" />Alertas de pagos</h2>
            {props.eventos.length === 0 ? (
              <Empty
                icon={<Icono nombre="checkCirculo" />}
                title="Sin alertas recientes"
                description="No se han registrado discrepancias ni rechazos en los últimos 3 días."
              />
            ) : (
              <div className="kumo-tabla-wrap">
                <Table>
                  <Table.Header>
                    <Table.Row>
                      <Table.Head>Fecha</Table.Head>
                      <Table.Head>Origen</Table.Head>
                      <Table.Head>Pago MP</Table.Head>
                      <Table.Head>Resultado</Table.Head>
                    </Table.Row>
                  </Table.Header>
                  <Table.Body>
                    {props.eventos.map((e) => (
                      <Table.Row key={e.id}>
                        <Table.Cell>{new Date(e.recibido_at).toLocaleString("es-CL", { timeZone: "America/Santiago" })}</Table.Cell>
                        <Table.Cell><Badge variant="secondary">{e.origen}</Badge></Table.Cell>
                        <Table.Cell>
                          {e.payment_id ? (
                            <InlineCopyText
                              value={e.payment_id}
                              className="kumo-copiar"
                              labels={{ copyAction: "Copiar ID de pago MP", copied: "ID MP copiado" }}
                            >
                              {e.payment_id}
                            </InlineCopyText>
                          ) : (
                            "—"
                          )}
                        </Table.Cell>
                        <Table.Cell>
                          {e.resultado}
                          {rutDeEvento(e) && <div className="muted chico">RUT {formatearRut(rutDeEvento(e)!)}</div>}
                        </Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                </Table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** registrado_por = "rol" o "rol:puesto" (el puesto/persona es opcional). Las compras online no lo tienen. */
function Cajero({ registradoPor }: { registradoPor: string | null }) {
  if (!registradoPor) return <span className="muted">—</span>;
  const [rol, ...resto] = registradoPor.split(":");
  const puesto = resto.join(":").trim();
  return puesto
    ? <div className="pila"><span>{puesto}</span><span className="muted chico">{rol}</span></div>
    : <span className="muted">{rol}</span>;
}
