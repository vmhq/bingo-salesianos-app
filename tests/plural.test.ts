import { test } from "node:test";
import assert from "node:assert/strict";
import { contar, segun } from "../src/lib/plural.ts";

test("contar concuerda el texto con la cantidad", () => {
  assert.equal(contar(1, "cartón", "cartones"), "1 cartón");
  assert.equal(contar(2, "cartón", "cartones"), "2 cartones");
  assert.equal(contar(0, "persona", "personas"), "0 personas");
});

test("segun entrega solo el texto", () => {
  assert.equal(segun(1, "entrada", "entradas"), "entrada");
  assert.equal(segun(3, "entrada", "entradas"), "entradas");
});
