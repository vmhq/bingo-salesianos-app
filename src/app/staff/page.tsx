import type { Metadata } from "next";
import { config } from "@/lib/config";
import { db, estadisticas, type CompraConAlumno } from "@/lib/db";
import { rangoDiaUtc } from "@/lib/periodo-venta";
import { contar } from "@/lib/plural";
import { precios } from "@/lib/precio";
import { rolActual } from "@/lib/sesion";
import { siteKeyCaptcha } from "@/lib/proteccion";
import Icono from "../Icono";
import Login from "../Login";
import BarraStaff from "./BarraStaff";
import Escaner from "./Escaner";
import TablaVentasHoy from "./TablaVentasHoy";
import VentaPresencial from "./VentaPresencial";

export const dynamic = "force-dynamic";

export async function generateMetadata({ searchParams }: { searchParams: Promise<{ tab?: string }> }): Promise<Metadata> {
  const { tab } = await searchParams;
  return { title: tab === "presencial" ? "Venta presencial" : "Escáner" };
}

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
      <div className="staff-titulo">
        <h1>Venta presencial</h1>
        <BarraStaff rol={rol} seccion="presencial" />
      </div>
      <div className="staff-cols">
        <VentaPresencial precio={precio.presencial} />
        <div className="staff-col ancha">
          <section className="card">
            <h2>Caja de hoy</h2>
            <div className="caja">
              <div className="caja-tarjeta efectivo">
                <div className="caja-titulo"><Icono nombre="billete" />Efectivo</div>
                <div className="caja-monto">${ef.monto.toLocaleString("es-CL")}</div>
                <div className="caja-detalle">{contar(ef.entradas, "persona", "personas")} · {contar(ef.ventas, "venta", "ventas")}</div>
              </div>
              <div className="caja-tarjeta pos">
                <div className="caja-titulo"><Icono nombre="tarjeta" />POS</div>
                <div className="caja-monto">${pos.monto.toLocaleString("es-CL")}</div>
                <div className="caja-detalle">{contar(pos.entradas, "persona", "personas")} · {contar(pos.ventas, "venta", "ventas")}</div>
              </div>
              <div className="caja-tarjeta online">
                <div className="caja-titulo"><Icono nombre="web" />Online hoy</div>
                <div className="caja-monto">${mp.monto.toLocaleString("es-CL")}</div>
                <div className="caja-detalle">{contar(mp.entradas, "entrada con cartón", "entradas con cartón")}</div>
              </div>
            </div>
            <p className="muted chico mt-12 mb-0">
              Entrada presencial: ${precio.presencial.toLocaleString("es-CL")} (1 persona, sin cartón). Usa el efectivo de esta tarjeta para cuadrar la caja al cierre.
            </p>
          </section>
          <section className="card">
            <h2>Ventas presenciales de hoy</h2>
            <TablaVentasHoy ventas={(ventasHoy || []) as CompraConAlumno[]} />
          </section>
        </div>
      </div>
    </main>
  );
}
