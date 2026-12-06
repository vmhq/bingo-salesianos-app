import { NextResponse } from "next/server";
import { config } from "@/lib/config";
import { db, registrarEvento } from "@/lib/db";
import { igualSeguro } from "@/lib/firma";
import { iniciarSesion } from "@/lib/sesion";
import { captchaActivo, ipCliente, permitirPeticion, verificarCaptcha } from "@/lib/proteccion";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const { password, captcha } = (await req.json().catch(() => ({}))) as { password?: unknown; captcha?: unknown };
  if (typeof password !== "string" || password.length > 256) {
    return NextResponse.json({ error: "Contraseña inválida" }, { status: 400 });
  }
  const p = password;
  const ip = ipCliente(req);

  // CAPTCHA (si está configurado): se revisa antes de contar el intento, así un bot no bloquea la IP
  if (!(await verificarCaptcha(typeof captcha === "string" ? captcha : undefined, ip))) {
    return NextResponse.json({ error: "No pudimos verificar que no eres un robot. Recarga la página e inténtalo de nuevo." }, { status: 400 });
  }

  // Límite de intentos: se registra el intento ANTES de revisar la contraseña (atómico en la BD).
  // Si Turnstile está activo (cada intento ya pasó verificación humana), se amplía el tope global
  // para evitar que un atacante bloquee el acceso de todo el staff el día del evento.
  const maxGlobal = captchaActivo() ? 500 : 100;
  let permiso: "ok" | "bloqueado_ip" | "bloqueado_global";
  try {
    permiso = await db().intentoLogin(ip, 10, maxGlobal);
  } catch (error) {
    console.error("intento_login", error);
    return NextResponse.json({ error: "No se pudo verificar. Intenta de nuevo." }, { status: 503 });
  }
  if (permiso !== "ok") {
    if (permiso === "bloqueado_global" && (await permitirPeticion("alerta:login_global", 1, 15))) {
      await registrarEvento("login", null, "login_rafaga_global", { ip, max_global: maxGlobal });
    }
    return NextResponse.json(
      { error: "Demasiados intentos fallidos. Espera 15 minutos e inténtalo de nuevo." },
      { status: 429, headers: { "Retry-After": "900" } },
    );
  }

  // pequeña demora extra contra fuerza bruta
  await new Promise((r) => setTimeout(r, 400));
  const rol = p && igualSeguro(p, config.adminPassword()) ? "admin"
    : p && igualSeguro(p, config.staffPassword()) ? "staff" : null;
  if (!rol) return NextResponse.json({ error: "Contraseña incorrecta" }, { status: 401 });

  await db().loginExitoso(ip);
  await iniciarSesion(rol);
  return NextResponse.json({ ok: true, rol });
}
