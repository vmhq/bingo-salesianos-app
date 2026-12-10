import { config } from "@/lib/config";
import { formatearRut } from "@/lib/rut";
import Icono from "./Icono";

/** Entrada con forma de boleto: cabecera del evento, QR, línea perforada y datos del alumno. */
export default function Boleto({
  qrToken, alumno, datos = [], children, titular = true,
}: {
  /** false cuando la página ya tiene su propio h1 */
  titular?: boolean;
  qrToken: string;
  alumno: { nombre: string; curso: string; rut: string };
  datos?: { valor: React.ReactNode; texto: string }[];
  children?: React.ReactNode;
}) {
  const ev = config.evento;
  const Titulo = titular ? "h1" : "h2";
  return (
    <article className="boleto">
      <header className="boleto-cabeza">
        <p className="boleto-eyebrow">Entrada</p>
        <Titulo className="boleto-titulo">{ev.nombre}</Titulo>
        {(ev.fecha || ev.lugar) && (
          <div className="pastillas">
            {ev.fecha && <span className="pastilla"><Icono nombre="calendario" />{ev.fecha}</span>}
            {ev.lugar && <span className="pastilla"><Icono nombre="ubicacion" />{ev.lugar}</span>}
          </div>
        )}
      </header>
      <div className="boleto-qr">
        <img className="qr" src={`/api/qr/${qrToken}`} alt="Código QR de entrada" width={300} height={300} />
      </div>
      <div className="boleto-corte" aria-hidden="true" />
      <div className="boleto-datos">
        <div>
          <div className="boleto-nombre">{alumno.nombre}</div>
          <div className="muted chico">{alumno.curso} · RUT {formatearRut(alumno.rut)}</div>
        </div>
        {datos.length > 0 && (
          <dl className="datos">
            {datos.map((d) => (
              <div className="dato" key={d.texto}>
                {/* dt antes que dd (orden válido de <dl>); el CSS muestra el número arriba */}
                <dt>{d.texto}</dt>
                <dd>{d.valor}</dd>
              </div>
            ))}
          </dl>
        )}
        {children}
      </div>
    </article>
  );
}
