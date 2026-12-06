import { NextResponse } from "next/server";
import { config } from "@/lib/config";
import { igualSeguro } from "@/lib/firma";
import { conciliarTodo } from "@/lib/pagos";
import { modoPorParametro } from "@/lib/conciliacion";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  const secret = config.cronSecret();
  const auth = req.headers.get("authorization") || "";
  if (!secret || !igualSeguro(auth, `Bearer ${secret}`)) {
    return NextResponse.json({ error: "no autorizado" }, { status: 401 });
  }
  // ?modo=rapido lo pide el Cron Trigger de cada 10 minutos; sin parámetro, el completo (diario y Vercel)
  const modo = modoPorParametro(new URL(req.url).searchParams.get("modo"));
  return NextResponse.json(await conciliarTodo(modo));
}
