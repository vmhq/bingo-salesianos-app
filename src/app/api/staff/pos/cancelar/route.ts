import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { cancelarOrden, ErrorMP, obtenerOrden, procesarOrden } from "@/lib/point";
import { exigirRol } from "@/lib/sesion";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: Request) {
  if (!(await exigirRol("staff"))) return NextResponse.json({ error: "Sesión expirada" }, { status: 401 });
  const { compra: id } = (await req.json().catch(() => ({}))) as { compra?: string };
  if (!id || !UUID.test(id)) return NextResponse.json({ error: "Compra inválida" }, { status: 400 });
  const compra = await db().obtenerCompra(id);
  if (!compra?.es_point || !compra.mp_order_id) return NextResponse.json({ error: "Cobro no encontrado" }, { status: 404 });
  if (compra.estado === "pagado") return NextResponse.json({ estado: "pagado" });

  try {
    await cancelarOrden(compra.mp_order_id);
  } catch (e) {
    // Si ya está en la pantalla del POS, MP exige cancelarlo en el propio terminal
    const estado = await obtenerOrden(compra.mp_order_id)
      .then((orden) => procesarOrden(orden, "pos_cancelar"))
      .catch(() => "esperando");
    if (estado === "pagado") return NextResponse.json({ estado });
    const conflicto = e instanceof ErrorMP && e.status === 409;
    return NextResponse.json(
      {
        error: conflicto
          ? "Mercado Pago no permitió cancelar (el pago puede estar procesándose o el POS necesita actualizar su software). Cancélalo directamente en el POS."
          : "No se pudo cancelar. Cancélalo en el POS.",
        estado,
      },
      { status: 409 },
    );
  }
  const estado = await obtenerOrden(compra.mp_order_id)
    .then((orden) => procesarOrden(orden, "pos_cancelar"))
    .catch(() => "cancelacion_solicitada");
  return NextResponse.json({ estado });
}
