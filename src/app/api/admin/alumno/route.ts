import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { correosAutorizados, db, registrarEvento, resumenPorRut, type Compra } from "@/lib/db";
import { reembolsarPago } from "@/lib/mercadopago";
import { enviarCorreoCompra, enviarQrAutorizados, obtenerCompra, procesarPaymentId } from "@/lib/pagos";
import { avisoEntradasUsadas, motivoNoReembolsable } from "@/lib/reembolso";
import { normalizarRut } from "@/lib/rut";
import { esCursoValido } from "@/lib/cursos";
import { exigirRol } from "@/lib/sesion";

export const dynamic = "force-dynamic";

/** Ficha de un RUT: datos del alumno, correos autorizados y compras (para corregir a mano). */
async function ficha(rut: string) {
  const alumno = await resumenPorRut(rut);
  if (!alumno) return null;
  const [correos, { data: compras, error }] = await Promise.all([
    correosAutorizados(alumno.id),
    db().from("compras")
      .select("id, created_at, comprador_nombre, comprador_email, cantidad, monto, estado, medio_pago, tipo_entrada, qr_retenido, email_enviado_at, mp_payment_id")
      .eq("alumno_id", alumno.id).order("created_at", { ascending: false }).limit(100),
  ]);
  if (error) throw error;
  return {
    alumno: {
      id: alumno.id, rut: alumno.rut, nombre: alumno.nombre, curso: alumno.curso,
      qr: alumno.qr_token.slice(-6), pagadas: alumno.pagadas, presenciales: alumno.presenciales,
      entregadas: alumno.entregadas, ingresados: alumno.ingresados,
    },
    correos,
    compras: (compras || []) as Pick<Compra,
      "id" | "created_at" | "comprador_nombre" | "comprador_email" | "cantidad" | "monto" | "estado" |
      "medio_pago" | "tipo_entrada" | "qr_retenido" | "email_enviado_at" | "mp_payment_id">[],
  };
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
      const { error } = await db().from("correos_autorizados")
        .upsert({ alumno_id: alumno.id, email: d.email, origen: "admin", agregado_por: "admin" }, { ignoreDuplicates: true });
      if (error) throw error;
      // Libera las compras retenidas de ese correo y les envía el QR
      const { data: liberadas } = await db().from("compras")
        .update({ qr_retenido: false, updated_at: new Date().toISOString() })
        .eq("alumno_id", alumno.id).eq("comprador_email", d.email).eq("qr_retenido", true).select("id");
      let enviados = 0;
      for (const c of liberadas || []) if (await enviarCorreoCompra(c.id)) enviados++;
      mensaje = `Correo autorizado.${liberadas?.length ? ` ${liberadas.length} compra(s) liberada(s), ${enviados} QR enviado(s).` : ""}`;
      break;
    }
    case "quitar_correo": {
      const { error } = await db().from("correos_autorizados").delete().eq("alumno_id", alumno.id).eq("email", d.email);
      if (error) throw error;
      // Sin esto, el enlace de su compra seguiría mostrando el QR vigente y sumando en puerta
      const { error: errRetener } = await db().from("compras")
        .update({ qr_retenido: true, updated_at: new Date().toISOString() })
        .eq("alumno_id", alumno.id).eq("comprador_email", d.email).eq("estado", "pagado");
      if (errRetener) throw errRetener;
      // Rota el QR automáticamente para que el correo removido pierda acceso inmediato al QR anterior
      const { error: errQr } = await db().from("alumnos")
        .update({ qr_token: randomBytes(16).toString("hex") })
        .eq("id", alumno.id);
      if (errQr) throw errQr;
      const actualizado = await resumenPorRut(rut);
      const enviados = actualizado && actualizado.pagadas + actualizado.presenciales > 0
        ? await enviarQrAutorizados(alumno.id, "qr-correo-quitado")
        : 0;
      mensaje = "Correo quitado, sus compras retenidas y el QR anterior invalidado." +
        (enviados > 0 ? ` Se envió el QR nuevo a ${enviados} correo(s) autorizado(s) restante(s).` : "");
      break;
    }
    case "regenerar_qr": {
      const { error } = await db().from("alumnos").update({ qr_token: randomBytes(16).toString("hex") }).eq("id", alumno.id);
      if (error) throw error;
      const enviados = d.enviar ? await enviarQrAutorizados(alumno.id) : 0;
      mensaje = `QR nuevo generado: el anterior ya no sirve.${d.enviar ? ` Enviado a ${enviados} correo(s) autorizado(s).` : ""}`;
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
      const { error } = await db().from("alumnos").update({ nombre: d.nombre, curso: d.curso }).eq("id", alumno.id);
      if (error) throw error;
      mensaje = "Datos del alumno actualizados.";
      break;
    }
  }
  await db().from("eventos_pago").insert({
    origen: "admin", payment_id: null, resultado: `admin_${d.accion}`,
    detalle: { alumno: alumno.id, ...("email" in d ? { email: d.email } : {}), ...("compraId" in d ? { compra: d.compraId } : {}) },
  });
  return NextResponse.json({ ok: true, mensaje, ...(await ficha(rut)) });
}
