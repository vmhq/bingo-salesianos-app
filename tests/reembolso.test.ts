import { test } from "node:test";
import assert from "node:assert/strict";
import { avisoEntradasUsadas, motivoNoReembolsable } from "../src/lib/reembolso.ts";

const online = { estado: "pagado", medio_pago: "mercadopago", mp_payment_id: "123" };

test("solo se reembolsan compras online pagadas con pago asociado", () => {
  assert.equal(motivoNoReembolsable(online), null);
  assert.ok(motivoNoReembolsable({ ...online, medio_pago: "efectivo" }));
  assert.ok(motivoNoReembolsable({ ...online, medio_pago: "pos" }));
  assert.ok(motivoNoReembolsable({ ...online, estado: "reembolsado" }));
  assert.ok(motivoNoReembolsable({ ...online, estado: "pendiente" }));
  assert.ok(motivoNoReembolsable({ ...online, mp_payment_id: null }));
});

const alumno = { pagadas: 2, presenciales: 0, entregadas: 0, ingresados: 0 };
const compra = { tipo_entrada: "carton", cantidad: 1 };

test("sin entradas usadas no hay aviso", () => {
  assert.equal(avisoEntradasUsadas(alumno, compra), null);
});

test("no avisa si lo usado cabe en lo que queda pagado", () => {
  assert.equal(avisoEntradasUsadas({ ...alumno, entregadas: 1, ingresados: 2 }, compra), null);
});

test("avisa si lo entregado o ingresado supera lo que queda", () => {
  assert.ok(avisoEntradasUsadas({ ...alumno, entregadas: 2 }, compra));
  assert.ok(avisoEntradasUsadas({ ...alumno, ingresados: 3 }, compra));
});

test("una compra retenida no dispara aviso de entradas usadas", () => {
  assert.equal(avisoEntradasUsadas({ ...alumno, entregadas: 2, ingresados: 4 }, { ...compra, qr_retenido: true }), null);
});
