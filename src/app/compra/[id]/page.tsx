import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { correosAutorizados, db, resumenPorId } from "@/lib/db";
import { correoVigente, esPrimeraCompraPagada } from "@/lib/correo";
import { formatearRut } from "@/lib/rut";
import { conciliarCompra, obtenerCompra, procesarPaymentId } from "@/lib/pagos";
import Refrescar from "../../Refrescar";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Tu compra" };

export default async function CompraPage({
  params, searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  let compra = await obtenerCompra(id);
  if (!compra) notFound();

  // Respaldo: si el webhook aún no llegó, consultamos directamente a Mercado Pago
  if (compra.estado === "pendiente") {
    try {
      const pid = sp.payment_id || sp.collection_id;
      if (pid && /^\d+$/.test(pid)) await procesarPaymentId(pid, "retorno");
      else await conciliarCompra(compra.id, "retorno");
    } catch (e) {
      console.error("conciliar retorno", e);
    }
    compra = (await obtenerCompra(id))!;
  }

  const alumno = await resumenPorId(compra.alumno_id);
  // La página siempre muestra el QR vigente: solo se entrega mientras el correo de la compra siga autorizado
  const sinAcceso = !!alumno && !correoVigente(compra.comprador_email, await correosAutorizados(alumno.id));
  // El QR cubre todas las entradas del RUT: en pantalla solo se muestra a quien hizo la primera compra pagada.
  // En las siguientes va solo por correo (conocer el correo autorizado no basta para obtenerlo).
  let qrEnPantalla = false;
  if (alumno && compra.estado === "pagado") {
    const { data: pagadas, error } = await db()
      .from("compras").select("id, pagado_at").eq("alumno_id", alumno.id).eq("estado", "pagado");
    if (error) console.error("compra: pagadas del alumno", error);
    else qrEnPantalla = esPrimeraCompraPagada(compra, pagadas || []);
  }
  const fallo = sp.status === "rejected" || sp.status === "failure" || sp.collection_status === "rejected";

  return (
    <main>
      <h1>Tu compra</h1>
      {compra.estado === "pagado" && (compra.qr_retenido || sinAcceso) ? (
        <div className="card">
          <div className="aviso">
            ✅ Recibimos tu pago, pero <strong>este correo no está autorizado para recibir el QR de este RUT</strong>.
            Por seguridad, el QR solo se entrega a los correos registrados.
          </div>
          <p>
            La organización revisará tu compra y, si corresponde, te enviaremos el QR a{" "}
            <strong>{compra.comprador_email}</strong>. Si fue un error, la compra se puede reembolsar.
          </p>
          <Link className="btn sec" href="/">Volver al inicio</Link>
        </div>
      ) : compra.estado === "pagado" && alumno && !qrEnPantalla ? (
        <div className="card centro">
          <div className="exito">✅ ¡Pago confirmado!</div>
          <p style={{ marginTop: 16 }}>
            <strong>{alumno.nombre}</strong> · {alumno.curso}
            <br />
            <span className="muted">RUT {formatearRut(alumno.rut)}</span>
          </p>
          <p>
            Esta compra: <strong>{compra.cantidad}</strong> entrada(s).
          </p>
          <p>
            Este RUT ya tenía entradas, así que por seguridad el QR <strong>solo se envía por correo</strong> a{" "}
            <strong>{compra.comprador_email}</strong> 📩
          </p>
          <p className="muted">Si no llega, revisa spam o usa "Reenviar mi QR".</p>
          <Link className="btn sec" href="/reenviar">Reenviar mi QR</Link>
        </div>
      ) : compra.estado === "pagado" && alumno ? (
        <div className="card centro">
          <div className="exito">✅ ¡Pago confirmado!</div>
          <p style={{ marginTop: 16 }}>
            <strong>{alumno.nombre}</strong> · {alumno.curso}
            <br />
            <span className="muted">RUT {formatearRut(alumno.rut)}</span>
          </p>
          <img className="qr" src={`/api/qr/${alumno.qr_token}`} alt="Código QR de entrada" />
          <p>
            Esta compra: <strong>{compra.cantidad}</strong> entrada(s) · Total con este QR:{" "}
            <strong>{alumno.pagadas}</strong>
          </p>
          <p className="muted">
            {compra.email_enviado_at
              ? `También te lo enviamos a ${compra.comprador_email} 📩`
              : `Estamos enviando el QR a ${compra.comprador_email}. Si no llega, revisa spam o usa "Reenviar mi QR".`}
          </p>
          <Link className="btn sec" href={`/entrada/${alumno.qr_token}`}>Ver detalle</Link>
        </div>
      ) : compra.estado === "pendiente" ? (
        <div className="card">
          {fallo ? (
            <div className="error">El pago no se completó. Puedes intentarlo de nuevo.</div>
          ) : (
            <div className="aviso">⏳ Estamos esperando la confirmación de Mercado Pago. Esta página se actualiza sola.</div>
          )}
          {!fallo && <Refrescar />}
          <Link className="btn sec" href="/">Volver al inicio</Link>
        </div>
      ) : (
        <div className="card">
          <div className="error">
            {compra.estado === "reembolsado" ? "Esta compra fue reembolsada." : "Esta compra expiró o fue rechazada."}
          </div>
          <Link className="btn" href="/">Hacer una nueva compra</Link>
        </div>
      )}
    </main>
  );
}
