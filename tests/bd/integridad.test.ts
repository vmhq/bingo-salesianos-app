// Integridad del esquema SQLite, migraciones, estadísticas por día, búsqueda segura y respaldo.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { aplicarMigraciones, VERSION_ESQUEMA } from "../../src/bd/esquema.ts";
import { rangoDiaUtc } from "../../src/lib/periodo-venta.ts";
import { compraPagada, crearBase, randomUUID, rutNuevo, type BasePrueba } from "./base.ts";

let base: BasePrueba;
before(() => { base = crearBase(); });
after(() => { base?.cerrar(); });

test("aplicarMigraciones es idempotente y siembra la configuración inicial", () => {
  aplicarMigraciones(base.sql);
  aplicarMigraciones(base.sql);
  assert.equal(base.motor.obtenerConfiguracion("precio_entrada"), 1000);
  assert.equal(base.motor.obtenerConfiguracion("precio_presencial"), 15000);
  assert.equal(base.motor.obtenerConfiguracion("sesion_version"), 1);
});

test("las claves foráneas y restricciones CHECK están activas en SQLite", () => {
  assert.throws(
    () => base.sql.exec(
      "INSERT INTO entregas (alumno_id, cantidad, staff, created_at) VALUES (?, 1, 'test', ?)",
      randomUUID(),
      new Date().toISOString(),
    ),
    /FOREIGN KEY/i,
  );
  assert.throws(
    () => base.motor.crearCompra({
      rut: rutNuevo(),
      alumnoNombre: "Alumno",
      curso: "1º Medio A HC",
      cantidad: 51,
      precio: 1000,
      compradorNombre: "Apoderado",
      email: "a@b.cl",
      telefono: "",
      max: 0,
      reservaMin: 30,
    }),
    /CHECK/i,
  );
});

test("transactionSync revierte todo si falla una operación intermedia", () => {
  const rut = rutNuevo();
  assert.throws(() => {
    base.sql.transactionSync(() => {
      base.sql.exec(
        "INSERT INTO alumnos (id, rut, nombre, curso, qr_token, created_at) VALUES (?, ?, 'Rollback', '1º Medio A HC', ?, ?)",
        randomUUID(),
        rut,
        "f".repeat(32),
        new Date().toISOString(),
      );
      throw new Error("FALLO_SIMULADO");
    });
  }, /FALLO_SIMULADO/);
  assert.equal(base.motor.resumenPorRut(rut), null);
});

test("estadisticas desglosa totales, por medio y caja del día", () => {
  const local = crearBase();
  try {
    const rut = rutNuevo();
    compraPagada(local.motor, { rut, email: "online@ejemplo.cl", cantidad: 2, precio: 3000 });
    local.motor.registrarVentaPresencial({
      compraId: randomUUID(),
      rut: "",
      alumnoNombre: "",
      curso: "",
      cantidad: 3,
      precio: 5000,
      compradorNombre: "",
      email: "",
      telefono: "",
      medio: "efectivo",
      referencia: "",
      staff: "Caja",
      ingresar: true,
    });

    const { inicio, fin } = rangoDiaUtc("America/Santiago");
    const s = local.motor.estadisticas(30, inicio, fin);
    assert.equal(s.vendidas, 2);
    assert.equal(s.presenciales, 3);
    assert.equal(s.recaudado, 21000);
    assert.equal(s.ingresados, 3);
    assert.deepEqual(s.por_medio.mercadopago, { entradas: 2, monto: 6000 });
    assert.deepEqual(s.por_medio.efectivo, { entradas: 3, monto: 15000 });
    assert.deepEqual(s.hoy_por_medio.efectivo, { entradas: 3, monto: 15000, ventas: 1 });
  } finally {
    local.cerrar();
  }
});

test("datosPanelAdmin filtra por RUT o correo sin permitir comodines LIKE ni errores", () => {
  const local = crearBase();
  try {
    const rut = "12345678-5";
    compraPagada(local.motor, { rut, email: "apoderado_uno@ejemplo.cl", cantidad: 1 });
    compraPagada(local.motor, { rut: "87654321-K", email: "otro@ejemplo.cl", cantidad: 1 });
    const hace1d = new Date(Date.now() - 86_400_000).toISOString();

    const porRut = local.motor.datosPanelAdmin("12.345.678-5", hace1d, hace1d);
    assert.equal(porRut.compras.length, 1);
    assert.equal(porRut.compras[0].alumnos?.rut, rut);

    const porCorreo = local.motor.datosPanelAdmin("apoderado", hace1d, hace1d);
    assert.equal(porCorreo.compras.length, 1);
    assert.equal(porCorreo.compras[0].comprador_email, "apoderado_uno@ejemplo.cl");
  } finally {
    local.cerrar();
  }
});

test("exportarRespaldo devuelve versión y todas las tablas", () => {
  const respaldo = base.motor.exportarRespaldo();
  assert.equal(respaldo.version_esquema, VERSION_ESQUEMA);
  assert.ok(Array.isArray(respaldo.alumnos));
  assert.ok(Array.isArray(respaldo.compras));
  assert.ok(respaldo.configuracion.length >= 3);
});
