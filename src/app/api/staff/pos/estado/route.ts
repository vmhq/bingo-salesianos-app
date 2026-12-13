import { NextResponse } from "next/server";
import { db, resumenPorId } from "@/lib/db";
import { obtenerOrden, procesarOrden, puedeRecuperarOrden, type EstadoCobro } from "@/lib/point";
import { exigirRol } from "@/lib/sesion";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: Request) {
  if (!(await exigirRol("staff"))) return NextResponse.json({ error: "Sesión expirada" }, { status: 401 });
  const id = new URL(req.url).searchParams.get("compra") || "";
  if (!UUID.test(id)) return NextResponse.json({ error: "Compra inválida" }, { status: 400 });

  let compra = await db().obtenerCompra(id);
  if (!compra?.es_point) return NextResponse.json({ error: "No existe" }, { status: 404 });

  let estado: EstadoCobro = compra.estado === "pagado" ? "pagado" : compra.estado === "pendiente" ? "esperando" : "cancelado";
  if (compra.estado === "pendiente" && compra.mp_order_id) {
    try {
      estado = await procesarOrden(await obtenerOrden(compra.mp_order_id), "pos_sondeo");
    } catch (e) {
      console.error("estado pos", e);
      return NextResponse.json({ estado: "esperando", aviso: "Sin respuesta de Mercado Pago, reintentando…" });
    }
    compra = (await db().obtenerCompra(id))!;
    if (compra.estado === "pagado") estado = "pagado";
    else if (compra.estado === "reembolsado") estado = "cancelado";
    else if (estado === "pagado") estado = "esperando";
  }

  if (estado !== "pagado") return NextResponse.json({
    estado, cantidad: compra.cantidad, monto: compra.monto,
    sinOrden: compra.estado === "pendiente" && !compra.mp_order_id,
    recuperable: compra.estado === "pendiente" && !compra.mp_order_id ? puedeRecuperarOrden(compra) : undefined,
  }, { headers: { "Cache-Control": "no-store" } });
  const alumno = await resumenPorId(compra.alumno_id);
  return NextResponse.json({
    estado,
    monto: compra.monto,
    cantidad: compra.cantidad,
    ingresar: compra.entregar_al_pagar,
    correo: !compra.comprador_email ? "sin_correo" : compra.qr_retenido ? "retenido" : compra.email_enviado_at ? "enviado" : "error",
    alumno: alumno && { nombre: alumno.nombre, curso: alumno.curso, rut: alumno.rut },
  }, { headers: { "Cache-Control": "no-store" } });
}
