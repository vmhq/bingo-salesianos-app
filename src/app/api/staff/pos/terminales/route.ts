import { NextResponse } from "next/server";
import { z } from "zod";
import { registrarEvento } from "@/lib/db";
import { cambiarModoTerminal, listarTerminales } from "@/lib/point";
import { rolActual } from "@/lib/sesion";

export const dynamic = "force-dynamic";

const EsquemaModo = z.object({
  id: z.string().trim().min(5).max(100),
  modo: z.enum(["PDV", "STANDALONE"]),
});

export async function GET() {
  if (!(await rolActual())) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  try {
    return NextResponse.json({ terminales: await listarTerminales() }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("listarTerminales", e);
    return NextResponse.json(
      { error: "No se pudieron consultar los POS en Mercado Pago. Intenta nuevamente." },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}

export async function POST(req: Request) {
  const rol = await rolActual();
  if (!rol) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const parsed = EsquemaModo.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Datos inválidos" }, { status: 400 });
  const { id, modo } = parsed.data;
  try {
    await cambiarModoTerminal(id, modo);
    await registrarEvento("pos_terminal", null, `pos_modo_${modo.toLowerCase()}`, { terminal: id, modo, rol });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("cambiarModoTerminal", id, modo, e);
    return NextResponse.json({ error: "No se pudo cambiar el modo del POS en Mercado Pago." }, { status: 502 });
  }
}
