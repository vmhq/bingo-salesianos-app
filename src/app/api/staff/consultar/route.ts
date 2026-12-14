import { NextResponse } from "next/server";
import { nombreOperador } from "@/lib/operador";
import { resumenPorRut, resumenPorToken, type ResumenAlumno } from "@/lib/db";
import { normalizarRut } from "@/lib/rut";
import { exigirRol } from "@/lib/sesion";

export const dynamic = "force-dynamic";

/** Extrae el token desde la URL del QR (…/entrada/<token>) o el texto directo */
function extraerToken(codigo: string): string {
  const m = codigo.match(/([a-f0-9]{32})\s*$/i);
  return m ? m[1].toLowerCase() : "";
}

function publico(a: ResumenAlumno) {
  const personas = a.pagadas * 2 + a.presenciales;
  return {
    id: a.id, rut: a.rut, nombre: a.nombre, curso: a.curso, presenciales: a.presenciales,
    pagadas: a.pagadas, entregadas: a.entregadas, pendientes: Math.max(0, a.pagadas - a.entregadas),
    personas, ingresados: a.ingresados, personasPendientes: Math.max(0, personas - a.ingresados),
  };
}

export async function POST(req: Request) {
  if (!(await exigirRol("staff"))) return NextResponse.json({ error: "Sesión expirada" }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { codigo?: unknown; rut?: unknown; puesto?: unknown };
  const codigo = typeof body.codigo === "string" ? body.codigo : "";
  const rut = typeof body.rut === "string" ? body.rut : "";

  let alumno: ResumenAlumno | null = null;
  if (codigo) {
    if (!nombreOperador(body.puesto)) return NextResponse.json({ error: "Escribe al menos 3 letras de tu nombre para escanear" }, { status: 400 });
    const token = extraerToken(codigo);
    if (!token) return NextResponse.json({ estado: "invalido", mensaje: "QR no reconocido" });
    alumno = await resumenPorToken(token);
  } else if (rut) {
    const r = normalizarRut(rut);
    if (!r) return NextResponse.json({ estado: "invalido", mensaje: "RUT no válido" });
    alumno = await resumenPorRut(r);
  }

  if (!alumno) return NextResponse.json({ estado: "no_encontrado", mensaje: "No existe en el sistema" });
  if (alumno.pagadas < 1 && alumno.presenciales < 1) {
    return NextResponse.json({ estado: "sin_pago", mensaje: "Sin entradas pagadas", alumno: publico(alumno) });
  }

  const p = publico(alumno);
  if (p.pendientes > 0) return NextResponse.json({ estado: "ok", mensaje: "Pagado", alumno: p });
  if (p.personasPendientes > 0) {
    return NextResponse.json({ estado: "acompanante", mensaje: "Cartones ya entregados: solo ingreso de acompañantes", alumno: p });
  }
  return NextResponse.json({ estado: "completo", mensaje: "Ya entregó todos los cartones e ingresaron todas las personas", alumno: p });
}
