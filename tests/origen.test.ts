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

test("rechaza esquema distinto (http contra https de BASE_URL) y peticiones Fetch Metadata de otro sitio", () => {
  assert.equal(origenConfiable("http://bingo.ejemplo.cl", "bingo.ejemplo.cl", BASE), false);
  assert.equal(origenConfiable("http://bingo.ejemplo.cl", null, BASE), false);
  // Navegación GET desde otro sitio (sin Origin) se permite para no cerrar sesión al abrir /admin desde un enlace
  assert.equal(origenConfiable(null, "bingo.ejemplo.cl", BASE, "cross-site", "navigate"), true);
  assert.equal(origenConfiable(null, "bingo.ejemplo.cl", BASE, "same-site", "navigate"), true);
  // Cualquier fetch/subrecurso/POST desde otro sitio o subdominio se rechaza incluso sin Origin
  assert.equal(origenConfiable(null, "bingo.ejemplo.cl", BASE, "cross-site", "cors"), false);
  assert.equal(origenConfiable(null, "bingo.ejemplo.cl", BASE, "same-site", "no-cors"), false);
  assert.equal(origenConfiable("https://bingo.ejemplo.cl", "bingo.ejemplo.cl", BASE, "same-site", "navigate"), false);
  assert.equal(origenConfiable("https://bingo.ejemplo.cl", "bingo.ejemplo.cl", BASE, "same-origin", "cors"), true);
});
