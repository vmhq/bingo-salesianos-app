import type { Metadata } from "next";
import { Badge } from "@cloudflare/kumo/components/badge";
import { Banner } from "@cloudflare/kumo/components/banner";
import { config } from "@/lib/config";
import { db, estadisticas, NOMBRE_MEDIO } from "@/lib/db";
import { rolActual } from "@/lib/sesion";
import { captchaActivo, siteKeyCaptcha } from "@/lib/proteccion";
import Icono, { type NombreIcono } from "../Icono";
import Login from "../Login";
import BarraStaff from "../staff/BarraStaff";
import SeccionesAdmin, { type FilaCompraAdmin, type IndicadorRevision } from "./SeccionesAdmin";
import { formatearFecha, utcALocal, type EstadoVenta } from "@/lib/periodo-venta";
import { ventaActual } from "@/lib/venta";
import { precios } from "@/lib/precio";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Panel" };

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ q?: string; rut?: string; filtro?: string; seccion?: string }> }) {
  const rol = await rolActual();
  if (rol !== "admin") return <Login titulo="Panel de administración" captchaSiteKey={siteKeyCaptcha()} />;

  const { q = "", rut: rutFicha = "", filtro: filtroUrl, seccion = "" } = await searchParams;
  const filtro = filtroUrl === "pendientes" || filtroUrl === "sin_correo" ? filtroUrl : undefined;
  const [s, precio, venta] = await Promise.all([estadisticas(config.reservaMin), precios(), ventaActual()]);
  const zona = config.zonaHoraria;
  const textoVenta: Record<EstadoVenta, string> = {
    abierta: venta.periodo.inicio || venta.periodo.termino ? "abierta" : "abierta, sin periodo definido",
    cerrada: "cerrada con VENTAS_ABIERTAS=false, sin importar las fechas",
    antes: `todavía no abre (inicio: ${venta.periodo.inicio ? formatearFecha(venta.periodo.inicio, zona) : ""})`,
    despues: `terminada (término: ${venta.periodo.termino ? formatearFecha(venta.periodo.termino, zona) : ""})`,
  };
  const personasPermitidas = s.vendidas * 2 + s.presenciales;
  const { compras, totalCompras, loginFallidos, retenidas, eventos } = await db().datosPanelAdmin(
    q,
    new Date(Date.now() - 24 * 3600_000).toISOString(),
    new Date(Date.now() - 3 * 24 * 3600_000).toISOString(),
    filtro,
  );

  const indicadores: { v: string; l: string; icono: NombreIcono }[] = [
    { v: String(s.alumnos), l: "Alumnos con entradas", icono: "persona" },
    { v: String(s.compras), l: "Pagos aprobados", icono: "checkCirculo" },
    { v: String(s.entregadas), l: "Cartones entregados", icono: "ticket" },
    { v: `${s.ingresados} / ${personasPermitidas}`, l: "Personas ingresadas", icono: "personas" },
  ];
  // Lo que puede requerir una acción: va primero en el resumen y lleva a la lista correspondiente
  const pendientesRevision: IndicadorRevision[] = [
    { v: s.retenidas ?? 0, l: "QR retenidos", icono: "candado", tono: "warn", destino: "alumnos" },
    { v: s.correos_fallidos, l: "Correos sin enviar", icono: "correo", tono: "bad", destino: "sin_correo" },
    { v: s.pendientes, l: "Compras pendientes", icono: "reloj", tono: "warn", destino: "pendientes" },
    { v: loginFallidos ?? 0, l: "Logins fallidos (24 h)", icono: "llave", tono: "bad" },
  ];

  return (
    <main className="ancho staff admin">
      <div className="staff-encabezado">
        <div className="staff-titulo">
          <div className="admin-titulo">
            <h1>Panel</h1>
            <Badge variant={venta.estado === "abierta" ? "success" : "warning"}>
              Venta online {venta.estado === "abierta" ? "abierta" : "cerrada"}
            </Badge>
          </div>
          <BarraStaff rol={rol} seccion="panel" />
        </div>
        <p className="muted mt-0">{config.evento.nombre}</p>
      </div>

      {process.env.NODE_ENV === "production" && !captchaActivo() && (
        <div className="mt-12">
          <Banner
            variant="alert"
            icon={<Icono nombre="alerta" />}
            title="Cloudflare Turnstile no está activado"
            description={
              <span>
                Configura <code>TURNSTILE_SITE_KEY</code> y <code>TURNSTILE_SECRET_KEY</code> para proteger compras, reenvíos y el acceso del personal contra bots.
              </span>
            }
          />
        </div>
      )}

      <SeccionesAdmin
        key={`${q}|${filtro ?? ""}|${seccion}|${rutFicha}`}
        q={q}
        filtro={filtro}
        seccion={seccion}
        totalCompras={totalCompras}
        pendientesRevision={pendientesRevision}
        rutFicha={rutFicha}
        compras={(compras || []) as FilaCompraAdmin[]}
        retenidas={(retenidas || []) as FilaCompraAdmin[]}
        eventos={eventos || []}
        precio={precio}
        periodoInicioLocal={venta.periodo.inicio ? utcALocal(venta.periodo.inicio, zona) : ""}
        periodoTerminoLocal={venta.periodo.termino ? utcALocal(venta.periodo.termino, zona) : ""}
        periodoClave={`${venta.periodo.inicio}|${venta.periodo.termino}`}
        zona={zona}
        resumenVenta={`Estado actual: ${textoVenta[venta.estado]}.`}
      >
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
            <div className="stat" key={d.l}>
              <div className="v">{d.v}</div>
              <div className="l"><Icono nombre={d.icono} />{d.l}</div>
            </div>
          ))}
        </section>
      </SeccionesAdmin>
    </main>
  );
}
