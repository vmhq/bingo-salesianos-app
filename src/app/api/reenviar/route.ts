import { after, NextResponse } from "next/server";
import { z } from "zod";
import { datosReenvio } from "@/lib/correo";
import { db, resumenPorRut, type TipoEntrada } from "@/lib/db";
import { enviarCorreoEntrada } from "@/lib/email";
import { normalizarRut } from "@/lib/rut";
import { ipCliente, permitirPeticion, verificarCaptcha } from "@/lib/proteccion";

export const dynamic = "force-dynamic";

const Esquema = z.object({
  rut: z.string().max(20),
  email: z.string().trim().toLowerCase().pipe(z.email()),
  captcha: z.string().max(2048).optional(), // token de Cloudflare Turnstile (si está activado)
});
const RESPUESTA = { ok: true, mensaje: "Si los datos coinciden con una compra pagada, te enviamos el QR a ese correo 📩" };

export async function POST(req: Request) {
  let datos: z.infer<typeof Esquema>;
  try {
    datos = Esquema.parse(await req.json());
  } catch {
    return NextResponse.json({ error: "Revisa el RUT y el correo." }, { status: 400 });
  }
  const ip = ipCliente(req);
  if (!(await permitirPeticion(`reenviar:${ip}`, 5, 15))) {
    return NextResponse.json({ error: "Demasiadas solicitudes. Espera unos minutos e inténtalo de nuevo." }, { status: 429 });
  }
  if (!(await verificarCaptcha(datos.captcha, ip))) {
    return NextResponse.json({ error: "No pudimos verificar que no eres un robot. Recarga la página e inténtalo de nuevo." }, { status: 400 });
  }
  const rut = normalizarRut(datos.rut);
  if (!rut) return NextResponse.json({ error: "El RUT no es válido." }, { status: 400 });

  // El chequeo en BD y el envío del correo corren después de responder (after -> waitUntil en Cloudflare):
  // evita diferencias de tiempo entre un RUT+correo válido y uno inválido (canal lateral de tiempo).
  after(async () => {
    try {
      const alumno = await resumenPorRut(rut);
      if (!alumno || (alumno.pagadas < 1 && alumno.presenciales < 1)) return;

      // Solo se reenvía a correos autorizados para el RUT (no a compras con el QR retenido)
      const { data: autorizado } = await db()
        .from("correos_autorizados").select("email").eq("alumno_id", alumno.id).eq("email", datos.email).maybeSingle();
      if (!autorizado) return;

      // Si el correo hizo una compra propia, incluimos su detalle; si fue autorizado en /admin sin compra propia,
      // igual se reenvía el QR vigente del alumno (ver datosReenvio).
      const { data: compras } = await db()
        .from("compras").select("id, comprador_nombre, cantidad, tipo_entrada")
        .eq("alumno_id", alumno.id).eq("estado", "pagado").eq("comprador_email", datos.email).eq("qr_retenido", false)
        .order("pagado_at", { ascending: false }).limit(1);
      const compra = compras?.[0] as { comprador_nombre: string; cantidad: number; tipo_entrada: TipoEntrada } | undefined;
      const detalle = datosReenvio(compra);

      // Clave por hora: evita spam, pero permite volver a pedirlo más tarde
      const hora = new Date().toISOString().slice(0, 13);
      await enviarCorreoEntrada({
        para: datos.email,
        compradorNombre: detalle.compradorNombre,
        alumno,
        cantidadCompra: detalle.cantidadCompra,
        tipo: detalle.tipo,
        idempotencia: `reenvio-${alumno.id}-${datos.email}-${hora}`,
      });
    } catch (e) {
      console.error("reenviar", e);
    }
  });
  return NextResponse.json(RESPUESTA);
}
