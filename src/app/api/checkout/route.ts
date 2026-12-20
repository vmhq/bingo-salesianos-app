import { NextResponse } from "next/server";
import { z } from "zod";
import { config } from "@/lib/config";
import { db, registrarEvento } from "@/lib/db";
import { crearPreferencia } from "@/lib/mercadopago";
import { normalizarRut } from "@/lib/rut";
import { esCursoValido } from "@/lib/cursos";
import { precioActual } from "@/lib/precio";
import { mensajeVenta } from "@/lib/periodo-venta";
import { ventaActual } from "@/lib/venta";
import { ipCliente, permitirPeticion, verificarCaptcha } from "@/lib/proteccion";

export const dynamic = "force-dynamic";

const UnaLinea = (min: number, max: number) =>
  z.string().transform((s) => s.replace(/[\r\n\t]+/g, " ").trim()).pipe(z.string().min(min).max(max));

const Esquema = z.object({
  rut: z.string().min(3).max(20),
  alumnoNombre: UnaLinea(3, 100),
  curso: z.string().trim().refine(esCursoValido, "Curso no válido"),
  compradorNombre: UnaLinea(3, 100),
  email: z.string().trim().toLowerCase().pipe(z.email()),
  telefono: z.string().trim().max(20).optional().default(""),
  cantidad: z.coerce.number().int().min(1),
  sitio: z.string().max(0).optional(), // honeypot anti-bots
  captcha: z.string().max(2048).optional(), // token de Cloudflare Turnstile (si está activado)
});

export async function POST(req: Request) {
  try {
    const { estado, periodo } = await ventaActual();
    const cerrada = mensajeVenta(estado, periodo, config.zonaHoraria);
    if (cerrada) return NextResponse.json({ error: cerrada }, { status: 403 });
  } catch (e) {
    // Sin poder leer las fechas no se vende: podría estar fuera del periodo
    console.error("ventaActual", e);
    return NextResponse.json({ error: "No pudimos crear la compra. Intenta nuevamente." }, { status: 500 });
  }

  let datos: z.infer<typeof Esquema>;
  try {
    datos = Esquema.parse(await req.json());
  } catch {
    return NextResponse.json({ error: "Revisa los datos del formulario." }, { status: 400 });
  }

  // Anti-bots: límite por IP y CAPTCHA (si está configurado)
  const ip = ipCliente(req);
  if (!(await permitirPeticion(`checkout:${ip}`, 15, 10))) {
    return NextResponse.json(
      { error: "Demasiados intentos de compra seguidos. Espera unos minutos e inténtalo de nuevo." },
      { status: 429, headers: { "Retry-After": "600" } },
    );
  }
  if (!(await verificarCaptcha(datos.captcha, ip))) {
    return NextResponse.json({ error: "No pudimos verificar que no eres un robot. Recarga la página e inténtalo de nuevo." }, { status: 400 });
  }

  const rut = normalizarRut(datos.rut);
  if (!rut) return NextResponse.json({ error: "El RUT del alumno no es válido." }, { status: 400 });
  if (datos.cantidad > config.maxPorCompra) {
    return NextResponse.json({ error: `Máximo ${config.maxPorCompra} entradas por compra.` }, { status: 400 });
  }
  // Límite adicional por RUT (frena enumeración de correos autorizados incluso desde múltiples IPs)
  if (!(await permitirPeticion(`checkout-rut:${rut}`, 5, 10))) {
    return NextResponse.json(
      { error: "Demasiados intentos seguidos para este RUT. Espera unos minutos e inténtalo de nuevo." },
      { status: 429, headers: { "Retry-After": "600" } },
    );
  }

  // Si el RUT ya tiene compras pagadas, solo se puede volver a comprar con un correo autorizado
  // (evita que un tercero pague 1 entrada con el RUT de otro alumno y reciba su QR).
  let autorizados: string[];
  try {
    autorizados = await db().correosAutorizadosPorRut(rut);
  } catch (errAlumno) {
    console.error("checkout correos", errAlumno);
    return NextResponse.json({ error: "No pudimos crear la compra. Intenta nuevamente." }, { status: 500 });
  }
  if (autorizados.length > 0 && !autorizados.includes(datos.email)) {
    // Alerta para /admin (una por RUT cada hora): puede ser la familia con otro correo o un tercero que
    // compró primero con este RUT y quedó como correo autorizado. Lo resuelve la directiva en la ficha.
    if (await permitirPeticion(`alerta:correo-rut:${rut}`, 1, 60)) {
      await registrarEvento("checkout", null, "correo_no_autorizado", { rut, email: datos.email, ip });
    }
    return NextResponse.json({
      // Sin pistas del correo registrado: ayudarían a un tercero a adivinarlo
      error: "Este RUT ya tiene entradas compradas con otro correo. " +
        "Usa ese mismo correo para comprar más, o escribe a la organización para autorizar uno nuevo.",
    }, { status: 409 });
  }

  const precio = await precioActual();

  let compraId: string;
  try {
    compraId = await db().crearCompra({
      rut,
      alumnoNombre: datos.alumnoNombre,
      curso: datos.curso,
      cantidad: datos.cantidad,
      precio,
      compradorNombre: datos.compradorNombre,
      email: datos.email,
      telefono: datos.telefono,
      max: 0, // sin tope de entradas
      reservaMin: config.reservaMin,
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes("AGOTADO")) {
      return NextResponse.json({ error: "No quedan suficientes entradas disponibles 😔" }, { status: 409 });
    }
    console.error("crear_compra", error);
    return NextResponse.json({ error: "No pudimos crear la compra. Intenta nuevamente." }, { status: 500 });
  }

  try {
    const pref = await crearPreferencia({
      compraId,
      cantidad: datos.cantidad,
      precio,
      compradorNombre: datos.compradorNombre,
      compradorEmail: datos.email,
      rut,
    });
    await db().guardarPreferenciaMP(compraId, pref.id);
    return NextResponse.json({ url: pref.init_point, compraId });
  } catch (e) {
    console.error("crearPreferencia", e);
    await db().marcarCompraExpirada(compraId);
    return NextResponse.json({ error: "Mercado Pago no respondió. Intenta en unos minutos." }, { status: 502 });
  }
}
