import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { correosAutorizados, db, resumenPorId } from "@/lib/db";
import { correoVigente, qrVisibleEnRetorno } from "@/lib/correo";
import { formatearRut } from "@/lib/rut";
import { conciliarCompra, obtenerCompra, procesarPaymentDeCompra } from "@/lib/pagos";
import { enCloudflareWorkers, ipDesdeCabeceras } from "@/lib/plataforma";
import { segun } from "@/lib/plural";
import { permitirPeticion } from "@/lib/proteccion";
import Boleto from "../../Boleto";
import Icono, { type NombreIcono } from "../../Icono";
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
    <main className="compra">
      <h1>Tu compra</h1>
      {compra.estado === "pagado" && (compra.qr_retenido || sinAcceso) ? (
        <>
          <Banner tono="warn" icono="candado">
            Recibimos tu pago, pero <strong>este correo no está autorizado para recibir el QR de este RUT</strong>.
            Por seguridad, el QR solo se entrega a los correos registrados.
          </Banner>
          <div className="card">
            <p>
              La organización revisará tu compra y, si corresponde, te enviaremos el QR a{" "}
              <strong>{compra.comprador_email}</strong>. Si fue un error, la compra se puede reembolsar.
            </p>
            <Link className="btn sec" href="/">Volver al inicio</Link>
          </div>
        </>
      ) : compra.estado === "pagado" && alumno && !qrEnPantalla ? (
        <>
          <Banner tono="ok" icono="check">¡Pago confirmado!</Banner>
          <div className="card centro tarjeta-correo">
            <span className="icono-tile" aria-hidden="true"><Icono nombre="correo" /></span>
            <div>
              <div className="alumno-nombre">{alumno.nombre} · {alumno.curso}</div>
              <div className="muted chico">RUT {formatearRut(alumno.rut)}</div>
            </div>
            <p className="mb-0">
              Esta compra: <strong>{compra.cantidad}</strong> {compra.cantidad === 1 ? "entrada" : "entradas"}. Por seguridad,
              el código QR <strong>se envía por correo</strong> a <strong>{compra.comprador_email}</strong>.
            </p>
            <p className="muted chico mb-0">Si no llega, revisa spam o usa &quot;Reenviar mi QR&quot;.</p>
            <Link className="btn sec" href="/reenviar"><Icono nombre="correo" />Reenviar mi QR</Link>
          </div>
        </>
      ) : compra.estado === "pagado" && alumno ? (
        <>
          <Banner tono="ok" icono="check">
            ¡Pago confirmado! Esta compra: <strong>{compra.cantidad}</strong> {compra.cantidad === 1 ? "entrada" : "entradas"}.
          </Banner>
          <Boleto
            titular={false}
            qrToken={alumno.qr_token}
            alumno={alumno}
            datos={[{ valor: alumno.pagadas, texto: segun(alumno.pagadas, "entrada con este QR", "entradas con este QR") }]}
          >
            <p className="boleto-nota">
              {compra.email_enviado_at
                ? `También te lo enviamos a ${compra.comprador_email}.`
                : `Estamos enviando el QR a ${compra.comprador_email}. Si no llega, revisa spam o usa "Reenviar mi QR".`}
            </p>
            <Link className="btn sec" href={`/entrada/${alumno.qr_token}`}>Ver mi entrada<Icono nombre="flecha" /></Link>
          </Boleto>
        </>
      ) : compra.estado === "pendiente" && fallo ? (
        <>
          <Banner tono="bad" icono="cerrar">El pago no se completó. Puedes intentarlo de nuevo.</Banner>
          <div className="card">
            <Link className="btn verde mt-0" href="/">Volver al inicio</Link>
          </div>
        </>
      ) : compra.estado === "pendiente" ? (
        <>
          <Banner tono="warn" icono="reloj">
            Estamos esperando la confirmación de Mercado Pago. Esta página se actualiza sola.
          </Banner>
          <div className="card" aria-busy="true">
            <ol className="progreso-pago">
              <li className="hecho">Pago enviado a Mercado Pago</li>
              <li className="actual" aria-current="step">Esperando confirmación…</li>
              <li>Envío del QR por correo</li>
            </ol>
            <div className="barra-espera" aria-hidden="true"><div /></div>
            <Refrescar />
            <Link className="btn sec" href="/">Volver al inicio</Link>
          </div>
        </>
      ) : (
        <>
          <Banner tono="bad" icono="cerrar">
            {compra.estado === "reembolsado" ? "Esta compra fue reembolsada." : "Esta compra expiró o fue rechazada."}
          </Banner>
          <div className="card">
            <Link className="btn verde mt-0" href="/">Hacer una nueva compra</Link>
          </div>
        </>
      )}
    </main>
  );
}

/** Aviso destacado con el estado de la compra. */
function Banner({ tono, icono, children }: { tono: "ok" | "warn" | "bad"; icono: NombreIcono; children: React.ReactNode }) {
  return (
    <div className={`banner ${tono}`} role={tono === "bad" ? "alert" : "status"}>
      <span className="banner-icono" aria-hidden="true"><Icono nombre={icono} /></span>
      <div>{children}</div>
    </div>
  );
}
