"use client";

import { Badge } from "@cloudflare/kumo/components/badge";
import { Empty } from "@cloudflare/kumo/components/empty";
import { InlineCopyText } from "@cloudflare/kumo/components/inline-copy-text";
import { Table } from "@cloudflare/kumo/components/table";
import { Tooltip } from "@cloudflare/kumo/components/tooltip";
import type { CompraConAlumno } from "@/bd/tipos";
import { formatearRut } from "@/lib/rut";
import Icono from "../Icono";
import { varianteMedioPago } from "../kumo/variantes";

const NOMBRE_MEDIO: Record<string, string> = {
  mercadopago: "Mercado Pago",
  efectivo: "Efectivo",
  pos: "POS",
};

export default function TablaVentasHoy({ ventas }: { ventas: CompraConAlumno[] }) {
  if (ventas.length === 0) {
    return (
      <Empty
        icon={<Icono nombre="recibo" />}
        title="Sin ventas presenciales hoy"
        description="Los cobros en efectivo y POS que registres hoy aparecerán aquí."
      />
    );
  }

  return (
    <div className="kumo-tabla-wrap">
      <Table>
        <Table.Header>
          <Table.Row>
            <Table.Head>Hora</Table.Head>
            <Table.Head>Alumno</Table.Head>
            <Table.Head>Personas</Table.Head>
            <Table.Head>Monto</Table.Head>
            <Table.Head>Medio</Table.Head>
            <Table.Head>Registró</Table.Head>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {ventas.map((c) => (
            <Table.Row key={c.id}>
              <Table.Cell data-etiqueta="Hora">
                {new Date(c.pagado_at!).toLocaleTimeString("es-CL", { timeZone: "America/Santiago", hour: "2-digit", minute: "2-digit" })}
              </Table.Cell>
              <Table.Cell data-etiqueta="Alumno">
                {c.alumnos ? (
                  <div className="pila sin-sangria">
                    <span>{c.alumnos.nombre}</span>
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
              <Table.Cell data-etiqueta="Personas">{c.cantidad}</Table.Cell>
              <Table.Cell data-etiqueta="Monto">${c.monto.toLocaleString("es-CL")}</Table.Cell>
              <Table.Cell data-etiqueta="Medio">
                <div className="pila">
                  <Badge variant={varianteMedioPago(c.medio_pago)}>{NOMBRE_MEDIO[c.medio_pago] ?? c.medio_pago}</Badge>
                  {c.referencia && (
                    <span className="muted chico">#{c.referencia.split("__").pop()}</span>
                  )}
                  {c.mp_order_id && (
                    <Badge variant="secondary">auto ✓</Badge>
                  )}
                </div>
              </Table.Cell>
              <Table.Cell data-etiqueta="Registró">
                <div className="pila sin-sangria">
                  <span className="muted">{c.registrado_por?.replace(/^(admin|staff):?/, "") || "—"}</span>
                  {c.comprador_email && (
                    <Tooltip content={c.email_enviado_at ? "Correo enviado" : "Correo sin enviar"}>
                      <span className={c.email_enviado_at ? "con-icono texto-ok" : "con-icono texto-bad"}>
                        <Icono nombre="correo" etiqueta={c.email_enviado_at ? "Correo enviado" : "Correo sin enviar"} />
                        <Icono nombre={c.email_enviado_at ? "check" : "xCirculo"} />
                      </span>
                    </Tooltip>
                  )}
                </div>
              </Table.Cell>
            </Table.Row>
          ))}
        </Table.Body>
      </Table>
    </div>
  );
}
