import type { Metadata } from "next";
import Link from "next/link";
import { config } from "@/lib/config";
import { db, estadisticas, NOMBRE_MEDIO, type CompraConAlumno } from "@/lib/db";
import { rangoDiaUtc } from "@/lib/periodo-venta";
import { precios } from "@/lib/precio";
import { formatearRut } from "@/lib/rut";
import { rolActual } from "@/lib/sesion";
import { siteKeyCaptcha } from "@/lib/proteccion";
import Icono from "../Icono";
import Login from "../Login";
import BotonSalir from "./BotonSalir";
import Escaner from "./Escaner";
import VentaPresencial from "./VentaPresencial";

export const dynamic = "force-dynamic";

export async function generateMetadata({ searchParams }: { searchParams: Promise<{ tab?: string }> }): Promise<Metadata> {
  const { tab } = await searchParams;
  return { title: tab === "presencial" ? "Venta presencial" : "Escáner" };
}

type FilaCompra = CompraConAlumno;

function Pestanas({ tab }: { tab?: string }) {
  return (
    <nav className="pestanas">
      <Link href="/staff" className={tab !== "presencial" ? "activa" : ""}><Icono nombre="escanear" />Escáner</Link>
      <Link href="/staff?tab=presencial" className={tab === "presencial" ? "activa" : ""}><Icono nombre="recibo" />Venta presencial</Link>
    </nav>
  );
}

export default async function StaffPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const rol = await rolActual();
  if (!rol) return <Login titulo="Acceso staff" captchaSiteKey={siteKeyCaptcha()} />;

  const { tab } = await searchParams;
  if (tab !== "presencial") {
    return <Escaner><Pestanas tab={tab} /></Escaner>;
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
    <main className="ancho">
      <div className="cabecera">
        <h1>Venta presencial · {config.evento.nombre}</h1>
        <div className="acciones">
          {rol === "admin" && <Link className="btn sec pequeno" href="/admin">Panel</Link>}
          <BotonSalir />
        </div>
      </div>
      <Pestanas tab={tab} />
      <div className="dos-columnas">
        <VentaPresencial precio={precio.presencial} />
        <div>
          <div className="card">
            <h2><Icono nombre="dinero" />Caja de hoy</h2>
            <div className="stats">
              <div className="stat"><div className="v">${ef.monto.toLocaleString("es-CL")}</div><div className="l"><Icono nombre="billete" />Efectivo · {ef.entradas} personas · {ef.ventas} ventas</div></div>
              <div className="stat"><div className="v">${pos.monto.toLocaleString("es-CL")}</div><div className="l"><Icono nombre="tarjeta" />POS · {pos.entradas} personas · {pos.ventas} ventas</div></div>
              <div className="stat"><div className="v">${mp.monto.toLocaleString("es-CL")}</div><div className="l"><Icono nombre="web" />Online hoy · {mp.entradas} entradas con cartón</div></div>
            </div>
            <p className="muted chico mt-12 mb-0">
              Entrada presencial: ${precio.presencial.toLocaleString("es-CL")} (1 persona, sin cartón). Usa el efectivo de esta tarjeta para cuadrar la caja al cierre.
            </p>
          </div>
          <div className="card">
            <h2>Ventas presenciales de hoy</h2>
            <div className="tabla">
              <table>
                <thead><tr><th>Hora</th><th>Alumno</th><th>Personas</th><th>Monto</th><th>Medio</th><th>Registró</th></tr></thead>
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
          </div>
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
