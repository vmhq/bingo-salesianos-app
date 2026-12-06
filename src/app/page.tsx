import type { Metadata } from "next";
import Link from "next/link";
import { config } from "@/lib/config";
import { formatearFechaCorta, mensajeVenta, PERIODO_VACIO, estadoVenta } from "@/lib/periodo-venta";
import { precioActual } from "@/lib/precio";
import { siteKeyCaptcha } from "@/lib/proteccion";
import { ventaActual } from "@/lib/venta";
import Formulario from "./Formulario";

export const dynamic = "force-dynamic";
// En la página raíz la plantilla del layout no se aplica, por eso el título va completo
export function generateMetadata(): Metadata {
  return { title: { absolute: `Compra - ${config.evento.nombre}` } };
}

export default async function Inicio() {
  let precio = config.precio;
  try {
    precio = await precioActual();
  } catch (e) {
    console.error("precio", e);
  }
  const ev = config.evento;
  // Si no se pueden leer las fechas se muestra el formulario: /api/checkout igual las vuelve a revisar
  const venta = await ventaActual().catch((e) => {
    console.error("ventaActual", e);
    return { estado: estadoVenta(config.ventasAbiertas, PERIODO_VACIO), periodo: PERIODO_VACIO };
  });
  const cerrada = mensajeVenta(venta.estado, venta.periodo, config.zonaHoraria);

  return (
    <main>
      <h1>Compra tu entrada</h1>
      {(ev.fecha || ev.lugar) && (
        <p className="muted">
          {ev.fecha && <>📅 {ev.fecha}</>}
          {ev.fecha && ev.lugar && " · "}
          {ev.lugar && <>📍 {ev.lugar}</>}
        </p>
      )}

      <div className="card">
        <div className="total" style={{ marginTop: 0 }}>
          <span>Entrada con cartón</span>
          <strong>${precio.toLocaleString("es-CL")}</strong>
        </div>
        <p className="muted" style={{ margin: "4px 0 0" }}>
          Cada entrada incluye <strong>1 cartón para 2 personas</strong>. Al pagar recibirás un <strong>código QR por correo</strong>:
          es el mismo QR para todas las entradas del alumno y lo muestras en la entrada para retirar tus cartones.
        </p>
        {!cerrada && venta.periodo.termino && (
          <p style={{ margin: "12px 0 0", whiteSpace: "nowrap", fontSize: "clamp(0.72rem, 3.6vw, 1rem)" }}>
            <strong>Venta online hasta el {formatearFechaCorta(venta.periodo.termino, config.zonaHoraria)}</strong>
          </p>
        )}
      </div>

      {!cerrada ? (
        <Formulario
          precio={precio}
          maxPorCompra={config.maxPorCompra}
          reservaMin={config.reservaMin}
          captchaSiteKey={siteKeyCaptcha()}
        />
      ) : (
        <div className="card aviso">{cerrada}</div>
      )}

      <footer>
        ¿Ya compraste y no te llegó el QR? <Link href="/reenviar">Reenviar mi QR</Link>
      </footer>
    </main>
  );
}
