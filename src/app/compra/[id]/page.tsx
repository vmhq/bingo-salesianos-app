import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { correosAutorizados, db, resumenPorId } from "@/lib/db";
import { correoVigente, qrVisibleEnRetorno } from "@/lib/correo";
import { formatearRut } from "@/lib/rut";
import { conciliarCompra, obtenerCompra, procesarPaymentDeCompra } from "@/lib/pagos";
import { enCloudflareWorkers, ipDesdeCabeceras } from "@/lib/plataforma";
import { permitirPeticion } from "@/lib/proteccion";
import Boleto from "../../Boleto";
import Icono from "../../Icono";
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

  // Respaldo: si el webhook aún no llegó, consultamos directamente a Mercado Pago (con límite de tasa)
  if (compra.estado === "pendiente") {
    const ip = ipDesdeCabeceras(await headers(), enCloudflareWorkers());
    const puedeConsultar =
      (await permitirPeticion(`retorno:${compra.id}`, 6, 1)) &&
      (await permitirPeticion(`retorno-ip:${ip}`, 20, 1));
    if (puedeConsultar) {
      try {
        const pid = sp.payment_id || sp.collection_id;
        if (pid && /^\d+$/.test(pid)) await procesarPaymentDeCompra(pid, compra.id, "retorno");
        else await conciliarCompra(compra.id, "retorno");
      } catch (e) {
        console.error("conciliar retorno", e);
      }
      compra = (await obtenerCompra(id))!;
    }
  }

  const alumno = await resumenPorId(compra.alumno_id);
  // La página siempre muestra el QR vigente: solo se entrega mientras el correo de la compra siga autorizado
  const sinAcceso = !!alumno && !correoVigente(compra.comprador_email, await correosAutorizados(alumno.id));
  // El QR cubre todas las entradas del RUT: en pantalla solo se muestra a quien hizo la primera compra pagada
  // y dentro de los primeros 30 minutos tras pagar. Después va solo por correo.
  let qrEnPantalla = false;
  if (alumno && compra.estado === "pagado") {
    try {
      const pagadas = await db().comprasPagadasDeAlumno(alumno.id);
      qrEnPantalla = qrVisibleEnRetorno(compra, pagadas);
    } catch (error) {
      console.error("compra: pagadas del alumno", error);
    }
  }
  const fallo = sp.status === "rejected" || sp.status === "failure" || sp.collection_status === "rejected";

  return (
    <main>
      <h1>Tu compra</h1>
      {compra.estado === "pagado" && (compra.qr_retenido || sinAcceso) ? (
        <div className="card">
          <div className="aviso">
            <Icono nombre="candado" />Recibimos tu pago, pero <strong>este correo no está autorizado para recibir el QR de este RUT</strong>.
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
          <div className="exito"><Icono nombre="checkCirculo" />¡Pago confirmado!</div>
          <p className="mt-16">
            <strong>{alumno.nombre}</strong> · {alumno.curso}
            <br />
            <span className="muted">RUT {formatearRut(alumno.rut)}</span>
          </p>
          <p>
            Esta compra: <strong>{compra.cantidad}</strong> entrada(s).
          </p>
          <p>
            Por seguridad, el código QR <strong>se envía por correo</strong> a{" "}
            <strong>{compra.comprador_email}</strong>.
          </p>
          <p className="muted">Si no llega, revisa spam o usa &quot;Reenviar mi QR&quot;.</p>
          <Link className="btn sec" href="/reenviar"><Icono nombre="correo" />Reenviar mi QR</Link>
        </div>
      ) : compra.estado === "pagado" && alumno ? (
        <>
          <div className="exito"><Icono nombre="checkCirculo" />¡Pago confirmado! Esta compra: <strong>{compra.cantidad}</strong> entrada(s).</div>
          <Boleto
            titular={false}
            qrToken={alumno.qr_token}
            alumno={alumno}
            datos={[{ icono: "ticket", valor: alumno.pagadas, texto: "entradas con este QR" }]}
          >
            <p className="boleto-nota">
              {compra.email_enviado_at
                ? `También te lo enviamos a ${compra.comprador_email}.`
                : `Estamos enviando el QR a ${compra.comprador_email}. Si no llega, revisa spam o usa "Reenviar mi QR".`}
            </p>
            <Link className="btn sec" href={`/entrada/${alumno.qr_token}`}>Ver mi entrada<Icono nombre="flecha" /></Link>
          </Boleto>
        </>
      ) : compra.estado === "pendiente" ? (
        <div className="card">
          {fallo ? (
            <div className="error"><Icono nombre="xCirculo" />El pago no se completó. Puedes intentarlo de nuevo.</div>
          ) : (
            <div className="aviso" aria-busy="true"><Icono nombre="reloj" />Estamos esperando la confirmación de Mercado Pago. Esta página se actualiza sola.</div>
          )}
          {!fallo && <Refrescar />}
          <Link className="btn sec" href="/">Volver al inicio</Link>
        </div>
      ) : (
        <div className="card">
          <div className="error">
            <Icono nombre="xCirculo" />
            {compra.estado === "reembolsado" ? "Esta compra fue reembolsada." : "Esta compra expiró o fue rechazada."}
          </div>
          <Link className="btn" href="/">Hacer una nueva compra</Link>
        </div>
      )}
    </main>
  );
}
