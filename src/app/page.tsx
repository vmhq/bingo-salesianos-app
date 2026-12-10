import type { Metadata } from "next";
import Link from "next/link";
import { config } from "@/lib/config";
import { formatearFechaCorta, mensajeVenta, PERIODO_VACIO, estadoVenta } from "@/lib/periodo-venta";
import { precioActual } from "@/lib/precio";
import { siteKeyCaptcha } from "@/lib/proteccion";
import { ventaActual } from "@/lib/venta";
import CuentaRegresiva from "./CuentaRegresiva";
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

  const pasos = [
    { titulo: "Compra en línea", texto: "Completa los datos y paga con Mercado Pago." },
    { titulo: "Recibe tu QR", texto: "Llega por correo. Es el mismo QR para todas las entradas del alumno." },
    { titulo: "Muéstralo al llegar", texto: "En la entrada retiras tus cartones y entran 2 personas por cartón." },
  ];

  return (
    <main className="ancho portada">
      <div className="portada-info">
        <section className="hero" aria-labelledby="titulo-compra">
          <div className="bolas" aria-hidden="true">
            <span className="bola roja"><span>B7</span></span>
            <span className="bola amarilla"><span>I22</span></span>
            <span className="bola blanca"><span>N38</span></span>
          </div>
          <p className="hero-eyebrow">{ev.nombre}</p>
          <h1 id="titulo-compra">Compra tu entrada</h1>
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
            <div className="detalle"><strong>1 cartón</strong> para 2 personas</div>
          </div>
        </section>

        {cerrada && (
          <div className="card venta-cerrada" role="status">
            <p className="aviso-titulo"><Icono nombre="alerta" />{cerrada}</p>
            {venta.estado === "antes" && venta.periodo.inicio && <CuentaRegresiva hasta={venta.periodo.inicio} />}
            <p className="muted chico mb-0">
              ¿Ya compraste y no te llegó el QR? <Link className="enlace" href="/reenviar">Reenviar mi QR</Link>
            </p>
          </div>
        )}

        <ol className="pasos">
          {pasos.map((p, i) => (
            <li className="paso" key={p.titulo}>
              <span className={`paso-bola paso-${i + 1}`} aria-hidden="true">{i + 1}</span>
              <strong>{p.titulo}</strong>
              <span className="muted">{p.texto}</span>
            </li>
          ))}
        </ol>
      </div>

      {!cerrada && (
        <Formulario
          precio={precio}
          maxPorCompra={config.maxPorCompra}
          reservaMin={config.reservaMin}
          captchaSiteKey={siteKeyCaptcha()}
        />
      )}
    </main>
  );
}
