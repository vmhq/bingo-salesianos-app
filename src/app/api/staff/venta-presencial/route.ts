import { NextResponse } from "next/server";
import { db, resumenPorId } from "@/lib/db";
import { enviarCorreoCompra } from "@/lib/pagos";
import { precioActual } from "@/lib/precio";
import { rolActual } from "@/lib/sesion";
import { datosVenta, VentaManual } from "@/lib/venta-presencial";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const rol = await rolActual();
  if (!rol) return NextResponse.json({ error: "Sesión expirada. Vuelve a entrar." }, { status: 401 });
  const datos = VentaManual.safeParse(await req.json().catch(() => null));
  if (!datos.success) {
    const motivo = datos.error.issues.find((e) => e.code === "custom");
    return NextResponse.json({ error: motivo?.message ?? "Revisa los datos del formulario." }, { status: 400 });
  }
  const d = datos.data;
  try {
    const fila = await db().registrarVentaPresencial({
      ...datosVenta(d, await precioActual("presencial"), rol),
      medio: d.medio,
      referencia: d.referencia,
    });
    const compra = await db().obtenerCompra(fila.compra_id);
    if (!compra) throw new Error("Compra no encontrada");
    const duplicado = fila.resultado === "duplicado";
    let correo = "sin_correo";
    if (duplicado) correo = "ya_registrada";
    else if (compra.qr_retenido) correo = "retenido";
    else if (compra.comprador_email) correo = (await enviarCorreoCompra(compra.id)) ? "enviado" : "error";

    const alumno = await resumenPorId(fila.alumno_id);
    return NextResponse.json({
      ok: true, duplicado, correo,
      monto: compra.monto, cantidad: compra.cantidad, ingresar: compra.entregar_al_pagar, medio: compra.medio_pago,
      alumno: alumno && { nombre: alumno.nombre, curso: alumno.curso, rut: alumno.rut },
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes("VENTA_DISTINTA")) {
      return NextResponse.json({ error: "La venta ya existe con otros datos. Verifica el registro en la caja." }, { status: 409 });
    }
    console.error("registrar_venta_presencial", error);
    return NextResponse.json({ error: "No se pudo confirmar la venta. Reintenta con los mismos datos." }, { status: 500 });
  }
}
