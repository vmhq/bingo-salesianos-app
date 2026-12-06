import { NextResponse } from "next/server";
import { guardarPrecio, PRECIO_MAX, PRECIO_MIN, type TipoPrecio } from "@/lib/precio";
import { exigirRol } from "@/lib/sesion";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!(await exigirRol("admin"))) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const { precio, tipo = "online" } = (await req.json().catch(() => ({}))) as { precio?: unknown; tipo?: string };
  if (tipo !== "online" && tipo !== "presencial") return NextResponse.json({ error: "Tipo de precio inválido" }, { status: 400 });
  const n = Number(precio);
  if (!Number.isInteger(n) || n < PRECIO_MIN || n > PRECIO_MAX) {
    return NextResponse.json(
      { error: `El precio debe ser un número entero entre $${PRECIO_MIN.toLocaleString("es-CL")} y $${PRECIO_MAX.toLocaleString("es-CL")}.` },
      { status: 400 },
    );
  }
  await guardarPrecio(tipo as TipoPrecio, n, "admin");
  return NextResponse.json({ ok: true, tipo, precio: n });
}
