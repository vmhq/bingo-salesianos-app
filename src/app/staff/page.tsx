import type { Metadata } from "next";
import Link from "next/link";
import { config } from "@/lib/config";
import { db, estadisticas, NOMBRE_MEDIO, type Compra } from "@/lib/db";
import { precios } from "@/lib/precio";
import { formatearRut } from "@/lib/rut";
import { rolActual } from "@/lib/sesion";
import { siteKeyCaptcha } from "@/lib/proteccion";
import Login from "../Login";
import BotonSalir from "./BotonSalir";
import Escaner from "./Escaner";
import VentaPresencial from "./VentaPresencial";

export const dynamic = "force-dynamic";

export async function generateMetadata({ searchParams }: { searchParams: Promise<{ tab?: string }> }): Promise<Metadata> {
  const { tab } = await searchParams;
  return { title: tab === "presencial" ? "Venta presencial" : "Escáner" };
}

/** Medianoche de hoy en Chile (respeta horario de verano/invierno) */
function inicioDiaSantiago(): Date {
  const partes = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit", timeZoneName: "longOffset",
    }).formatToParts(new Date()).map((p) => [p.type, p.value]),
  );
  const offset = (partes.timeZoneName || "GMT-03:00").replace("GMT", "") || "+00:00";
  return new Date(`${partes.year}-${partes.month}-${partes.day}T00:00:00${offset}`);
}

type FilaCompra = Compra & { alumnos: { rut: string; nombre: string; curso: string } | null };

function Pestanas({ tab }: { tab?: string }) {
  return (
    <nav className="pestanas">
      <Link href="/staff" className={tab !== "presencial" ? "activa" : ""}>📷 Escáner</Link>
      <Link href="/staff?tab=presencial" className={tab === "presencial" ? "activa" : ""}>🧾 Venta presencial</Link>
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

  const inicioHoy = inicioDiaSantiago();
  const [s, precio, { data: ventasHoy }] = await Promise.all([
    estadisticas(config.reservaMin),
    precios(),
    db()
      .from("compras")
      .select("*, alumnos(rut, nombre, curso)")
      .eq("estado", "pagado")
      .in("medio_pago", ["efectivo", "pos"])
      .gte("pagado_at", inicioHoy.toISOString())
      .order("pagado_at", { ascending: false })
      .limit(200),
  ]);
  const hoy = s.hoy_por_medio;
  const ef = hoy.efectivo ?? { entradas: 0, monto: 0, ventas: 0 };
  const pos = hoy.pos ?? { entradas: 0, monto: 0, ventas: 0 };
  const mp = hoy.mercadopago ?? { entradas: 0, monto: 0, ventas: 0 };

  return (
    <main className="ancho">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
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
            <h2>💰 Caja de hoy</h2>
            <div className="stats">
              <div className="stat"><div className="v">${ef.monto.toLocaleString("es-CL")}</div><div className="l">💵 Efectivo · {ef.entradas} personas · {ef.ventas} ventas</div></div>
              <div className="stat"><div className="v">${pos.monto.toLocaleString("es-CL")}</div><div className="l">💳 POS · {pos.entradas} personas · {pos.ventas} ventas</div></div>
              <div className="stat"><div className="v">${mp.monto.toLocaleString("es-CL")}</div><div className="l">🌐 Online hoy · {mp.entradas} entradas con cartón</div></div>
            </div>
            <p className="muted" style={{ marginTop: 12, marginBottom: 0, fontSize: "0.85rem" }}>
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
                      <td><span className={`chip medio-${c.medio_pago}`}>{NOMBRE_MEDIO[c.medio_pago]}</span>{c.referencia && <><br /><span className="muted">#{c.referencia.split("__").pop()}</span></>}{c.mp_order_id && <><br /><span className="muted">auto ✅</span></>}</td>
                      <td className="muted">{c.registrado_por?.replace(/^(admin|staff):?/, "") || "—"}{c.comprador_email && <><br />📩 {c.email_enviado_at ? "✅" : "❌"}</>}</td>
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
