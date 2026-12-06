import { db } from "@/lib/db";
import { exigirRol } from "@/lib/sesion";

export const dynamic = "force-dynamic";

/** Descarga un respaldo JSON completo de la base SQLite (solo directiva). */
export async function GET() {
  if (!(await exigirRol("admin"))) return new Response("No autorizado", { status: 401 });
  try {
    const respaldo = await db().exportarRespaldo();
    const fecha = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
    return new Response(JSON.stringify(respaldo, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="bingo-respaldo-${fecha}.json"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("admin/respaldo", error);
    return new Response("Error al generar el respaldo.", { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
