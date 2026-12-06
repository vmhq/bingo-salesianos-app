import { test } from "node:test";
import assert from "node:assert/strict";
import { celdaCsv } from "../src/lib/csv.ts";

test("texto normal y números pasan igual", () => {
  assert.equal(celdaCsv("Ana Pérez"), "Ana Pérez");
  assert.equal(celdaCsv(3), "3");
  assert.equal(celdaCsv(-2), "-2");
  assert.equal(celdaCsv(null), "");
});

test("separadores y comillas se entrecomillan", () => {
  assert.equal(celdaCsv('a;b "c"'), '"a;b ""c"""');
  assert.equal(celdaCsv("a, b"), '"a, b"');
});

test("los textos que parecen fórmula se neutralizan", () => {
  assert.equal(celdaCsv("=1+1"), "'=1+1");
  assert.equal(celdaCsv("+56 9"), "'+56 9");
  assert.equal(celdaCsv("-cmd"), "'-cmd");
  assert.equal(celdaCsv("@SUM(A1)"), "'@SUM(A1)");
  assert.equal(celdaCsv('=HYPERLINK("http://x";"y")'), `"'=HYPERLINK(""http://x"";""y"")"`);
});
