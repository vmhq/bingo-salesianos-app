import { test } from "node:test";
import assert from "node:assert/strict";
import { calcularDv, formatearRut, normalizarRut } from "../src/lib/rut.ts";

test("calcula dígito verificador", () => {
  assert.equal(calcularDv("11111111"), "1");
  assert.equal(calcularDv("12345678"), "5");
  assert.equal(calcularDv("10000013"), "K");
});

test("normaliza formatos variados", () => {
  assert.equal(normalizarRut("12.345.678-5"), "12345678-5");
  assert.equal(normalizarRut("123456785"), "12345678-5");
  assert.equal(normalizarRut(" 10.000.013-k "), "10000013-K");
});

test("rechaza RUT inválidos", () => {
  assert.equal(normalizarRut("12.345.678-9"), null);
  assert.equal(normalizarRut("abc"), null);
  assert.equal(normalizarRut(""), null);
  assert.equal(normalizarRut("1-9"), null);
});

test("formatea con puntos", () => {
  assert.equal(formatearRut("12345678-5"), "12.345.678-5");
  assert.equal(formatearRut("9876543-3"), "9.876.543-3");
});
