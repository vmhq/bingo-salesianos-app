import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { exigirRol, rolActual } from "@/lib/sesion";

export const dynamic = "force-dynamic";

/** Registra en la puerta la entrega de cartones y/o el ingreso de personas (acompañantes incluidos). */
export async function POST(req: Request) {
  if (!(await exigirRol("staff"))) return NextResponse.json({ error: "Sesión expirada" }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as {
    alumnoId?: string; cartones?: number; personas?: number; cantidad?: number; puesto?: string;
  };
  const cartones = Number(body.cartones ?? body.cantidad ?? 0);
  const personas = Number(body.personas ?? 0);
  if (!body.alumnoId || !Number.isInteger(cartones) || !Number.isInteger(personas) || cartones < 0 || personas < 0 || cartones + personas === 0) {
    return NextResponse.json({ error: "Indica cartones y/o personas a registrar" }, { status: 400 });
  }
  const rol = await rolActual();
  const { data, error } = await db().rpc("registrar_puerta", {
    p_alumno_id: body.alumnoId, p_cartones: cartones, p_personas: personas,
    p_staff: `${rol}${body.puesto ? `:${String(body.puesto).slice(0, 30)}` : ""}`,
  });
  if (error) {
    if (error.message?.includes("EXCEDE_CARTONES")) {
      return NextResponse.json({ error: "Supera los cartones pagados (¿ya los entregó otro puesto?)" }, { status: 409 });
    }
    if (error.message?.includes("EXCEDE_PERSONAS")) {
      return NextResponse.json({ error: "Supera las personas permitidas (2 por entrada online + 1 por entrada presencial). ¿Ya ingresaron por otra puerta?" }, { status: 409 });
    }
    console.error("registrar_puerta", error);
    return NextResponse.json({ error: "Error al registrar. Intenta de nuevo." }, { status: 500 });
  }
  const fila = (data as { pagadas: number; entregadas: number; ingresados: number; presenciales: number }[])[0];
  return NextResponse.json({ ok: true, ...fila });
}
