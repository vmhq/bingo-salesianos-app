import { contar } from "@/lib/plural";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db, registrarEvento, type Compra } from "@/lib/db";
import { crearOrdenPoint, ErrorMP, puedeRecuperarOrden } from "@/lib/point";
import { errorMontoPoint } from "@/lib/limites-point";
import { precioActual } from "@/lib/precio";
import { rolActual } from "@/lib/sesion";
import { datosVenta, VentaPoint } from "@/lib/venta-presencial";

export const dynamic = "force-dynamic";

function respuesta(c: Compra) {
  return NextResponse.json({ ok: true, compraId: c.id, orderId: c.mp_order_id, monto: c.monto, cantidad: c.cantidad });
}

export async function POST(req: Request) {
  const rol = await rolActual();
  if (!rol) return NextResponse.json({ error: "Sesión expirada. Vuelve a entrar." }, { status: 401 });
  const body = await req.json().catch(() => null);
  const recuperar = z.strictObject({ recuperarId: z.uuid() }).safeParse(body);
  let compra: Compra | null;
  let nuevo = false;
  if (recuperar.success) {
    compra = await db().obtenerCompra(recuperar.data.recuperarId);
  } else {
    const datos = VentaPoint.safeParse(body);
    if (!datos.success) {
      const motivo = datos.error.issues.find((e) => e.code === "custom");
      return NextResponse.json({ error: motivo?.message ?? "Revisa los datos y el POS seleccionado." }, { status: 400 });
    }
    const d = datos.data;
    const precio = await precioActual("presencial");
    const errorMonto = errorMontoPoint(precio * d.cantidad);
    if (errorMonto && !(await db().obtenerCompra(d.id))) {
      return NextResponse.json({ error: errorMonto }, { status: 400 });
    }
    try {
      const fila = await db().crearCompraPos({ ...datosVenta(d, precio, rol), terminalId: d.terminalId });
      nuevo = fila.resultado === "nuevo";
    } catch (error) {
      if (error instanceof Error && error.message.includes("VENTA_DISTINTA")) {
        return NextResponse.json({ error: "El cobro ya existe con otros datos. Verifica el registro en la caja." }, { status: 409 });
      }
      throw error;
    }
    compra = await db().obtenerCompra(d.id);
  }

  if (!compra?.es_point) return NextResponse.json({ error: "Cobro no encontrado" }, { status: 404 });
  if (compra.mp_order_id || compra.estado !== "pendiente") return respuesta(compra);
  if (!compra.referencia || !puedeRecuperarOrden(compra)) {
    return NextResponse.json({ error: "Verifica el cobro en el POS antes de continuar." }, { status: 409 });
  }

  // Siempre reconstruir el mismo cuerpo y la misma clave, aun si cambió el precio.
  try {
    const orden = await crearOrdenPoint({
      compra,
      terminalId: compra.referencia,
      descripcion: `Bingo: ${contar(compra.cantidad, "entrada presencial", "entradas presenciales")}${compra.alumno_nombre ? ` - ${compra.alumno_nombre}` : ""}`,
    });
    await db().vincularOrdenPoint(compra.id, orden.id);
    await registrarEvento("pos_cobrar", `ord:${orden.id}`, "orden_creada", { compra: compra.id, orden });
    return respuesta({ ...compra, mp_order_id: orden.id });
  } catch (e) {
    await registrarEvento("pos_cobrar", null, "error_creando_orden", {
      compra: compra.id, terminal: compra.referencia, error: e instanceof Error ? e.message.slice(0, 500) : String(e),
    });
    // Un timeout, un 409 o una falla al guardar el ID no implican que el POS rechazó la orden.
    if (nuevo && e instanceof ErrorMP && [400, 401, 403, 404, 422].includes(e.status)) {
      await db().marcarCompraExpirada(compra.id, "error_creando_orden");
    }
    const actual = await db().obtenerCompra(compra.id);
    if (actual && (actual.mp_order_id || actual.estado === "pagado")) return respuesta(actual);
    if (actual?.estado === "expirado") {
      return NextResponse.json({ error: "Mercado Pago rechazó la orden. Revisa el terminal.", rechazado: true }, { status: 502 });
    }
    return NextResponse.json({ error: "No se pudo confirmar el envío. Revisa el POS y recupera el mismo cobro." }, { status: 502 });
  }
}
