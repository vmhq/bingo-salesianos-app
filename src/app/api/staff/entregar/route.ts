import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { rolActual } from "@/lib/sesion";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Registra en la puerta la entrega de cartones y/o el ingreso de personas (acompañantes incluidos). */
export async function POST(req: Request) {
  const rol = await rolActual();
  if (!rol) return NextResponse.json({ error: "Sesión expirada" }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as {
    alumnoId?: unknown; cartones?: unknown; personas?: unknown; cantidad?: unknown; puesto?: unknown;
  };
  const alumnoId = typeof body.alumnoId === "string" ? body.alumnoId : "";
  const cartones = Number(body.cartones ?? body.cantidad ?? 0);
  const personas = Number(body.personas ?? 0);
  if (!UUID.test(alumnoId) || !Number.isInteger(cartones) || !Number.isInteger(personas) || cartones < 0 || personas < 0 || cartones + personas === 0) {
    return NextResponse.json({ error: "Indica cartones y/o personas a registrar" }, { status: 400 });
  }
  const puesto = typeof body.puesto === "string" ? body.puesto.replace(/[\r\n\t]+/g, " ").trim().slice(0, 30) : "";
  const { data, error } = await db().rpc("registrar_puerta", {
    p_alumno_id: alumnoId, p_cartones: cartones, p_personas: personas,
    p_staff: `${rol}${puesto ? `:${puesto}` : ""}`,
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
