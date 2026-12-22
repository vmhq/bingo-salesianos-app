import "server-only";
import QRCode from "qrcode";
import { createHash } from "node:crypto";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { config } from "./config";
import { contar } from "./plural";
import { formatearRut } from "./rut";
import { db, type ResumenAlumno, type TipoEntrada } from "./db";
import { cuerpoResend, mensajeCloudflare, type Mensaje } from "./proveedores-correo";

export function urlEntrada(token: string) {
  return `${config.baseUrl}/entrada/${token}`;
}

export async function qrPng(token: string): Promise<Buffer> {
  return QRCode.toBuffer(urlEntrada(token), { type: "png", width: 480, margin: 2, errorCorrectionLevel: "M" });
}

function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** Envía el correo con el QR. `idempotencia` evita duplicados si se reintenta. */
export async function enviarCorreoEntrada(opts: {
  para: string;
  compradorNombre: string;
  alumno: ResumenAlumno;
  cantidadCompra: number;
  tipo?: TipoEntrada;
  idempotencia: string;
  /** true = reenvío del QR nuevo tras regenerarlo (sin datos de una compra puntual) */
  actualizado?: boolean;
}) {
  const { alumno } = opts;
  const actualizado = !!opts.actualizado;
  const link = urlEntrada(alumno.qr_token);
  const png = await qrPng(alumno.qr_token);
  const ev = config.evento;

  const logo = `${config.baseUrl}/logo-salesianos-160.png`;
  const personas = alumno.pagadas * 2 + alumno.presenciales;
  const html = `<!doctype html><html><head><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"></head>
<body style="margin:0;background:#fafafa;font-family:Geist,-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,Helvetica,sans-serif;color:#171717">
<div style="max-width:520px;margin:0 auto;padding:24px 16px">
  <div style="text-align:center;margin:0 0 16px">
    <img src="${logo}" width="48" height="60" alt="Salesianos Alameda" style="display:inline-block"/>
  </div>
  <div style="background:#ffffff;border:1px solid #ebebeb;border-radius:12px;padding:28px;text-align:center">
    <h1 style="margin:0 0 6px;font-size:26px;font-weight:600;letter-spacing:-1px">${esc(ev.nombre)}</h1>
    <p style="margin:0 0 20px;color:#666666">${actualizado
      ? "Este es tu QR actualizado. <strong>El QR anterior ya no sirve.</strong>"
      : opts.cantidadCompra <= 0
        ? "Aquí tienes tu código QR de entrada."
        : `¡Gracias${opts.compradorNombre ? ` ${esc(opts.compradorNombre)}` : ""}! Tu pago fue confirmado.`}</p>
    <img src="cid:qr-entrada" width="240" height="240" alt="Código QR de entrada" style="display:block;margin:0 auto 16px;border:1px solid #ebebeb;border-radius:8px;padding:8px;background:#ffffff"/>
    <p style="margin:0 0 2px;font-size:18px;font-weight:600">${esc(alumno.nombre)}</p>
    <p style="margin:0 0 18px;color:#666666">${esc(alumno.curso)} · RUT ${esc(formatearRut(alumno.rut))}</p>
    <table role="presentation" width="100%" style="border-collapse:collapse;margin:0 0 18px;text-align:left;font-size:14px">
      ${actualizado || opts.cantidadCompra <= 0 ? "" : `<tr><td style="padding:10px 0;border-top:1px solid #ebebeb;color:#666666">Esta compra</td>
          <td style="padding:10px 0;border-top:1px solid #ebebeb;text-align:right;font-weight:600">${opts.tipo === "ingreso" ? `${contar(opts.cantidadCompra, "entrada presencial", "entradas presenciales")} · sin cartón` : contar(opts.cantidadCompra, "entrada con cartón", "entradas con cartón")}</td></tr>`}
      ${alumno.pagadas > 0 ? `<tr><td style="padding:10px 0;border-top:1px solid #ebebeb;color:#666666">Cartones</td><td style="padding:10px 0;border-top:1px solid #ebebeb;text-align:right;font-weight:600">${alumno.pagadas} (1 cartón para 2 personas)</td></tr>` : ""}
      ${alumno.presenciales > 0 ? `<tr><td style="padding:10px 0;border-top:1px solid #ebebeb;color:#666666">Entradas presenciales</td><td style="padding:10px 0;border-top:1px solid #ebebeb;text-align:right;font-weight:600">${alumno.presenciales} (1 persona c/u)</td></tr>` : ""}
      <tr><td style="padding:10px 0;border-top:1px solid #ebebeb;border-bottom:1px solid #ebebeb;color:#666666">Pueden ingresar</td>
          <td style="padding:10px 0;border-top:1px solid #ebebeb;border-bottom:1px solid #ebebeb;text-align:right;font-weight:700">${contar(personas, "persona", "personas")}</td></tr>
    </table>
    ${ev.fecha ? `<p style="margin:0 0 4px">📅 ${esc(ev.fecha)}</p>` : ""}
    ${ev.lugar ? `<p style="margin:0 0 16px">📍 ${esc(ev.lugar)}</p>` : ""}
    <p style="margin:0 0 20px;font-size:14px;color:#4d4d4d">Muestra este QR en la entrada para ingresar${alumno.pagadas > 0 ? " y retirar tus cartones" : ""}.<br/>Es el mismo QR para todas las entradas de este RUT.<br/>Si tu acompañante llega después, puede ingresar con este mismo QR.</p>
    <a href="${link}" style="display:inline-block;background:#171717;color:#ffffff;text-decoration:none;padding:13px 26px;border-radius:999px;font-weight:600">Ver mi entrada</a>
  </div>
  <p style="font-size:12px;color:#8a8a8a;text-align:center;margin:16px 0 4px">No compartas este QR: quien lo presente podrá ingresar${alumno.pagadas > 0 ? " y retirar los cartones" : ""}.</p>
  <p style="font-size:13px;color:#666666;text-align:center;margin:0"><strong style="color:#171717">Centro de Padres y Madres de Salesianos Alameda</strong></p>
</div></body></html>`;

  const asunto = `${actualizado ? "Tu QR actualizado" : "Tu entrada"} para ${ev.nombre} – ${alumno.nombre}`.replace(/[\r\n\t]+/g, " ").trim();
  // Un nuevo QR debe poder enviarse incluso para la misma compra. Evitar incluir
  // el token de acceso en la clave que se guarda, se registra o se envía al proveedor.
  const clave = createHash("sha256").update(`${opts.idempotencia}:${alumno.qr_token}`).digest("hex");
  await enviarUnaVez(`qr-${clave}`, {
    de: config.emailFrom(),
    para: opts.para,
    responderA: config.emailReplyTo() || undefined,
    asunto,
    html,
    texto: `${actualizado ? "Tu QR actualizado." : opts.cantidadCompra <= 0 ? "Tu código QR de entrada." : "Pago confirmado."} Alumno: ${alumno.nombre} (${formatearRut(alumno.rut)}). Entradas con cartón: ${alumno.pagadas}. Personas que pueden ingresar: ${alumno.pagadas * 2 + alumno.presenciales}. Tu QR: ${link}`,
    imagenes: [{ nombreArchivo: "entrada-qr.png", tipo: "image/png", contenidoBase64: png.toString("base64"), contentId: "qr-entrada" }],
  });
}

/** Otro proceso está enviando este mismo correo ahora: no es un fallo, no hay que reintentar. */
export class EnvioEnCurso extends Error {
  constructor(clave: string) {
    super(`El correo ${clave} ya se está enviando`);
    this.name = "EnvioEnCurso";
  }
}

/**
 * Envía el correo una sola vez por clave: la reserva en la BD (reservar_correo) reemplaza la
 * Idempotency-Key de Resend, que Cloudflare no tiene. Si la BD falla, se envía igual (falla abierto):
 * es preferible un correo repetido a uno que no llega.
 */
async function enviarUnaVez(clave: string, mensaje: Mensaje) {
  let reserva: "reservado" | "enviado" | "en_curso" | null = null;
  try {
    reserva = await db().reservarCorreo(clave);
  } catch (error) {
    console.error("reservar_correo", clave, error);
  }
  if (reserva === "enviado") return;
  if (reserva === "en_curso") throw new EnvioEnCurso(clave);
  const reservado = reserva === "reservado";

  try {
    const proveedor = await entregar(mensaje, clave);
    if (reservado) await terminar(clave, true, proveedor);
  } catch (e) {
    if (reservado) await terminar(clave, false);
    throw e;
  }
}

async function terminar(clave: string, ok: boolean, proveedor?: string) {
  try {
    await db().terminarCorreo(clave, ok, proveedor ?? null);
  } catch (error) {
    console.error("terminar_correo", clave, error);
  }
}

/** Cloudflare Email Service si está disponible; si falla (cuota diaria, beta, dominio), Resend de respaldo. */
async function entregar(mensaje: Mensaje, clave: string): Promise<"cloudflare" | "resend"> {
  const cf = config.emailProveedor() === "resend" ? null : bindingCorreo();
  if (cf) {
    try {
      await cf.send(mensajeCloudflare(mensaje));
      return "cloudflare";
    } catch (e) {
      const detalle = `${(e as { code?: string }).code || ""} ${e instanceof Error ? e.message : String(e)}`.trim();
      if (!config.resendKey()) throw new Error(`Cloudflare Email: ${detalle}`.slice(0, 400));
      console.warn("Cloudflare Email falló; se usa Resend", clave, detalle);
    }
  }
  await enviarResend(mensaje, clave);
  return "resend";
}

async function enviarResend(mensaje: Mensaje, clave: string) {
  const key = config.resendKey();
  if (!key) throw new Error("No hay proveedor de correo: falta RESEND_API_KEY (y no hay binding EMAIL de Cloudflare)");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": clave },
    body: JSON.stringify(cuerpoResend(mensaje)),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    const texto = await res.text().catch(() => "");
    throw new Error(`Resend ${res.status}: ${texto.slice(0, 300)}`);
  }
}

type BindingCorreo = { send(mensaje: ReturnType<typeof mensajeCloudflare>): Promise<{ messageId: string }> };

/** Binding send_email "EMAIL" de wrangler.jsonc. En `next dev` (fuera de Cloudflare) no existe. */
function bindingCorreo(): BindingCorreo | null {
  try {
    const env = getCloudflareContext().env as { EMAIL?: BindingCorreo };
    return env.EMAIL ?? null;
  } catch {
    return null;
  }
}
