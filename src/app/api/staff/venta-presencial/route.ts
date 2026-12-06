import { NextResponse } from "next/server";
import { z } from "zod";
import { db, resumenPorId } from "@/lib/db";
import { enviarCorreoCompra, obtenerCompra } from "@/lib/pagos";
import { MAX_CANTIDAD_COMPRA } from "@/lib/limites-point";
import { precioActual } from "@/lib/precio";
import { normalizarRut } from "@/lib/rut";
import { esCursoValido } from "@/lib/cursos";
import { rolActual } from "@/lib/sesion";

export const dynamic = "force-dynamic";

/** Venta presencial (efectivo o POS manual): solo ingreso, 1 persona por entrada, RUT opcional. */
const TextoOpcional = (max: number) =>
  z.string().transform((s) => s.replace(/[\r\n\t]+/g, " ").trim()).pipe(z.string().max(max)).optional().default("");

const Esquema = z.object({
  id: z.uuid(),
  rut: z.string().trim().max(20).optional().default(""),
  alumnoNombre: TextoOpcional(100),
  curso: z.string().trim().refine((c) => c === "" || esCursoValido(c), "Curso no válido").optional().default(""),
  compradorNombre: TextoOpcional(100),
  email: z.union([z.literal(""), z.string().trim().toLowerCase().pipe(z.email())]).optional().default(""),
  telefono: z.string().trim().max(20).optional().default(""),
  cantidad: z.coerce.number().int().min(1).max(MAX_CANTIDAD_COMPRA),
  medio: z.enum(["efectivo", "pos"]),
  referencia: TextoOpcional(60),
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
    return NextResponse.json({ error: "Revisa los datos del formulario (¿correo bien escrito?)." }, { status: 400 });
  }
  let rut = "";
  if (d.rut) {
    const n = normalizarRut(d.rut);
    if (!n) return NextResponse.json({ error: "El RUT del alumno no es válido (o déjalo vacío)." }, { status: 400 });
    rut = n;
  }

  const precio = await precioActual("presencial");
  const { data, error } = await db().rpc("registrar_venta_presencial", {
    p_compra_id: d.id, p_rut: rut, p_alumno_nombre: d.alumnoNombre, p_curso: d.curso,
    p_cantidad: d.cantidad, p_precio: precio, p_comprador_nombre: d.compradorNombre,
    p_email: rut ? d.email : "", p_telefono: d.telefono, p_medio: d.medio, p_referencia: d.referencia,
    p_staff: `${rol}${d.puesto ? `:${d.puesto}` : ""}`, p_ingresar: d.ingresar,
  });
  if (error) {
    console.error("registrar_venta_presencial", error);
    return NextResponse.json({ error: "No se pudo registrar la venta. Intenta de nuevo." }, { status: 500 });
  }
  const fila = (data as { resultado: string; compra_id: string; alumno_id: string | null }[])[0];

  let correo: "enviado" | "sin_correo" | "error" | "ya_registrada" | "retenido" = "sin_correo";
  if (fila.resultado === "duplicado") correo = "ya_registrada";
  else if (rut && d.email) {
    if ((await obtenerCompra(fila.compra_id))?.qr_retenido) correo = "retenido";
    else correo = (await enviarCorreoCompra(fila.compra_id)) ? "enviado" : "error";
  }

  const alumno = await resumenPorId(fila.alumno_id);
  return NextResponse.json({
    ok: true,
    duplicado: fila.resultado === "duplicado",
    monto: precio * d.cantidad,
    correo,
    alumno: alumno && { nombre: alumno.nombre, curso: alumno.curso, rut: alumno.rut },
  });
}
