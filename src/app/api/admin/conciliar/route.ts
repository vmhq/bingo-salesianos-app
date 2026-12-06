import { NextResponse } from "next/server";
import { conciliarTodo } from "@/lib/pagos";
import { exigirRol } from "@/lib/sesion";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST() {
  if (!(await exigirRol("admin"))) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  return NextResponse.json(await conciliarTodo());
}
