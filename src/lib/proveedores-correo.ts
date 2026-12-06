// Módulo puro (sin server-only ni BD) para poder probarlo con node:test.
// Traduce un mensaje neutro al formato de cada proveedor de correo.

export type ImagenIncrustada = {
  nombreArchivo: string;
  tipo: string; // MIME, p. ej. "image/png"
  contenidoBase64: string;
  /** Se referencia en el HTML como <img src="cid:..."> */
  contentId: string;
};

export type Mensaje = {
  de: string;
  para: string;
  responderA?: string;
  asunto: string;
  html: string;
  texto: string;
  imagenes?: ImagenIncrustada[];
};

/** Cuerpo JSON para POST https://api.resend.com/emails */
export function cuerpoResend(m: Mensaje) {
  return {
    from: m.de,
    to: [m.para],
    ...(m.responderA ? { reply_to: m.responderA } : {}),
    subject: m.asunto,
    html: m.html,
    text: m.texto,
    ...(m.imagenes?.length
      ? { attachments: m.imagenes.map((i) => ({ filename: i.nombreArchivo, content: i.contenidoBase64, content_id: i.contentId })) }
      : {}),
  };
}

/** Base64 -> bytes (atob existe en Node 22 y en Workers). */
function bytesDesdeBase64(b64: string): Uint8Array {
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

/**
 * Mensaje para env.EMAIL.send() (binding send_email de Cloudflare Email Service).
 * El adjunto va en BYTES: aunque la documentación dice que acepta texto base64, en producción
 * Cloudflare lo envía literal (el PNG llega como texto y Gmail no muestra el QR).
 */
export function mensajeCloudflare(m: Mensaje) {
  return {
    from: m.de,
    to: m.para,
    ...(m.responderA ? { replyTo: m.responderA } : {}),
    subject: m.asunto,
    html: m.html,
    text: m.texto,
    ...(m.imagenes?.length
      ? {
          attachments: m.imagenes.map((i) => ({
            filename: i.nombreArchivo,
            content: bytesDesdeBase64(i.contenidoBase64),
            type: i.tipo,
            disposition: "inline" as const,
            contentId: i.contentId,
          })),
        }
      : {}),
  };
}
