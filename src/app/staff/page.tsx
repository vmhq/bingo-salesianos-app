import type { Metadata } from "next";
import { config } from "@/lib/config";
import { db, estadisticas, NOMBRE_MEDIO, type CompraConAlumno } from "@/lib/db";
import { rangoDiaUtc } from "@/lib/periodo-venta";
import { precios } from "@/lib/precio";
import { formatearRut } from "@/lib/rut";
import { rolActual } from "@/lib/sesion";
import { siteKeyCaptcha } from "@/lib/proteccion";
import Icono from "../Icono";
import Login from "../Login";
import BarraStaff from "./BarraStaff";
import Escaner from "./Escaner";
import VentaPresencial from "./VentaPresencial";

export const dynamic = "force-dynamic";

export async function generateMetadata({ searchParams }: { searchParams: Promise<{ tab?: string }> }): Promise<Metadata> {
  const { tab } = await searchParams;
  return { title: tab === "presencial" ? "Venta presencial" : "Escáner" };
}

type FilaCompra = CompraConAlumno;

export default async function StaffPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const rol = await rolActual();
  if (!rol) return <Login titulo="Acceso staff" captchaSiteKey={siteKeyCaptcha()} />;

  const { tab } = await searchParams;
  if (tab !== "presencial") {
    return <Escaner><BarraStaff rol={rol} seccion="escaner" /></Escaner>;
  }

  const { inicio: inicioHoy } = rangoDiaUtc(config.zonaHoraria);
  const [s, precio, ventasHoy] = await Promise.all([
    estadisticas(config.reservaMin),
    precios(),
    db().ventasPresencialesDesde(inicioHoy, 200),
  ]);
  const hoy = s.hoy_por_medio;
  const ef = hoy.efectivo ?? { entradas: 0, monto: 0, ventas: 0 };
  const pos = hoy.pos ?? { entradas: 0, monto: 0, ventas: 0 };
  const mp = hoy.mercadopago ?? { entradas: 0, monto: 0, ventas: 0 };

  return (
    <main className="ancho staff">
      <BarraStaff rol={rol} seccion="presencial" />
      <h1>Venta presencial</h1>
      <div className="staff-cols">
        <VentaPresencial precio={precio.presencial} />
        <div className="staff-col ancha">
          <section className="card">
            <h2>Caja de hoy</h2>
            <div className="caja">
              <div className="caja-tarjeta efectivo">
                <div className="caja-titulo"><Icono nombre="billete" />Efectivo</div>
                <div className="caja-monto">${ef.monto.toLocaleString("es-CL")}</div>
                <div className="caja-detalle">{ef.entradas} personas · {ef.ventas} ventas</div>
              </div>
              <div className="caja-tarjeta pos">
                <div className="caja-titulo"><Icono nombre="tarjeta" />POS</div>
                <div className="caja-monto">${pos.monto.toLocaleString("es-CL")}</div>
                <div className="caja-detalle">{pos.entradas} personas · {pos.ventas} ventas</div>
              </div>
              <div className="caja-tarjeta online">
                <div className="caja-titulo"><Icono nombre="web" />Online hoy</div>
                <div className="caja-monto">${mp.monto.toLocaleString("es-CL")}</div>
                <div className="caja-detalle">{mp.entradas} entradas con cartón</div>
              </div>
            </div>
            <p className="muted chico mt-12 mb-0">
              Entrada presencial: ${precio.presencial.toLocaleString("es-CL")} (1 persona, sin cartón). Usa el efectivo de esta tarjeta para cuadrar la caja al cierre.
            </p>
          </section>
          <section className="card">
            <h2>Ventas presenciales de hoy</h2>
            <div className="tabla">
              <table>
                <thead><tr><th scope="col">Hora</th><th scope="col">Alumno</th><th scope="col">Personas</th><th scope="col">Monto</th><th scope="col">Medio</th><th scope="col">Registró</th></tr></thead>
                <tbody>
                  {((ventasHoy || []) as FilaCompra[]).map((c) => (
                    <tr key={c.id}>
                      <td>{new Date(c.pagado_at!).toLocaleTimeString("es-CL", { timeZone: "America/Santiago", hour: "2-digit", minute: "2-digit" })}</td>
                      <td>{c.alumnos ? <>{c.alumnos.nombre}<br /><span className="muted">{formatearRut(c.alumnos.rut)} · {c.alumnos.curso}</span></> : <span className="muted">Sin alumno</span>}</td>
                      <td>{c.cantidad}</td>
                      <td>${c.monto.toLocaleString("es-CL")}</td>
                      <td><span className={`chip medio-${c.medio_pago}`}>{NOMBRE_MEDIO[c.medio_pago]}</span>{c.referencia && <><br /><span className="muted">#{c.referencia.split("__").pop()}</span></>}{c.mp_order_id && <><br /><span className="muted con-icono">auto<Icono nombre="check" /></span></>}</td>
                      <td className="muted">{c.registrado_por?.replace(/^(admin|staff):?/, "") || "—"}{c.comprador_email && <><br /><EstadoCorreo enviado={!!c.email_enviado_at} /></>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}

function EstadoCorreo({ enviado }: { enviado: boolean }) {
  return enviado
    ? <span className="con-icono texto-ok"><Icono nombre="correo" etiqueta="Correo enviado" /><Icono nombre="check" /></span>
    : <span className="con-icono texto-bad"><Icono nombre="correo" etiqueta="Correo sin enviar" /><Icono nombre="xCirculo" /></span>;
}
