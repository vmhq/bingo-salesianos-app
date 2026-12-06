import { test } from "node:test";
import assert from "node:assert/strict";
import { cuerpoResend, mensajeCloudflare, type Mensaje } from "../src/lib/proveedores-correo.ts";

const base: Mensaje = {
  de: "Bingo <bingo@ejemplo.cl>",
  para: "familia@gmail.com",
  asunto: "Tu entrada",
  html: '<img src="cid:qr-entrada">',
  texto: "Tu QR",
  imagenes: [{ nombreArchivo: "entrada-qr.png", tipo: "image/png", contenidoBase64: "iVBOR", contentId: "qr-entrada" }],
};

test("Resend: QR incrustado con content_id y sin reply_to si no hay", () => {
  assert.deepEqual(cuerpoResend(base), {
    from: "Bingo <bingo@ejemplo.cl>",
    to: ["familia@gmail.com"],
    subject: "Tu entrada",
    html: '<img src="cid:qr-entrada">',
    text: "Tu QR",
    attachments: [{ filename: "entrada-qr.png", content: "iVBOR", content_id: "qr-entrada" }],
  });
});

test("Cloudflare: QR incrustado en bytes (no texto base64), con disposition inline y contentId", () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); // firma PNG
  const m = mensajeCloudflare({
    ...base,
    responderA: "centro@ejemplo.cl",
    imagenes: [{ nombreArchivo: "entrada-qr.png", tipo: "image/png", contenidoBase64: png.toString("base64"), contentId: "qr-entrada" }],
  });
  const { attachments, ...resto } = m;
  assert.deepEqual(resto, {
    from: "Bingo <bingo@ejemplo.cl>",
    to: "familia@gmail.com",
    replyTo: "centro@ejemplo.cl",
    subject: "Tu entrada",
    html: '<img src="cid:qr-entrada">',
    text: "Tu QR",
  });
  assert.equal(attachments!.length, 1);
  const { content, ...meta } = attachments![0];
  assert.deepEqual(meta, { filename: "entrada-qr.png", type: "image/png", disposition: "inline", contentId: "qr-entrada" });
  assert.ok(content instanceof Uint8Array);
  assert.deepEqual(Buffer.from(content), png);
});

test("Resend usa reply_to y Cloudflare omite adjuntos si no hay imágenes", () => {
  assert.equal(cuerpoResend({ ...base, responderA: "centro@ejemplo.cl" }).reply_to, "centro@ejemplo.cl");
  assert.equal("attachments" in mensajeCloudflare({ ...base, imagenes: [] }), false);
});
