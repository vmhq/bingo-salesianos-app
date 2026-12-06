import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { errorMontoPoint, MAX_CANTIDAD_COMPRA, MONTO_MAXIMO_POINT, MONTO_MINIMO_POINT } from "../src/lib/limites-point.ts";

test("rechaza montos bajo el mínimo del POS Point", () => {
  assert.match(errorMontoPoint(120) ?? "", /menores a \$1\.000/);
  assert.notEqual(errorMontoPoint(MONTO_MINIMO_POINT - 1), null);
  assert.notEqual(errorMontoPoint(0), null);
});

test("acepta montos dentro del rango", () => {
  assert.equal(errorMontoPoint(MONTO_MINIMO_POINT), null);
  assert.equal(errorMontoPoint(5_000), null);
  assert.equal(errorMontoPoint(MONTO_MAXIMO_POINT), null);
});

test("rechaza montos sobre el máximo o no enteros", () => {
  assert.match(errorMontoPoint(MONTO_MAXIMO_POINT + 1) ?? "", /mayores/);
  assert.notEqual(errorMontoPoint(1500.5), null);
});

test("MAX_CANTIDAD_COMPRA coincide con el check de la tabla compras en SQL", () => {
  const sql = readFileSync(new URL("../supabase/migrations/0001_esquema.sql", import.meta.url), "utf8");
  const m = sql.match(/check\s*\(\s*cantidad\s+between\s+1\s+and\s+(\d+)\s*\)/i);
  assert.ok(m, "no se encontró el check de cantidad en 0001_esquema.sql");
  assert.equal(MAX_CANTIDAD_COMPRA, Number(m[1]));
});
