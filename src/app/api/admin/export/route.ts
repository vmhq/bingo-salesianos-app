import { db, type ResumenAlumno } from "@/lib/db";
import { formatearRut } from "@/lib/rut";
import { exigirRol } from "@/lib/sesion";
import { celdaCsv } from "@/lib/csv";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await exigirRol("admin"))) return new Response("No autorizado", { status: 401 });

  let filas: ResumenAlumno[];
  try {
    filas = await db().listarPagadosParaExportar();
  } catch (error) {
    console.error("admin/export", error);
    return new Response("Error al exportar los datos.", { status: 500, headers: { "Cache-Control": "no-store" } });
  }

  const encabezado = ["RUT", "Alumno", "Curso", "Entradas online (carton)", "Cartones entregados", "Cartones pendientes", "Entradas presenciales", "Personas permitidas", "Personas ingresadas", "Correos", "Codigo QR (ultimos 6)"];
  const lineas = filas.map((a) =>
    [formatearRut(a.rut), a.nombre, a.curso, a.pagadas, a.entregadas, a.pagadas - a.entregadas, a.presenciales, a.pagadas * 2 + a.presenciales, a.ingresados, a.emails, a.qr_token.slice(-6)]
      .map(celdaCsv).join(";"),
  );
  const contenido = "﻿" + [encabezado.join(";"), ...lineas].join("\n");
  const fecha = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
  return new Response(contenido, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="bingo-pagados-${fecha}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
