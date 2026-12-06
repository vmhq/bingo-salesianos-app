import { test } from "node:test";
import assert from "node:assert/strict";
import { armarRemitente } from "../src/lib/remitente.ts";

test("usa el nombre de EMAIL_FROM_NOMBRE con la dirección de EMAIL_FROM", () => {
  assert.equal(armarRemitente("Centro de Padres Salesianos", "Bingo <bingo@ejemplo.cl>"), "Centro de Padres Salesianos <bingo@ejemplo.cl>");
  assert.equal(armarRemitente("Bingo Salesianos 2027", "bingo@ejemplo.cl"), "Bingo Salesianos 2027 <bingo@ejemplo.cl>");
});

test("sin nombre usa el de EMAIL_FROM o uno por defecto", () => {
  assert.equal(armarRemitente(undefined, "Mi Bingo <bingo@ejemplo.cl>"), "Mi Bingo <bingo@ejemplo.cl>");
  assert.equal(armarRemitente("", "bingo@ejemplo.cl"), "Bingo Salesianos <bingo@ejemplo.cl>");
});

test("pone comillas si el nombre tiene signos especiales y limpia caracteres peligrosos", () => {
  assert.equal(armarRemitente("Bingo, Salesianos", "bingo@ejemplo.cl"), '"Bingo, Salesianos" <bingo@ejemplo.cl>');
  assert.equal(armarRemitente('Bingo "<x>"', "bingo@ejemplo.cl"), "Bingo x <bingo@ejemplo.cl>");
});
