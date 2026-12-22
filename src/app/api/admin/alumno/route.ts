import { contar } from "@/lib/plural";
import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db, registrarEvento, resumenPorRut } from "@/lib/db";
import { reembolsarPago } from "@/lib/mercadopago";
import { enviarCorreoCompra, enviarQrAutorizados, obtenerCompra, procesarPaymentId } from "@/lib/pagos";
import { avisoEntradasUsadas, motivoNoReembolsable } from "@/lib/reembolso";
import { normalizarRut } from "@/lib/rut";
import { esCursoValido } from "@/lib/cursos";
import { exigirRol } from "@/lib/sesion";

export const dynamic = "force-dynamic";

/** Ficha de un RUT: datos del alumno, correos autorizados y compras (para corregir a mano). */
async function ficha(rut: string) {
  return db().fichaAlumno(rut);
}

export async function GET(req: Request) {
  if (!(await exigirRol("admin"))) return NextResponse.json({ error: "Sesión expirada" }, { status: 401 });
  const rut = normalizarRut(new URL(req.url).searchParams.get("rut") || "");
  if (!rut) return NextResponse.json({ error: "RUT no válido" }, { status: 400 });
  const f = await ficha(rut);
  if (!f) return NextResponse.json({ error: "No hay compras con ese RUT" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  return NextResponse.json(f, { headers: { "Cache-Control": "no-store" } });
}

const Correo = z.string().trim().toLowerCase().pipe(z.email());
const Accion = z.discriminatedUnion("accion", [
  z.object({ accion: z.literal("agregar_correo"), rut: z.string(), email: Correo }),
  z.object({ accion: z.literal("quitar_correo"), rut: z.string(), email: Correo }),
  z.object({ accion: z.literal("regenerar_qr"), rut: z.string(), enviar: z.boolean() }),
  z.object({ accion: z.literal("reembolsar"), rut: z.string(), compraId: z.uuid(), aunqueUsadas: z.boolean().optional() }),
  z.object({
    accion: z.literal("editar_alumno"), rut: z.string(),
    nombre: z.string().transform((s) => s.replace(/[\r\n\t]+/g, " ").trim()).pipe(z.string().min(3).max(100)),
    curso: z.string().trim().refine(esCursoValido, "Curso no válido"),
  }),
]);

export async function POST(req: Request) {
  if (!(await exigirRol("admin"))) return NextResponse.json({ error: "Sesión expirada" }, { status: 401 });
  let d: z.infer<typeof Accion>;
  try {
    d = Accion.parse(await req.json());
  } catch {
    return NextResponse.json({ error: "Datos inválidos (revisa el correo, nombre o curso)." }, { status: 400 });
  }
  const rut = normalizarRut(d.rut);
  const alumno = rut ? await resumenPorRut(rut) : null;
  if (!rut || !alumno) return NextResponse.json({ error: "Alumno no encontrado" }, { status: 404 });

  let mensaje = "";
  switch (d.accion) {
    case "agregar_correo": {
      const previos = (await db().correosAutorizados(alumno.id)).filter((c) => c !== d.email);
      const { liberadas } = await db().agregarCorreoAutorizado(alumno.id, d.email, "admin");
      let enviados = 0;
      for (const id of liberadas) if (await enviarCorreoCompra(id)) enviados++;
      mensaje = `Correo autorizado.${liberadas.length ? ` ${contar(liberadas.length, "compra liberada", "compras liberadas")}, ${contar(enviados, "QR enviado", "QR enviados")}.` : ""}` +
        // Un correo de un tercero que pagó primero con este RUT seguiría recibiendo el QR de toda la familia
        (previos.length ? ` Siguen autorizados: ${previos.join(", ")}. Si alguno no es de la familia, quítalo para invalidar su QR.` : "");
      break;
    }
    case "quitar_correo": {
      const { alumno: actualizado } = await db().quitarCorreoAutorizado(
        alumno.id,
        d.email,
        randomBytes(16).toString("hex"),
      );
      const enviados = actualizado && actualizado.pagadas + actualizado.presenciales > 0
        ? await enviarQrAutorizados(alumno.id, "qr-correo-quitado")
        : 0;
      mensaje = "Correo quitado, sus compras retenidas y el QR anterior invalidado." +
        (enviados > 0 ? ` Se envió el QR nuevo a ${contar(enviados, "correo autorizado restante", "correos autorizados restantes")}.` : "");
      break;
    }
    case "regenerar_qr": {
      await db().regenerarQrAlumno(alumno.id, randomBytes(16).toString("hex"));
      const enviados = d.enviar ? await enviarQrAutorizados(alumno.id) : 0;
      mensaje = `QR nuevo generado: el anterior ya no sirve.${d.enviar ? ` Enviado a ${contar(enviados, "correo autorizado", "correos autorizados")}.` : ""}`;
      break;
    }
    case "reembolsar": {
      const compra = await obtenerCompra(d.compraId);
      if (!compra || compra.alumno_id !== alumno.id) return NextResponse.json({ error: "Compra no encontrada" }, { status: 404 });
      const motivo = motivoNoReembolsable(compra);
      if (motivo) return NextResponse.json({ error: motivo }, { status: 400 });
      const aviso = avisoEntradasUsadas(alumno, compra);
      if (aviso && !d.aunqueUsadas) return NextResponse.json({ error: aviso, requiereConfirmacion: true }, { status: 409 });

      const pagoId = compra.mp_payment_id!;
      try {
        await reembolsarPago(pagoId, `reembolso-${compra.id}`);
      } catch (e) {
        const detalle = e instanceof Error ? e.message.slice(0, 300) : String(e);
        console.error("reembolsar", compra.id, detalle);
        await registrarEvento("admin", pagoId, "reembolso_error", { compra: compra.id, error: detalle });
        return NextResponse.json({ error: `Mercado Pago no hizo el reembolso: ${detalle}` }, { status: 502 });
      }
      // Se vuelve a consultar el pago: Mercado Pago sigue siendo la fuente de verdad del estado
      try {
        await procesarPaymentId(pagoId, "admin_reembolso");
      } catch (e) {
        console.error("reembolsar: consulta posterior", compra.id, e);
      }
      const reembolsada = (await obtenerCompra(compra.id))?.estado === "reembolsado";
      const qrCambiado = (await resumenPorRut(rut))?.qr_token !== alumno.qr_token;
      mensaje = reembolsada
        ? `Compra reembolsada: $${compra.monto.toLocaleString("es-CL")} devueltos por Mercado Pago.${qrCambiado ? " El QR anterior dejó de funcionar; si quedan entradas, se envió el nuevo a los correos autorizados." : ""}`
        : "Reembolso solicitado a Mercado Pago. Cuando lo confirme, la compra cambiará de estado y el QR anterior dejará de funcionar.";
      break;
    }
    case "editar_alumno": {
      await db().editarAlumno(alumno.id, d.nombre, d.curso);
      mensaje = "Datos del alumno actualizados.";
      break;
    }
  }
  await registrarEvento("admin", null, `admin_${d.accion}`, {
    alumno: alumno.id,
    ...("email" in d ? { email: d.email } : {}),
    ...("compraId" in d ? { compra: d.compraId } : {}),
  });
  return NextResponse.json({ ok: true, mensaje, ...(await ficha(rut)) });
}
