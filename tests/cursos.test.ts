import { test } from "node:test";
import assert from "node:assert/strict";
import { CURSOS, GRUPOS_CURSOS, esCursoValido } from "../src/lib/cursos.ts";

test("hay 44 cursos: 24 HC (con 7º y 8º) y 20 TP", () => {
  assert.equal(CURSOS.length, 44);
  assert.equal(GRUPOS_CURSOS[0].cursos.length, 24);
  assert.equal(GRUPOS_CURSOS[1].cursos.length, 20);
});

test("nombres con el formato acordado (1º Medio C HC)", () => {
  assert.equal(GRUPOS_CURSOS[0].cursos[0], "7º Básico A");
  assert.ok(esCursoValido("8º Básico D"));
  assert.ok(esCursoValido("1º Medio A HC"));
  assert.ok(esCursoValido("1º Medio C HC"));
  assert.ok(esCursoValido("4º Medio D HC"));
  assert.ok(esCursoValido("2º Medio E TP"));
});

test("rechaza cursos fuera de la lista", () => {
  assert.equal(esCursoValido("7º Básico E"), false);
  assert.equal(esCursoValido("3º Medio E HC"), false);
  assert.equal(esCursoValido("7º Básico A HC"), false);
  assert.equal(esCursoValido("2º Medio B"), false);
  assert.equal(esCursoValido("1° Medio HC A"), false); // formato antiguo
  assert.equal(esCursoValido(""), false);
});
