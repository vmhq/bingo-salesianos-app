import { NextResponse } from "next/server";
import { cambiarModoTerminal, listarTerminales } from "@/lib/point";
import { exigirRol } from "@/lib/sesion";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await exigirRol("staff"))) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  try {
    return NextResponse.json({ terminales: await listarTerminales() });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message.slice(0, 300) : "Error" }, { status: 502 });
  }
}

export async function POST(req: Request) {
  if (!(await exigirRol("staff"))) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const { id, modo } = (await req.json().catch(() => ({}))) as { id?: string; modo?: string };
  if (!id || (modo !== "PDV" && modo !== "STANDALONE")) return NextResponse.json({ error: "Datos inválidos" }, { status: 400 });
  try {
    await cambiarModoTerminal(id, modo);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message.slice(0, 300) : "Error" }, { status: 502 });
  }
}
