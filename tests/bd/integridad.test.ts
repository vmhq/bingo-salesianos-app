// Integridad del esquema SQLite, migraciones, estadísticas por día, búsqueda segura y respaldo.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { aplicarMigraciones, MIGRACIONES, VERSION_ESQUEMA } from "../../src/bd/esquema.ts";
import { rangoDiaUtc } from "../../src/lib/periodo-venta.ts";
import { compraOnline, compraPagada, crearBase, randomUUID, rutNuevo, type BasePrueba } from "./base.ts";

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

test("datosPanelAdmin informa el total y filtra pendientes y correos sin enviar", () => {
  const local = crearBase();
  try {
    const hace1d = new Date(Date.now() - 86_400_000).toISOString();
    for (let i = 0; i < 102; i++) compraOnline(local.motor, { rut: `${20_000_000 + i}-1`, email: `p${i}@ejemplo.cl` });
    const sinCorreo = compraPagada(local.motor, { rut: "12345678-5", email: "falta@ejemplo.cl" });
    const enviada = compraPagada(local.motor, { rut: "87654321-K", email: "listo@ejemplo.cl" });
    local.motor.marcarCorreoEnviado(enviada.compraId);

    const todas = local.motor.datosPanelAdmin("", hace1d, hace1d);
    assert.equal(todas.compras.length, 100);
    assert.equal(todas.totalCompras, 104);

    const pendientes = local.motor.datosPanelAdmin("", hace1d, hace1d, "pendientes");
    assert.equal(pendientes.totalCompras, 102);
    assert.ok(pendientes.compras.every((c) => c.estado === "pendiente"));

    const correos = local.motor.datosPanelAdmin("", hace1d, hace1d, "sin_correo");
    assert.deepEqual(correos.compras.map((c) => c.id), [sinCorreo.compraId]);
    assert.equal(local.motor.datosPanelAdmin("listo", hace1d, hace1d, "sin_correo").totalCompras, 0);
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

test("migrar una base v1 distingue el POS manual de Point y conserva los ingresos", () => {
  const local = crearBase((sql) => {
    for (const sentencia of MIGRACIONES[0].sentencias) sql.exec(sentencia);
    sql.exec("CREATE TABLE _migraciones (version INTEGER PRIMARY KEY, nombre TEXT, aplicada_at TEXT)");
    sql.exec("INSERT INTO _migraciones VALUES (1, 'esquema_inicial', '2026-01-01')");
    for (const [id, orden] of [["manual", null], ["point", "orden1"]] as const) {
      sql.exec(
        `INSERT INTO compras (id, tipo_entrada, cantidad, precio_unitario, monto, comprador_nombre,
          estado, medio_pago, mp_order_id, created_at, updated_at)
         VALUES (?, 'ingreso', 1, 15000, 15000, 'Venta', 'pagado', 'pos', ?, '2026-01-01', '2026-01-01')`,
        id, orden,
      );
    }
    sql.exec("INSERT INTO ingresos (compra_id, cantidad, created_at) VALUES ('manual', 1, '2026-01-01')");
  });
  try {
    aplicarMigraciones(local.sql);
    assert.equal(local.motor.obtenerCompra("manual")?.es_point, false);
    assert.equal(local.motor.obtenerCompra("manual")?.entregar_al_pagar, true);
    assert.equal(local.motor.obtenerCompra("point")?.es_point, true);
    assert.equal(local.motor.obtenerCompra("point")?.entregar_al_pagar, false);
    const totales = local.motor.estadisticas(30, "2000", "2100");
    assert.equal(totales.recaudado, 30000);
    assert.equal(totales.ingresados, 1);
  } finally {
    local.cerrar();
  }
});
