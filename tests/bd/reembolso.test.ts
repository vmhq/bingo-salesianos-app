import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { compraOnline, compraPagada, crearBase, idPago, pagar, rutNuevo, type BasePrueba } from "./base.ts";

let base: BasePrueba;
before(() => { base = crearBase(); });
after(() => { base?.cerrar(); });

function reembolsar(paymentId: string, token = idPago().padStart(32, "0").slice(0, 32)) {
  return base.motor.registrarReembolso(paymentId, "refunded", token);
}

test("un reembolso reemplaza el QR y quita el correo que ya no tiene compras", () => {
  const { alumnoId, paymentId } = compraPagada(base.motor, { rut: rutNuevo(), email: "f@ejemplo.cl" });
  const antes = base.motor.resumenPorId(alumnoId)!.qr_token;
  const nuevo = "1".repeat(32);

  const r = reembolsar(paymentId, nuevo);
  assert.deepEqual(r, { resultado: "reembolsado", alumno_afectado: alumnoId, qr_cambiado: true });
  const despues = base.motor.resumenPorId(alumnoId)!;
  assert.notEqual(despues.qr_token, antes);
  assert.equal(despues.qr_token, nuevo);
  assert.equal(despues.pagadas, 0);
  assert.deepEqual(base.motor.correosAutorizados(alumnoId), []);
});

test("los avisos repetidos de un reembolso no vuelven a cambiar el QR", () => {
  const { alumnoId, paymentId } = compraPagada(base.motor, { rut: rutNuevo() });
  const primero = "2".repeat(32);
  const segundo = "3".repeat(32);
  reembolsar(paymentId, primero);
  const r = reembolsar(paymentId, segundo);
  assert.equal(r.resultado, "ya_registrado");
  assert.equal(r.qr_cambiado, false);
  assert.equal(base.motor.resumenPorId(alumnoId)!.qr_token, primero);
});

test("el correo sigue autorizado si le quedan otras compras pagadas", () => {
  const rut = rutNuevo();
  const { alumnoId, paymentId } = compraPagada(base.motor, { rut, email: "f@ejemplo.cl" });
  compraPagada(base.motor, { rut, email: "F@ejemplo.cl" });
  reembolsar(paymentId);
  assert.deepEqual(base.motor.correosAutorizados(alumnoId), ["f@ejemplo.cl"]);
  assert.equal(base.motor.resumenPorId(alumnoId)!.pagadas, 1);
});

test("reembolsar una compra retenida que nunca recibió el QR no se lo cambia a la familia", () => {
  const rut = rutNuevo();
  const { alumnoId } = compraPagada(base.motor, { rut, email: "familia@ejemplo.cl" });
  const ajena = compraOnline(base.motor, { rut, email: "extrano@ejemplo.cl" });
  const pagoAjeno = idPago();
  pagar(base.motor, ajena, pagoAjeno);
  const antes = base.motor.resumenPorId(alumnoId)!.qr_token;

  const r = reembolsar(pagoAjeno);
  assert.equal(r.qr_cambiado, false);
  assert.equal(base.motor.resumenPorId(alumnoId)!.qr_token, antes);
  assert.deepEqual(base.motor.correosAutorizados(alumnoId), ["familia@ejemplo.cl"]);
});

test("si a la compra retenida ya se le envió el QR, sí se cambia", () => {
  const rut = rutNuevo();
  compraPagada(base.motor, { rut, email: "familia@ejemplo.cl" });
  const ajena = compraOnline(base.motor, { rut, email: "otro@ejemplo.cl" });
  const pagoAjeno = idPago();
  pagar(base.motor, ajena, pagoAjeno);
  base.motor.marcarCorreoEnviado(ajena);

  assert.equal(reembolsar(pagoAjeno).qr_cambiado, true);
});

test("un reembolso de un pago desconocido no hace nada", () => {
  assert.equal(reembolsar("no-existe").resultado, "no_existe");
});
