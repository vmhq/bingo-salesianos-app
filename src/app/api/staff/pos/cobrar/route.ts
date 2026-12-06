import { NextResponse } from "next/server";
import { z } from "zod";
import { db, registrarEvento, type Compra } from "@/lib/db";
import { crearOrdenPoint, ErrorMP } from "@/lib/point";
import { errorMontoPoint, MAX_CANTIDAD_COMPRA } from "@/lib/limites-point";
import { precioActual } from "@/lib/precio";
import { normalizarRut } from "@/lib/rut";
import { esCursoValido } from "@/lib/cursos";
import { rolActual } from "@/lib/sesion";

export const dynamic = "force-dynamic";

const TextoOpcional = (max: number) =>
  z.string().transform((s) => s.replace(/[\r\n\t]+/g, " ").trim()).pipe(z.string().max(max)).optional().default("");

const Esquema = z.object({
  id: z.uuid(),
  terminalId: z.string().trim().min(5).max(100),
  rut: z.string().trim().max(20).optional().default(""),
  alumnoNombre: TextoOpcional(100),
  curso: z.string().trim().refine((c) => c === "" || esCursoValido(c), "Curso no válido").optional().default(""),
  compradorNombre: TextoOpcional(100),
  email: z.union([z.literal(""), z.string().trim().toLowerCase().pipe(z.email())]).optional().default(""),
  telefono: z.string().trim().max(20).optional().default(""),
  cantidad: z.coerce.number().int().min(1).max(MAX_CANTIDAD_COMPRA),
  ingresar: z.boolean(),
  puesto: TextoOpcional(30),
});

export async function POST(req: Request) {
  const rol = await rolActual();
  if (!rol) return NextResponse.json({ error: "Sesión expirada. Vuelve a entrar." }, { status: 401 });
  let d: z.infer<typeof Esquema>;
  try {
    d = Esquema.parse(await req.json());
  } catch {
    return NextResponse.json({ error: "Revisa los datos del formulario y el POS seleccionado." }, { status: 400 });
  }
  let rut = "";
  if (d.rut) {
    const n = normalizarRut(d.rut);
    if (!n) return NextResponse.json({ error: "El RUT del alumno no es válido (o déjalo vacío)." }, { status: 400 });
    rut = n;
  }

  const precio = await precioActual("presencial");
  // MP crea la orden igual y el POS la recibe, pero el pago falla en el terminal: se corta antes.
  const errorMonto = errorMontoPoint(precio * d.cantidad);
  if (errorMonto) return NextResponse.json({ error: errorMonto }, { status: 400 });

  const { data, error } = await db().rpc("crear_compra_pos", {
    p_compra_id: d.id, p_rut: rut, p_alumno_nombre: d.alumnoNombre, p_curso: d.curso,
    p_cantidad: d.cantidad, p_precio: precio, p_comprador_nombre: d.compradorNombre,
    p_email: rut ? d.email : "", p_telefono: d.telefono, p_staff: `${rol}${d.puesto ? `:${d.puesto}` : ""}`, p_ingresar: d.ingresar,
  });
  if (error) {
    console.error("crear_compra_pos", error);
    return NextResponse.json({ error: "No se pudo crear el cobro. Intenta de nuevo." }, { status: 500 });
  }
  const fila = (data as { resultado: string; compra_id: string; estado: string; mp_order_id: string | null }[])[0];
  if (fila.mp_order_id || fila.estado !== "pendiente") {
    return NextResponse.json({ ok: true, compraId: fila.compra_id, orderId: fila.mp_order_id });
  }

  const { data: compra } = await db().from("compras").select("*").eq("id", fila.compra_id).single<Compra>();
  try {
    const orden = await crearOrdenPoint({
      compra: compra!,
      terminalId: d.terminalId,
      descripcion: `Bingo: ${d.cantidad} entrada(s) presencial(es)${d.alumnoNombre ? ` - ${d.alumnoNombre}` : ""}`,
    });
    await db().from("compras").update({ mp_order_id: orden.id, referencia: d.terminalId }).eq("id", fila.compra_id);
    await registrarEvento("pos_cobrar", `ord:${orden.id}`, "orden_creada", { compra: fila.compra_id, orden });
    return NextResponse.json({ ok: true, compraId: fila.compra_id, orderId: orden.id, monto: compra!.monto });
  } catch (e) {
    console.error("crearOrdenPoint", e);
    await registrarEvento("pos_cobrar", null, "error_creando_orden", {
      compra: fila.compra_id, terminal: d.terminalId, error: e instanceof Error ? e.message.slice(0, 500) : String(e),
    });
    await db().from("compras")
      .update({ estado: "expirado", mp_status: "error_creando_orden", updated_at: new Date().toISOString() })
      .eq("id", fila.compra_id);
    const msg = e instanceof ErrorMP
      ? `Mercado Pago rechazó el cobro (${e.status}). ¿El POS está encendido, en modo PDV y en la misma cuenta? Detalle: ${e.message.slice(0, 200)}`
      : "No se pudo enviar el cobro al POS. Revisa la conexión.";
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
