import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { cerrarTodasLasSesiones, exigirRol, iniciarSesion } from "@/lib/sesion";

export const dynamic = "force-dynamic";

/** Cierra TODAS las sesiones abiertas (staff y admin). Quien lo pide queda con una sesión nueva. */
export async function POST() {
  if (!(await exigirRol("admin"))) return NextResponse.json({ error: "Sesión expirada" }, { status: 401 });
  const version = await cerrarTodasLasSesiones("admin");
  await iniciarSesion("admin", version);
  await db().from("eventos_pago").insert({ origen: "admin", payment_id: null, resultado: "admin_cerrar_sesiones", detalle: { version } });
  return NextResponse.json({ ok: true });
}
