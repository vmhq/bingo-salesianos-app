import { test } from "node:test";
import assert from "node:assert/strict";
import {
  errorPeriodo, estadoVenta, formatearFechaCorta, leerPeriodo, localAUtc, mensajeVenta, PERIODO_VACIO, rangoDiaUtc, resolverZona, utcALocal, ZONA_POR_DEFECTO,
} from "../src/lib/periodo-venta.ts";

const Z = "America/Santiago";

test("convierte hora de Chile a UTC en verano e invierno", () => {
  assert.equal(localAUtc("2026-11-10T09:00", Z), "2026-11-10T12:00:00.000Z"); // UTC-3
  assert.equal(localAUtc("2026-06-10T09:00", Z), "2026-06-10T13:00:00.000Z"); // UTC-4
});

test("respeta el día siguiente al cruzar medianoche en UTC", () => {
  assert.equal(localAUtc("2026-11-10T23:30", Z), "2026-11-11T02:30:00.000Z");
});

test("ida y vuelta entre hora local y UTC", () => {
  for (const f of ["2026-11-10T09:00", "2026-06-10T00:05", "2026-12-31T23:59"]) {
    assert.equal(utcALocal(localAUtc(f, Z)!, Z), f);
  }
});

test("alrededor del cambio de horario de septiembre y abril sigue dando una fecha", () => {
  // 2026-09-06 00:30 no existe en Chile; 2026-04-04 23:30 ocurre dos veces
  assert.ok(localAUtc("2026-09-06T00:30", Z));
  assert.ok(["2026-04-05T02:30:00.000Z", "2026-04-05T03:30:00.000Z"].includes(localAUtc("2026-04-04T23:30", Z)!));
  assert.equal(localAUtc("2026-09-06T02:00", Z), "2026-09-06T05:00:00.000Z");
});

test("rechaza textos que no son fechas reales", () => {
  for (const f of ["", "mañana", "2026-02-30T10:00", "2026-13-01T10:00", "2026-11-10T24:00", "2026-11-10T10:60", "2026-11-10"]) {
    assert.equal(localAUtc(f, Z), null, f);
  }
});

test("la zona sale de la variable y cae en la por defecto si no sirve", () => {
  assert.equal(resolverZona(undefined), ZONA_POR_DEFECTO);
  assert.equal(resolverZona(""), ZONA_POR_DEFECTO);
  assert.equal(resolverZona("No/Existe"), ZONA_POR_DEFECTO);
  assert.equal(resolverZona("America/Punta_Arenas"), "America/Punta_Arenas");
});

const periodo = { inicio: "2026-11-10T12:00:00.000Z", termino: "2026-11-20T12:00:00.000Z" };
const ms = (s: string) => Date.parse(s);

test("estado según las fechas, con inicio incluido y término excluido", () => {
  assert.equal(estadoVenta(true, periodo, ms("2026-11-10T11:59:59Z")), "antes");
  assert.equal(estadoVenta(true, periodo, ms("2026-11-10T12:00:00Z")), "abierta");
  assert.equal(estadoVenta(true, periodo, ms("2026-11-20T11:59:59Z")), "abierta");
  assert.equal(estadoVenta(true, periodo, ms("2026-11-20T12:00:00Z")), "despues");
});

test("sin fechas queda abierta, y una sola fecha limita solo ese lado", () => {
  assert.equal(estadoVenta(true, PERIODO_VACIO), "abierta");
  assert.equal(estadoVenta(true, { inicio: null, termino: periodo.termino }, ms("2026-01-01T00:00:00Z")), "abierta");
  assert.equal(estadoVenta(true, { inicio: periodo.inicio, termino: null }, ms("2030-01-01T00:00:00Z")), "abierta");
});

test("VENTAS_ABIERTAS=false manda sobre las fechas", () => {
  assert.equal(estadoVenta(false, periodo, ms("2026-11-15T12:00:00Z")), "cerrada");
  assert.equal(estadoVenta(false, PERIODO_VACIO), "cerrada");
});

test("el término debe ser posterior al inicio", () => {
  assert.equal(errorPeriodo(periodo), null);
  assert.equal(errorPeriodo(PERIODO_VACIO), null);
  assert.ok(errorPeriodo({ inicio: periodo.termino, termino: periodo.inicio }));
  assert.ok(errorPeriodo({ inicio: periodo.inicio, termino: periodo.inicio }));
});

test("lo guardado con mal formato se ignora", () => {
  assert.deepEqual(leerPeriodo(undefined), PERIODO_VACIO);
  assert.deepEqual(leerPeriodo({ inicio: "x", termino: 5 }), PERIODO_VACIO);
  assert.deepEqual(leerPeriodo(periodo), periodo);
});

test("los mensajes muestran la hora de la zona", () => {
  assert.equal(mensajeVenta("abierta", periodo, Z), null);
  assert.match(mensajeVenta("antes", periodo, Z)!, /abre el 10 de noviembre de 2026.*09:00/);
  assert.match(mensajeVenta("despues", periodo, Z)!, /terminó el 20 de noviembre de 2026.*09:00/);
  assert.equal(mensajeVenta("cerrada", periodo, Z), "La venta de entradas está cerrada.");
});

test("la fecha corta usa la hora de la zona", () => {
  assert.equal(formatearFechaCorta("2028-02-02T01:21:00.000Z", Z), "01-02-2028, 22:21");
  assert.equal(formatearFechaCorta("2026-11-10T12:05:00.000Z", Z), "10-11-2026, 09:05");
});

test("rangoDiaUtc calcula [inicio, fin) del día local en verano e invierno", () => {
  assert.deepEqual(rangoDiaUtc(Z, Date.parse("2026-11-10T15:00:00.000Z")), {
    inicio: "2026-11-10T03:00:00.000Z",
    fin: "2026-11-11T03:00:00.000Z",
  });
  assert.deepEqual(rangoDiaUtc(Z, Date.parse("2026-06-10T15:00:00.000Z")), {
    inicio: "2026-06-10T04:00:00.000Z",
    fin: "2026-06-11T04:00:00.000Z",
  });
});

test("el salto de medianoche en Santiago no incluye las 23 horas del día anterior en la caja", () => {
  const anterior = rangoDiaUtc(Z, Date.parse("2026-09-06T03:59:59Z"));
  const domingo = rangoDiaUtc(Z, Date.parse("2026-09-06T04:00:00Z"));
  assert.equal(anterior.fin, domingo.inicio);
  assert.deepEqual(domingo, { inicio: "2026-09-06T04:00:00.000Z", fin: "2026-09-07T03:00:00.000Z" });
  assert.equal(localAUtc("2026-09-06T00:15", Z), "2026-09-06T04:15:00.000Z");
});

test("la caja conserva la hora repetida al terminar el horario de verano", () => {
  const dia = rangoDiaUtc(Z, Date.parse("2026-04-05T03:30:00Z"));
  assert.deepEqual(dia, { inicio: "2026-04-04T03:00:00.000Z", fin: "2026-04-05T04:00:00.000Z" });
});
