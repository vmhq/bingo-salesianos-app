import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { compraOnline, compraPagada, crearBase, pagar, puerta, randomUUID, rutNuevo, type BasePrueba } from "./base.ts";

let base: BasePrueba;
before(() => { base = crearBase(); });
after(() => { base?.cerrar(); });

test("entrega todos los cartones pagados y deja entrar 2 personas por cartón", () => {
  const { alumnoId } = compraPagada(base.motor, { rut: rutNuevo(), cantidad: 2 });
  const r = puerta(base.motor, alumnoId, 2, 4);
  assert.deepEqual(r, { pagadas: 2, entregadas: 2, ingresados: 4, presenciales: 0 });
});

test("nunca entrega más cartones que los pagados", () => {
  const { alumnoId } = compraPagada(base.motor, { rut: rutNuevo(), cantidad: 2 });
  assert.throws(() => puerta(base.motor, alumnoId, 3, 0), /EXCEDE_CARTONES/);
  puerta(base.motor, alumnoId, 2, 0);
  assert.throws(() => puerta(base.motor, alumnoId, 1, 0), /EXCEDE_CARTONES/);
});

test("acompañantes que llegan después: entran de a uno hasta completar 2 por cartón", () => {
  const { alumnoId } = compraPagada(base.motor, { rut: rutNuevo(), cantidad: 1 });
  puerta(base.motor, alumnoId, 1, 1);
  assert.equal(puerta(base.motor, alumnoId, 0, 1).ingresados, 2);
  assert.throws(() => puerta(base.motor, alumnoId, 0, 1), /EXCEDE_PERSONAS/);
});

test("las entradas presenciales suman 1 persona cada una, sin cartón", () => {
  const rut = rutNuevo();
  const { alumnoId } = compraPagada(base.motor, { rut, cantidad: 1 });
  base.motor.registrarVentaPresencial({
    compraId: randomUUID(),
    rut,
    alumnoNombre: "",
    curso: "",
    cantidad: 2,
    precio: 15000,
    compradorNombre: "",
    email: "",
    telefono: "",
    medio: "pos",
    referencia: "123",
    staff: "Caja",
    ingresar: false,
  });
  assert.throws(() => puerta(base.motor, alumnoId, 2, 0), /EXCEDE_CARTONES/);
  assert.equal(puerta(base.motor, alumnoId, 1, 4).ingresados, 4); // 1 × 2 + 2
  assert.throws(() => puerta(base.motor, alumnoId, 0, 1), /EXCEDE_PERSONAS/);
});

test("rechaza registros vacíos o negativos y alumnos inexistentes", () => {
  const { alumnoId } = compraPagada(base.motor, { rut: rutNuevo(), cantidad: 1 });
  assert.throws(() => puerta(base.motor, alumnoId, 0, 0), /NADA_QUE_REGISTRAR/);
  assert.throws(() => puerta(base.motor, alumnoId, -1, 2), /NADA_QUE_REGISTRAR/);
  assert.throws(() => puerta(base.motor, randomUUID(), 1, 0), /NO_EXISTE/);
});

test("una compra reembolsada deja de contar en la puerta", () => {
  const rut = rutNuevo();
  const { alumnoId, paymentId } = compraPagada(base.motor, { rut, cantidad: 2 });
  base.motor.registrarReembolso(paymentId, "refunded", "c".repeat(32));
  assert.equal(base.motor.resumenPorId(alumnoId)!.pagadas, 0);
  assert.throws(() => puerta(base.motor, alumnoId, 1, 0), /EXCEDE_CARTONES/);
});

test("ráfaga de 10 registros: se aceptan justo los permitidos (ejecución serializada)", () => {
  const { alumnoId } = compraPagada(base.motor, { rut: rutNuevo(), cantidad: 3 });
  let aceptados = 0;
  for (let i = 0; i < 10; i++) {
    try {
      puerta(base.motor, alumnoId, 1, 2);
      aceptados++;
    } catch {
      /* rechazado al agotar saldo */
    }
  }
  assert.equal(aceptados, 3);
  const r = base.motor.resumenPorId(alumnoId)!;
  assert.equal(r.entregadas, 3);
  assert.equal(r.ingresados, 6);
});

test("una compra con QR retenido no permite retirar cartones ni ingresar personas en puerta", () => {
  const rut = rutNuevo();
  const { alumnoId } = compraPagada(base.motor, { rut, email: "familia@ejemplo.cl", cantidad: 1 });
  const ajena = compraOnline(base.motor, { rut, email: "otro@ejemplo.cl", cantidad: 2 });
  pagar(base.motor, ajena);

  assert.throws(() => puerta(base.motor, alumnoId, 2, 0), /EXCEDE_CARTONES/);
  assert.throws(() => puerta(base.motor, alumnoId, 0, 3), /EXCEDE_PERSONAS/);
  const ok = puerta(base.motor, alumnoId, 1, 2);
  assert.deepEqual(ok, { pagadas: 1, entregadas: 1, ingresados: 2, presenciales: 0 });
});
