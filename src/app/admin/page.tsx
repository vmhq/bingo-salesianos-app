import type { Metadata } from "next";
import Link from "next/link";
import { config } from "@/lib/config";
import { db, estadisticas, NOMBRE_MEDIO, type Compra } from "@/lib/db";
import { formatearRut } from "@/lib/rut";
import { rolActual } from "@/lib/sesion";
import { captchaActivo, siteKeyCaptcha } from "@/lib/proteccion";
import Icono, { type NombreIcono } from "../Icono";
import Login from "../Login";
import Notificaciones from "../Notificaciones";
import BarraStaff from "../staff/BarraStaff";
import AccionesAdmin from "./AccionesAdmin";
import GestionAlumno from "./GestionAlumno";
import PeriodoVentaAdmin from "./PeriodoVentaAdmin";
import PrecioAdmin from "./PrecioAdmin";
import { formatearFecha, utcALocal, type EstadoVenta } from "@/lib/periodo-venta";
import { ventaActual } from "@/lib/venta";
import { precios } from "@/lib/precio";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Panel" };

type FilaCompra = Compra & { alumnos: { rut: string; nombre: string; curso: string } | null };

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ q?: string; rut?: string }> }) {
  const rol = await rolActual();
  if (rol !== "admin") return <Login titulo="Panel de administración" captchaSiteKey={siteKeyCaptcha()} />;

  const { q = "", rut: rutFicha = "" } = await searchParams;
  const [s, precio, venta] = await Promise.all([estadisticas(config.reservaMin), precios(), ventaActual()]);
  const zona = config.zonaHoraria;
  const textoVenta: Record<EstadoVenta, string> = {
    abierta: venta.periodo.inicio || venta.periodo.termino ? "abierta" : "abierta, sin periodo definido",
    cerrada: "cerrada con VENTAS_ABIERTAS=false, sin importar las fechas",
    antes: `todavía no abre (inicio: ${venta.periodo.inicio ? formatearFecha(venta.periodo.inicio, zona) : ""})`,
    despues: `terminada (término: ${venta.periodo.termino ? formatearFecha(venta.periodo.termino, zona) : ""})`,
  };
  const personasPermitidas = s.vendidas * 2 + s.presenciales;
  const { compras, loginFallidos, retenidas, eventos } = await db().datosPanelAdmin(
    q,
    new Date(Date.now() - 24 * 3600_000).toISOString(),
    new Date(Date.now() - 3 * 24 * 3600_000).toISOString(),
  );


  const indicadores: { v: string; l: string; icono: NombreIcono; tono?: "warn" | "bad" }[] = [
    { v: String(s.alumnos), l: "Alumnos con entradas", icono: "persona" },
    { v: String(s.compras), l: "Pagos aprobados", icono: "checkCirculo" },
    { v: String(s.entregadas), l: "Cartones entregados", icono: "ticket" },
    { v: `${s.ingresados} / ${personasPermitidas}`, l: "Personas ingresadas", icono: "personas" },
    { v: String(s.pendientes), l: "Compras pendientes", icono: "reloj", tono: s.pendientes > 0 ? "warn" : undefined },
    { v: String(s.correos_fallidos), l: "Correos sin enviar", icono: "correo", tono: s.correos_fallidos > 0 ? "bad" : undefined },
    { v: String(s.retenidas ?? 0), l: "QR retenidos", icono: "candado", tono: (s.retenidas ?? 0) > 0 ? "warn" : undefined },
    { v: String(loginFallidos ?? 0), l: "Logins fallidos (24 h)", icono: "llave", tono: (loginFallidos ?? 0) > 0 ? "bad" : undefined },
  ];

  return (
    <main className="ancho staff admin">
      <Notificaciones />
      <BarraStaff rol={rol} seccion="panel" />
      <div className="admin-titulo">
        <h1>Panel</h1>
        <span className={`estado-venta ${venta.estado === "abierta" ? "abierta" : "cerrada"}`}>
          Venta online {venta.estado === "abierta" ? "abierta" : "cerrada"}
        </span>
      </div>
      <p className="muted mt-0">{config.evento.nombre}</p>

      {process.env.NODE_ENV === "production" && !captchaActivo() && (
        <div className="aviso aviso-fila" role="alert">
          <Icono nombre="alerta" />
          <span><strong>Cloudflare Turnstile no está activado.</strong> Configura <code>TURNSTILE_SITE_KEY</code> y{" "}
          <code>TURNSTILE_SECRET_KEY</code> para proteger compras, reenvíos y el acceso del personal contra bots.</span>
        </div>
      )}

      <section className="resumen-admin" aria-label="Recaudación">
        <div className="resumen-total">
          <div className="resumen-eyebrow">Recaudado (bruto)</div>
          <div className="resumen-monto">${s.recaudado.toLocaleString("es-CL")}</div>
          <div className="resumen-detalle">
            <span><strong>{s.vendidas.toLocaleString("es-CL")}</strong> online con cartón</span>
            <span><strong>{s.presenciales.toLocaleString("es-CL")}</strong> presenciales</span>
            <span><strong>{personasPermitidas.toLocaleString("es-CL")}</strong> personas en total</span>
            <span><strong>{s.reservadas}</strong> online en proceso de pago · sin tope</span>
          </div>
        </div>
        {(["mercadopago", "efectivo", "pos"] as const).map((m) => (
          <div className={`resumen-medio ${m}`} key={m}>
            <div className="resumen-medio-titulo"><span className="muestra" aria-hidden="true" />{NOMBRE_MEDIO[m]}</div>
            <div className="resumen-medio-monto">${(s.por_medio[m]?.monto ?? 0).toLocaleString("es-CL")}</div>
            <div className="muted chico">{s.por_medio[m]?.entradas ?? 0} {m === "mercadopago" ? "entradas con cartón" : "personas"}</div>
          </div>
        ))}
      </section>

      <section className="stats" aria-label="Indicadores">
        {indicadores.map((d) => (
          <div className={d.tono ? `stat ${d.tono}` : "stat"} key={d.l}>
            <div className="v">{d.v}</div>
            <div className="l"><Icono nombre={d.icono} />{d.l}</div>
          </div>
        ))}
      </section>

      <div className="staff-cols admin-cols">
        <div className="staff-col">
          <PrecioAdmin online={precio.online} presencial={precio.presencial} />

          <PeriodoVentaAdmin
            key={`${venta.periodo.inicio}|${venta.periodo.termino}`}
            inicio={venta.periodo.inicio ? utcALocal(venta.periodo.inicio, zona) : ""}
            termino={venta.periodo.termino ? utcALocal(venta.periodo.termino, zona) : ""}
            zona={zona}
            resumen={`Estado actual: ${textoVenta[venta.estado]}.`}
          />

          <AccionesAdmin />
        </div>

        <div className="staff-col ancha">
          {retenidas && retenidas.length > 0 && (
            <div className="card">
              <h2><Icono nombre="candado" />QR retenidos por revisar</h2>
              <p className="muted chico">
                Pagos con un correo que no está autorizado para ese RUT. Abre cada uno para autorizarlo o reembolsarlo en Mercado Pago.
              </p>
              <ul className="lista">
                {(retenidas as FilaCompra[]).map((c) => c.alumnos && (
                  <li key={c.id}>
                    <Link href={`/admin?rut=${encodeURIComponent(c.alumnos.rut)}#alumno`}>
                      {c.alumnos.nombre} ({formatearRut(c.alumnos.rut)})
                    </Link>{" "}
                    · pagó {c.comprador_nombre} &lt;{c.comprador_email}&gt; · {c.cantidad} entrada(s)
                  </li>
                ))}
              </ul>
            </div>
          )}

          <GestionAlumno key={rutFicha} rutInicial={rutFicha} />

          {eventos && eventos.length > 0 && (
            <div className="card">
              <h2><Icono nombre="alerta" />Alertas de pagos</h2>
              <div className="tabla">
                <table>
                  <thead><tr><th scope="col">Fecha</th><th scope="col">Origen</th><th scope="col">Pago MP</th><th scope="col">Resultado</th></tr></thead>
                  <tbody>
                    {eventos.map((e) => (
                      <tr key={e.id}>
                        <td>{new Date(e.recibido_at).toLocaleString("es-CL", { timeZone: "America/Santiago" })}</td>
                        <td>{e.origen}</td><td>{e.payment_id}</td><td>{e.resultado}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="card">
            <h2><Icono nombre="recibo" />Compras recientes</h2>
            <form className="en-linea buscador" role="search">
              <input name="q" defaultValue={q} placeholder="Buscar por RUT o correo" aria-label="Buscar por RUT o correo" />
              <button className="btn pequeno ajustado mt-0"><Icono nombre="buscar" />Buscar</button>
            </form>
            <div className="tabla mt-12">
              <table>
                <thead>
                  <tr><th scope="col">Fecha</th><th scope="col">Alumno</th><th scope="col">Comprador</th><th scope="col">Cant.</th><th scope="col">Monto</th><th scope="col">Medio / tipo</th><th scope="col">Cajero</th><th scope="col">Estado</th><th scope="col">Correo</th></tr>
                </thead>
                <tbody>
                  {((compras || []) as FilaCompra[]).map((c) => (
                    <tr key={c.id}>
                      <td>{new Date(c.created_at).toLocaleString("es-CL", { timeZone: "America/Santiago", dateStyle: "short", timeStyle: "short" })}</td>
                      <td>{c.alumnos ? <>{c.alumnos.nombre}<br /><span className="muted">{formatearRut(c.alumnos.rut)} · {c.alumnos.curso}</span></> : <span className="muted">Sin alumno</span>}</td>
                      <td>{c.comprador_nombre}<br /><span className="muted">{c.comprador_email}</span></td>
                      <td>{c.cantidad}</td>
                      <td>${c.monto.toLocaleString("es-CL")}</td>
                      <td><div className="pila"><span className={`chip medio-${c.medio_pago}`}>{NOMBRE_MEDIO[c.medio_pago]}</span><span className="muted">{c.tipo_entrada === "ingreso" ? "solo ingreso" : "con cartón"}</span></div></td>
                      <td><Cajero registradoPor={c.registrado_por} /></td>
                      <td><div className="pila"><span className={`chip ${c.estado}`}>{c.estado}</span>{c.qr_retenido && c.estado === "pagado" && c.alumnos && <Link className="chip pendiente" href={`/admin?rut=${encodeURIComponent(c.alumnos.rut)}#alumno`}><Icono nombre="candado" />QR retenido</Link>}{c.mp_payment_id && <span className="muted">MP {c.mp_payment_id}</span>}</div></td>
                      <td>{c.estado !== "pagado" || !c.comprador_email ? "—" : c.email_enviado_at
                        ? <span className="texto-ok"><Icono nombre="checkCirculo" etiqueta="Enviado" /></span>
                        : <span className="texto-bad" title={c.email_error || ""}><Icono nombre="xCirculo" etiqueta="Sin enviar" /></span>}</td>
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

/** registrado_por = "rol" o "rol:puesto" (el puesto/persona es opcional). Las compras online no lo tienen. */
function Cajero({ registradoPor }: { registradoPor: string | null }) {
  if (!registradoPor) return <span className="muted">—</span>;
  const [rol, ...resto] = registradoPor.split(":");
  const puesto = resto.join(":").trim();
  return puesto
    ? <div className="pila"><span>{puesto}</span><span className="muted">{rol}</span></div>
    : <span className="muted">{rol}</span>;
}
