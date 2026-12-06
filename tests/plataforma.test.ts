import { test } from "node:test";
import assert from "node:assert/strict";
import { enCloudflareWorkers, ipDesdeCabeceras } from "../src/lib/plataforma.ts";

const cab = (h: Record<string, string>) => new Headers(h);

test("en Cloudflare usa solo cf-connecting-ip e ignora un x-real-ip falso", () => {
  const h = cab({ "cf-connecting-ip": "200.1.2.3", "x-real-ip": "1.1.1.1", "x-forwarded-for": "9.9.9.9" });
  assert.equal(ipDesdeCabeceras(h, true), "200.1.2.3");
  assert.equal(ipDesdeCabeceras(cab({ "x-real-ip": "1.1.1.1" }), true), "desconocida");
});

test("en desarrollo local (fuera de Cloudflare) usa x-real-ip y luego el primer x-forwarded-for", () => {
  assert.equal(ipDesdeCabeceras(cab({ "x-real-ip": "200.1.2.3", "cf-connecting-ip": "1.1.1.1" }), false), "200.1.2.3");
  assert.equal(ipDesdeCabeceras(cab({ "x-forwarded-for": " 200.1.2.3 , 10.0.0.1" }), false), "200.1.2.3");
  assert.equal(ipDesdeCabeceras(cab({ "cf-connecting-ip": "1.1.1.1" }), false), "desconocida");
});

test("recorta valores demasiado largos", () => {
  assert.equal(ipDesdeCabeceras(cab({ "cf-connecting-ip": "a".repeat(100) }), true).length, 64);
});

test("en Node no se detecta Cloudflare Workers", () => {
  assert.equal(enCloudflareWorkers(), false);
});
