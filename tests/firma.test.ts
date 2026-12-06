import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { firmarSesion, igualSeguro, validarFirmaMP, verificarSesion } from "../src/lib/firma.ts";

const secret = "secreto-de-prueba";
function firmar(id: string, req: string, ts: string) {
  return createHmac("sha256", secret).update(`id:${id};request-id:${req};ts:${ts};`).digest("hex");
}

test("acepta firma válida de Mercado Pago", () => {
  const v1 = firmar("123456", "req-1", "1704908010");
  assert.equal(validarFirmaMP({ xSignature: `ts=1704908010,v1=${v1}`, xRequestId: "req-1", dataId: "123456", secret }), true);
});

test("rechaza firma alterada o ausente", () => {
  const v1 = firmar("123456", "req-1", "1704908010");
  assert.equal(validarFirmaMP({ xSignature: `ts=1704908010,v1=${v1}`, xRequestId: "req-1", dataId: "999", secret }), false);
  assert.equal(validarFirmaMP({ xSignature: null, xRequestId: "req-1", dataId: "123456", secret }), false);
  assert.equal(validarFirmaMP({ xSignature: "basura", xRequestId: "req-1", dataId: "123456", secret }), false);
});

test("sesiones firmadas", () => {
  const ahora = 1_000_000;
  const c = firmarSesion("staff", 3, ahora + 60, secret);
  assert.deepEqual(verificarSesion(c, secret, ahora), { rol: "staff", version: 3 });
  assert.equal(verificarSesion(c, secret, ahora + 120), null);
  assert.equal(verificarSesion(c.replace("staff", "admin"), secret, ahora), null);
  assert.equal(verificarSesion(c.replace("staff.3.", "staff.4."), secret, ahora), null);
  assert.equal(verificarSesion(c, "otro", ahora), null);
});

test("rechaza cookies del formato anterior o mal formadas", () => {
  assert.equal(verificarSesion("staff.1000060.abc", secret, 1_000_000), null);
  assert.equal(verificarSesion("", secret), null);
  assert.equal(verificarSesion(undefined, secret), null);
});

test("comparación segura", () => {
  assert.equal(igualSeguro("abc", "abc"), true);
  assert.equal(igualSeguro("abc", "abd"), false);
});

test("acepta firma de order con data.id en mayúsculas (como el SDK oficial)", () => {
  const id = "ORD01JQ4S4KY8HWQ6NA5PXB65B3D3";
  const v1 = firmar(id, "req-2", "1742505638683");
  assert.equal(validarFirmaMP({ xSignature: `ts=1742505638683,v1=${v1}`, xRequestId: "req-2", dataId: id, secret }), true);
});

test("acepta firma calculada con data.id en minúsculas", () => {
  const id = "ORD01JQ4S4KY8HWQ6NA5PXB65B3D3";
  const v1 = firmar(id.toLowerCase(), "req-3", "1742505638683");
  assert.equal(validarFirmaMP({ xSignature: `ts=1742505638683,v1=${v1}`, xRequestId: "req-3", dataId: id, secret }), true);
});

test("rechaza firmas auténticas pero demasiado antiguas", () => {
  const ts = "1704908010";
  const v1 = firmar("123456", "req-1", ts);
  const base = { xSignature: `ts=${ts},v1=${v1}`, xRequestId: "req-1", dataId: "123456", secret, toleranciaSeg: 86400 };
  assert.equal(validarFirmaMP({ ...base, ahoraSeg: 1704908010 + 3600 }), true);
  assert.equal(validarFirmaMP({ ...base, ahoraSeg: 1704908010 + 2 * 86400 }), false);
  // ts en milisegundos
  const tsMs = "1704908010000";
  const v1ms = firmar("123456", "req-1", tsMs);
  assert.equal(validarFirmaMP({ ...base, xSignature: `ts=${tsMs},v1=${v1ms}`, ahoraSeg: 1704908010 + 60 }), true);
});
