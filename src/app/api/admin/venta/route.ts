import { NextResponse } from "next/server";
import { z } from "zod";
import { config } from "@/lib/config";
import { db } from "@/lib/db";
import { errorPeriodo, estadoVenta, localAUtc } from "@/lib/periodo-venta";
import { exigirRol } from "@/lib/sesion";
import { guardarPeriodoVenta } from "@/lib/venta";

export const dynamic = "force-dynamic";

const Esquema = z.object({ inicio: z.string().max(16), termino: z.string().max(16) });

/** Guarda el periodo de venta online. Una fecha vacía significa "sin límite" por ese lado. */
export async function POST(req: Request) {
  if (!(await exigirRol("admin"))) return NextResponse.json({ error: "Sesión expirada" }, { status: 401 });
  const d = Esquema.safeParse(await req.json().catch(() => null));
  if (!d.success) return NextResponse.json({ error: "Datos inválidos" }, { status: 400 });

  const zona = config.zonaHoraria;
  const inicio = d.data.inicio ? localAUtc(d.data.inicio, zona) : null;
  const termino = d.data.termino ? localAUtc(d.data.termino, zona) : null;
  if ((d.data.inicio && !inicio) || (d.data.termino && !termino)) {
    return NextResponse.json({ error: "Revisa las fechas: alguna no es válida." }, { status: 400 });
  }
  const periodo = { inicio, termino };
  const error = errorPeriodo(periodo);
  if (error) return NextResponse.json({ error }, { status: 400 });

  await guardarPeriodoVenta(periodo, "admin");
  await db().from("eventos_pago").insert({ origen: "admin", payment_id: null, resultado: "admin_periodo_venta", detalle: periodo });
  return NextResponse.json({ ok: true, estado: estadoVenta(config.ventasAbiertas, periodo) });
}
