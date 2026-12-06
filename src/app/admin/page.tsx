import type { Metadata } from "next";
import Link from "next/link";
import { config } from "@/lib/config";
import { db, estadisticas, NOMBRE_MEDIO, type Compra } from "@/lib/db";
import { formatearRut } from "@/lib/rut";
import { rolActual } from "@/lib/sesion";
import { captchaActivo, siteKeyCaptcha } from "@/lib/proteccion";
import Login from "../Login";
import BotonSalir from "../staff/BotonSalir";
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
  const encabezado = (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <h1>Panel · {config.evento.nombre}</h1>
        <div className="acciones">
          <Link className="btn sec pequeno" href="/staff">Escáner / presencial</Link>
          <BotonSalir />
        </div>
      </div>
    </>
  );

  let consulta = db()
    .from("compras")
    .select("*, alumnos(rut, nombre, curso)")
    .order("created_at", { ascending: false })
    .limit(100);
  const busqueda = q.trim();
  if (busqueda) {
    const limpio = busqueda.replace(/[^0-9kK]/g, "").toUpperCase();
    if (/^\d{6,9}[0-9K]?$/.test(limpio)) {
      // Para filtrar por RUT se necesita unión interna con alumnos
      consulta = db().from("compras").select("*, alumnos!inner(rut, nombre, curso)")
        .order("created_at", { ascending: false }).limit(100)
        .ilike("alumnos.rut", `${limpio.slice(0, -1)}%`);
    }
    else consulta = consulta.ilike("comprador_email", `%${busqueda.replace(/[%_,()\\]/g, "")}%`);
  }
  const { data: compras } = await consulta;

  const { count: loginFallidos } = await db()
    .from("intentos_login").select("id", { count: "exact", head: true })
    .gte("created_at", new Date(Date.now() - 24 * 3600_000).toISOString());

  const { data: retenidas } = await db()
    .from("compras").select("*, alumnos(rut, nombre, curso)")
    .eq("estado", "pagado").eq("qr_retenido", true)
    .order("pagado_at", { ascending: false }).limit(50);

  const { data: eventos } = await db()
    .from("eventos_pago").select("*")
    .in("resultado", ["firma_invalida", "firma_vencida", "monto_invalido", "reembolso_parcial", "login_rafaga_global", "sin_compra", "error"])
    .gte("recibido_at", new Date(Date.now() - 3 * 24 * 3600_000).toISOString())
    .order("recibido_at", { ascending: false }).limit(10);


  return (
    <main className="ancho">
      {encabezado}

      {process.env.NODE_ENV === "production" && !captchaActivo() && (
        <div className="card aviso">
          ⚠️ <strong>Cloudflare Turnstile no está activado.</strong> Configura <code>TURNSTILE_SITE_KEY</code> y{" "}
          <code>TURNSTILE_SECRET_KEY</code> para proteger compras, reenvíos y el acceso del personal contra bots.
        </div>
      )}

      <div className="card">
        <div className="total" style={{ marginTop: 0 }}>
          <span>🌐 Entradas online (con cartón)</span>
          <strong>{s.vendidas.toLocaleString("es-CL")}</strong>
        </div>
        <div className="total" style={{ marginTop: 6 }}>
          <span>🏫 Entradas presenciales (solo ingreso)</span>
          <strong>{s.presenciales.toLocaleString("es-CL")}</strong>
        </div>
        <span className="muted">
          {personasPermitidas.toLocaleString("es-CL")} personas en total · {s.reservadas} online en proceso de pago · sin tope · venta online {venta.estado === "abierta" ? "abierta" : "cerrada"}
        </span>
      </div>

      <PrecioAdmin online={precio.online} presencial={precio.presencial} />

      <PeriodoVentaAdmin
        key={`${venta.periodo.inicio}|${venta.periodo.termino}`}
        inicio={venta.periodo.inicio ? utcALocal(venta.periodo.inicio, zona) : ""}
        termino={venta.periodo.termino ? utcALocal(venta.periodo.termino, zona) : ""}
        zona={zona}
        resumen={`Estado actual: ${textoVenta[venta.estado]}.`}
      />

      <div className="stats">
        <div className="stat"><div className="v">${s.recaudado.toLocaleString("es-CL")}</div><div className="l">Recaudado (bruto)</div></div>
        {(["mercadopago", "efectivo", "pos"] as const).map((m) => (
          <div className="stat" key={m}>
            <div className="v">${(s.por_medio[m]?.monto ?? 0).toLocaleString("es-CL")}</div>
            <div className="l">{NOMBRE_MEDIO[m]} · {s.por_medio[m]?.entradas ?? 0} {m === "mercadopago" ? "entradas con cartón" : "personas"}</div>
          </div>
        ))}
        <div className="stat"><div className="v">{s.alumnos}</div><div className="l">Alumnos con entradas</div></div>
        <div className="stat"><div className="v">{s.compras}</div><div className="l">Pagos aprobados</div></div>
        <div className="stat"><div className="v">{s.entregadas}</div><div className="l">Cartones entregados</div></div>
        <div className="stat"><div className="v">{s.ingresados} / {personasPermitidas}</div><div className="l">Personas ingresadas</div></div>
        <div className="stat"><div className="v">{s.pendientes}</div><div className="l">Compras pendientes</div></div>
        <div className="stat"><div className="v">{s.correos_fallidos}</div><div className="l">Correos sin enviar</div></div>
        <div className="stat"><div className="v">{s.retenidas ?? 0}</div><div className="l">🔒 QR retenidos</div></div>
        <div className="stat"><div className="v">{loginFallidos ?? 0}</div><div className="l">🔑 Logins fallidos (24 h)</div></div>
      </div>

      <AccionesAdmin />

      {retenidas && retenidas.length > 0 && (
        <div className="card">
          <h2>🔒 QR retenidos por revisar</h2>
          <p className="muted" style={{ marginTop: 0, fontSize: "0.85rem" }}>
            Pagos con un correo que no está autorizado para ese RUT. Abre cada uno para autorizarlo o reembolsarlo en Mercado Pago.
          </p>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {(retenidas as FilaCompra[]).map((c) => c.alumnos && (
              <li key={c.id} style={{ marginBottom: 4 }}>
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
          <h2>⚠️ Alertas de pagos</h2>
          <div className="tabla">
            <table>
              <thead><tr><th>Fecha</th><th>Origen</th><th>Pago MP</th><th>Resultado</th></tr></thead>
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
        <h2>Compras recientes</h2>
        <form style={{ display: "flex", gap: 8, marginBottom: 12 }}>
          <input name="q" defaultValue={q} placeholder="Buscar por RUT o correo" />
          <button className="btn pequeno">Buscar</button>
        </form>
        <div className="tabla">
          <table>
            <thead>
              <tr><th>Fecha</th><th>Alumno</th><th>Comprador</th><th>Cant.</th><th>Monto</th><th>Medio / tipo</th><th>Cajero</th><th>Estado</th><th>Correo</th></tr>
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
                  <td><div className="pila"><span className={`chip ${c.estado}`}>{c.estado}</span>{c.qr_retenido && c.estado === "pagado" && c.alumnos && <Link className="chip pendiente" href={`/admin?rut=${encodeURIComponent(c.alumnos.rut)}#alumno`}>🔒 QR retenido</Link>}{c.mp_payment_id && <span className="muted">MP {c.mp_payment_id}</span>}</div></td>
                  <td>{c.estado !== "pagado" || !c.comprador_email ? "—" : c.email_enviado_at ? "✅" : <span title={c.email_error || ""}>❌</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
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
