import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { config } from "@/lib/config";
import { resumenPorToken } from "@/lib/db";
import { formatearRut } from "@/lib/rut";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Mi entrada" };

export default async function EntradaPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const alumno = await resumenPorToken(token);
  if (!alumno) notFound();
  const pendientes = Math.max(0, alumno.pagadas - alumno.entregadas);

  return (
    <main>
      <div className="card centro">
        <h1>{config.evento.nombre} 🎱</h1>
        {config.evento.fecha && <p className="muted">📅 {config.evento.fecha}</p>}
        <img className="qr" src={`/api/qr/${alumno.qr_token}`} alt="Código QR de entrada" />
        <p>
          <strong>{alumno.nombre}</strong> · {alumno.curso}
          <br />
          <span className="muted">RUT {formatearRut(alumno.rut)}</span>
        </p>
        <div className="stats">
          <div className="stat"><div className="v">{alumno.pagadas}</div><div className="l">entradas con cartón</div></div>
          <div className="stat"><div className="v">{pendientes}</div><div className="l">cartones por retirar</div></div>
          <div className="stat"><div className="v">{alumno.ingresados}/{alumno.pagadas * 2 + alumno.presenciales}</div><div className="l">personas ingresadas</div></div>
        </div>
        <p className="muted" style={{ marginTop: 16, marginBottom: 0 }}>
          Muestra este QR en la entrada. Cada entrada = 1 cartón para 2 personas.
          Si tu acompañante llega después, puede ingresar mostrando este mismo QR.
        </p>
      </div>
    </main>
  );
}
