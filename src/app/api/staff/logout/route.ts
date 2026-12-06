import { NextResponse } from "next/server";
import { cerrarSesion, origenValido } from "@/lib/sesion";

export async function POST() {
  if (!(await origenValido())) return NextResponse.json({ error: "Origen no permitido" }, { status: 403 });
  await cerrarSesion();
  return NextResponse.json({ ok: true });
}
