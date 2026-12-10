import type { Metadata } from "next";
import Link from "next/link";
import { config } from "@/lib/config";
import { formatearFechaCorta, mensajeVenta, PERIODO_VACIO, estadoVenta } from "@/lib/periodo-venta";
import { precioActual } from "@/lib/precio";
import { siteKeyCaptcha } from "@/lib/proteccion";
import { ventaActual } from "@/lib/venta";
import Formulario from "./Formulario";
import Icono from "./Icono";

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
      <section className="hero" aria-labelledby="titulo-compra">
        <div className="bolas" aria-hidden="true">
          <span className="bola roja"><span>B7</span></span>
          <span className="bola amarilla"><span>I22</span></span>
          <span className="bola blanca"><span>N38</span></span>
        </div>
        <div className="hero-cabeza">
          <p className="eyebrow">{ev.nombre}</p>
          <h1 id="titulo-compra">Compra tu entrada</h1>
        </div>
        {(ev.fecha || ev.lugar || (!cerrada && venta.periodo.termino)) && (
          <div className="pastillas">
            {ev.fecha && <span className="pastilla"><Icono nombre="calendario" />{ev.fecha}</span>}
            {ev.lugar && <span className="pastilla"><Icono nombre="ubicacion" />{ev.lugar}</span>}
            {!cerrada && venta.periodo.termino && (
              <span className="pastilla destacada">
                <Icono nombre="reloj" />Venta online hasta el {formatearFechaCorta(venta.periodo.termino, config.zonaHoraria)}
              </span>
            )}
          </div>
        )}
        <div className="hero-precio">
          <div>
            <div className="detalle">Entrada con cartón</div>
            <div className="monto">${precio.toLocaleString("es-CL")}</div>
          </div>
          <div className="detalle con-icono"><Icono nombre="personas" /><span><strong>1 cartón</strong> para 2 personas</span></div>
        </div>
        <p className="hero-nota">
          Al pagar recibes un <strong>código QR por correo</strong>. Es el mismo QR para todas las entradas del alumno:
          muéstralo en la entrada para retirar tus cartones.
        </p>
      </section>

      {!cerrada ? (
        <Formulario
          precio={precio}
          maxPorCompra={config.maxPorCompra}
          reservaMin={config.reservaMin}
          captchaSiteKey={siteKeyCaptcha()}
        />
      ) : (
        <div className="card aviso"><Icono nombre="alerta" />{cerrada}</div>
      )}

      <footer>
        ¿Ya compraste y no te llegó el QR? <Link href="/reenviar">Reenviar mi QR</Link>
      </footer>
    </main>
  );
}
