import { test } from "node:test";
import assert from "node:assert/strict";
import { origenConfiable } from "../src/lib/origen.ts";

const BASE = "https://bingo.ejemplo.cl";

test("sin cabecera Origin se permite (navegación, cron)", () => {
  assert.equal(origenConfiable(null, "bingo.ejemplo.cl", BASE), true);
});

test("el propio sitio se permite, por Host o por BASE_URL", () => {
  assert.equal(origenConfiable("https://bingo.ejemplo.cl", "bingo.ejemplo.cl", BASE), true);
  assert.equal(origenConfiable("https://BINGO.ejemplo.cl", "otro-host-interno", BASE), true);
  assert.equal(origenConfiable("http://localhost:3000", "localhost:3000", BASE), true);
});

test("otro subdominio, otro sitio u origen opaco se rechazan", () => {
  assert.equal(origenConfiable("https://otro.ejemplo.cl", "bingo.ejemplo.cl", BASE), false);
  assert.equal(origenConfiable("https://bingo.ejemplo.cl.malo.com", "bingo.ejemplo.cl", BASE), false);
  assert.equal(origenConfiable("http://localhost:3001", "localhost:3000", BASE), false);
  assert.equal(origenConfiable("null", "bingo.ejemplo.cl", BASE), false);
  assert.equal(origenConfiable("", "bingo.ejemplo.cl", BASE), false);
  assert.equal(origenConfiable("https://otro.ejemplo.cl", null, BASE), false);
});
