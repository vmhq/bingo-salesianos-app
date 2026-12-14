import { NextResponse } from "next/server";
import { nombreOperador } from "@/lib/operador";
import { db } from "@/lib/db";
import { rolActual } from "@/lib/sesion";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Registra en la puerta la entrega de cartones y/o el ingreso de personas (acompañantes incluidos). */
export async function POST(req: Request) {
  const rol = await rolActual();
  if (!rol) return NextResponse.json({ error: "Sesión expirada" }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as {
    operacionId?: unknown; alumnoId?: unknown; cartones?: unknown; personas?: unknown; cantidad?: unknown; puesto?: unknown;
  };
  if (typeof body?.operacionId !== "string" || !UUID.test(body.operacionId)) {
    return NextResponse.json({ error: "Falta el identificador del registro. Recarga el escáner." }, { status: 400 });
  }
  const alumnoId = typeof body.alumnoId === "string" ? body.alumnoId : "";
  const cartones = Number(body.cartones ?? body.cantidad ?? 0);
  const personas = Number(body.personas ?? 0);
  if (!UUID.test(alumnoId) || !Number.isInteger(cartones) || !Number.isInteger(personas) || cartones < 0 || personas < 0 || cartones + personas === 0) {
    return NextResponse.json({ error: "Indica cartones y/o personas a registrar" }, { status: 400 });
  }
  const puesto = nombreOperador(body.puesto);
  if (!puesto) return NextResponse.json({ error: "Escribe al menos 3 letras de tu nombre para registrar el ingreso" }, { status: 400 });
  try {
    const fila = await db().registrarPuerta(alumnoId, cartones, personas, `${rol}:${puesto}`, body.operacionId);
    return NextResponse.json({ ok: true, ...fila });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes("OPERACION_DISTINTA")) {
      return NextResponse.json({ error: "Ya se registró otra cantidad. Vuelve a consultar el saldo." }, { status: 409 });
    }
    if (msg.includes("EXCEDE_CARTONES")) {
      return NextResponse.json({ error: "Supera los cartones pagados (¿ya los entregó otro puesto?)" }, { status: 409 });
    }
    if (msg.includes("EXCEDE_PERSONAS")) {
      return NextResponse.json({ error: "Supera las personas permitidas (2 por entrada online + 1 por entrada presencial). ¿Ya ingresaron por otra puerta?" }, { status: 409 });
    }
    console.error("registrar_puerta", error);
    return NextResponse.json({ error: "Error al registrar. Intenta de nuevo." }, { status: 500 });
  }
}
