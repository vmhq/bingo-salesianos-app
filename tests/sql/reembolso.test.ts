import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { compraOnline, compraPagada, crearBase, idPago, pagar, resumen, rutNuevo, type BasePrueba } from "./base.ts";

let base: BasePrueba;
before(async () => { base = await crearBase(); });
after(async () => { await base?.cerrar(); });

async function reembolsar(paymentId: string, token = `nuevo-${idPago()}`) {
  const { rows } = await base.pool.query("select * from registrar_reembolso($1, 'refunded', $2)", [paymentId, token]);
  return rows[0] as { resultado: string; alumno_afectado: string | null; qr_cambiado: boolean };
}
async function autorizados(alumnoId: string): Promise<string[]> {
  const { rows } = await base.pool.query("select email from correos_autorizados where alumno_id = $1 order by email", [alumnoId]);
  return rows.map((r) => r.email);
}

test("un reembolso reemplaza el QR y quita el correo que ya no tiene compras", async () => {
  const { alumnoId, paymentId } = await compraPagada(base.pool, { rut: rutNuevo(), email: "f@ejemplo.cl" });
  const antes = (await resumen(base.pool, alumnoId)).qr_token;

  const r = await reembolsar(paymentId, "qr-de-reemplazo");
  assert.deepEqual(r, { resultado: "reembolsado", alumno_afectado: alumnoId, qr_cambiado: true });
  const despues = await resumen(base.pool, alumnoId);
  assert.notEqual(despues.qr_token, antes);
  assert.equal(despues.qr_token, "qr-de-reemplazo");
  assert.equal(despues.pagadas, 0);
  assert.deepEqual(await autorizados(alumnoId), []);
});

test("los avisos repetidos de un reembolso no vuelven a cambiar el QR", async () => {
  const { alumnoId, paymentId } = await compraPagada(base.pool, { rut: rutNuevo() });
  await reembolsar(paymentId, "primer-reemplazo");
  const r = await reembolsar(paymentId, "segundo-reemplazo");
  assert.equal(r.resultado, "ya_registrado");
  assert.equal(r.qr_cambiado, false);
  assert.equal((await resumen(base.pool, alumnoId)).qr_token, "primer-reemplazo");
});

test("el correo sigue autorizado si le quedan otras compras pagadas", async () => {
  const rut = rutNuevo();
  const { alumnoId, paymentId } = await compraPagada(base.pool, { rut, email: "f@ejemplo.cl" });
  await compraPagada(base.pool, { rut, email: "F@ejemplo.cl" });
  await reembolsar(paymentId);
  assert.deepEqual(await autorizados(alumnoId), ["f@ejemplo.cl"]);
  assert.equal((await resumen(base.pool, alumnoId)).pagadas, 1);
});

test("reembolsar una compra retenida que nunca recibió el QR no se lo cambia a la familia", async () => {
  const rut = rutNuevo();
  const { alumnoId } = await compraPagada(base.pool, { rut, email: "familia@ejemplo.cl" });
  const ajena = await compraOnline(base.pool, { rut, email: "extrano@ejemplo.cl" });
  const pagoAjeno = idPago();
  await pagar(base.pool, ajena, pagoAjeno);
  const antes = (await resumen(base.pool, alumnoId)).qr_token;

  const r = await reembolsar(pagoAjeno);
  assert.equal(r.qr_cambiado, false);
  assert.equal((await resumen(base.pool, alumnoId)).qr_token, antes);
  assert.deepEqual(await autorizados(alumnoId), ["familia@ejemplo.cl"]);
});

test("si a la compra retenida ya se le envió el QR (el admin la liberó), sí se cambia", async () => {
  const rut = rutNuevo();
  const { alumnoId } = await compraPagada(base.pool, { rut, email: "familia@ejemplo.cl" });
  const ajena = await compraOnline(base.pool, { rut, email: "otro@ejemplo.cl" });
  const pagoAjeno = idPago();
  await pagar(base.pool, ajena, pagoAjeno);
  await base.pool.query("update compras set email_enviado_at = now() where id = $1", [ajena]);

  assert.equal((await reembolsar(pagoAjeno)).qr_cambiado, true);
});

test("un reembolso de un pago desconocido no hace nada", async () => {
  assert.equal((await reembolsar("no-existe")).resultado, "no_existe");
});
