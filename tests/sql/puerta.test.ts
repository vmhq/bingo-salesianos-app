import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { compraOnline, compraPagada, crearBase, pagar, puerta, randomUUID, resumen, rutNuevo, type BasePrueba } from "./base.ts";

let base: BasePrueba;
before(async () => { base = await crearBase(); });
after(async () => { await base?.cerrar(); });

test("entrega todos los cartones pagados y deja entrar 2 personas por cartón", async () => {
  const { alumnoId } = await compraPagada(base.pool, { rut: rutNuevo(), cantidad: 2 });
  const r = await puerta(base.pool, alumnoId, 2, 4);
  assert.deepEqual(r, { pagadas: 2, entregadas: 2, ingresados: 4, presenciales: 0 });
});

test("nunca entrega más cartones que los pagados", async () => {
  const { alumnoId } = await compraPagada(base.pool, { rut: rutNuevo(), cantidad: 2 });
  await assert.rejects(puerta(base.pool, alumnoId, 3, 0), /EXCEDE_CARTONES/);
  await puerta(base.pool, alumnoId, 2, 0);
  await assert.rejects(puerta(base.pool, alumnoId, 1, 0), /EXCEDE_CARTONES/);
});

test("acompañantes que llegan después: entran de a uno hasta completar 2 por cartón", async () => {
  const { alumnoId } = await compraPagada(base.pool, { rut: rutNuevo(), cantidad: 1 });
  await puerta(base.pool, alumnoId, 1, 1);
  assert.equal((await puerta(base.pool, alumnoId, 0, 1)).ingresados, 2);
  await assert.rejects(puerta(base.pool, alumnoId, 0, 1), /EXCEDE_PERSONAS/);
});

test("las entradas presenciales suman 1 persona cada una, sin cartón", async () => {
  const rut = rutNuevo();
  const { alumnoId } = await compraPagada(base.pool, { rut, cantidad: 1 });
  await base.pool.query(
    "select * from registrar_venta_presencial($1, $2, '', '', 2, 15000, '', '', '', 'pos', '123', 'Caja', false)", [randomUUID(), rut],
  );
  await assert.rejects(puerta(base.pool, alumnoId, 2, 0), /EXCEDE_CARTONES/);
  assert.equal((await puerta(base.pool, alumnoId, 1, 4)).ingresados, 4); // 1 × 2 + 2
  await assert.rejects(puerta(base.pool, alumnoId, 0, 1), /EXCEDE_PERSONAS/);
});

test("rechaza registros vacíos o negativos y alumnos inexistentes", async () => {
  const { alumnoId } = await compraPagada(base.pool, { rut: rutNuevo(), cantidad: 1 });
  await assert.rejects(puerta(base.pool, alumnoId, 0, 0), /NADA_QUE_REGISTRAR/);
  await assert.rejects(puerta(base.pool, alumnoId, -1, 2), /NADA_QUE_REGISTRAR/);
  await assert.rejects(puerta(base.pool, randomUUID(), 1, 0), /NO_EXISTE/);
});

test("una compra reembolsada deja de contar en la puerta", async () => {
  const rut = rutNuevo();
  const { alumnoId, paymentId } = await compraPagada(base.pool, { rut, cantidad: 2 });
  await base.pool.query("select * from registrar_reembolso($1, 'refunded', 'token-nuevo-puerta')", [paymentId]);
  assert.equal((await resumen(base.pool, alumnoId)).pagadas, 0);
  await assert.rejects(puerta(base.pool, alumnoId, 1, 0), /EXCEDE_CARTONES/);
});

test("dos celulares escaneando el mismo QR a la vez no entregan de más", async () => {
  const { alumnoId } = await compraPagada(base.pool, { rut: rutNuevo(), cantidad: 2 });
  const celularA = await base.pool.connect();
  const celularB = await base.pool.connect();
  try {
    await celularA.query("begin");
    await puerta(celularA, alumnoId, 2, 0); // A bloquea al alumno y aún no confirma

    const intentoB = puerta(celularB, alumnoId, 1, 0);
    intentoB.catch(() => {}); // se revisa abajo; evita un aviso de promesa sin manejar
    const espera = await Promise.race([
      intentoB.then(() => "terminó", () => "terminó"),
      new Promise((r) => setTimeout(() => r("esperando"), 300)),
    ]);
    assert.equal(espera, "esperando", "B debe esperar a que A termine");

    await celularA.query("commit");
    await assert.rejects(intentoB, /EXCEDE_CARTONES/);
  } finally {
    celularA.release();
    celularB.release();
  }
  assert.equal((await resumen(base.pool, alumnoId)).entregadas, 2);
});

test("ráfaga de 10 registros en paralelo: se aceptan justo los permitidos", async () => {
  const { alumnoId } = await compraPagada(base.pool, { rut: rutNuevo(), cantidad: 3 });
  const intentos = await Promise.allSettled(Array.from({ length: 10 }, () => puerta(base.pool, alumnoId, 1, 2)));
  assert.equal(intentos.filter((r) => r.status === "fulfilled").length, 3);
  const r = await resumen(base.pool, alumnoId);
  assert.equal(r.entregadas, 3);
  assert.equal(r.ingresados, 6);
});

test("una compra con QR retenido no permite retirar cartones ni ingresar personas en puerta", async () => {
  const rut = rutNuevo();
  const { alumnoId } = await compraPagada(base.pool, { rut, email: "familia@ejemplo.cl", cantidad: 1 });
  const ajena = await compraOnline(base.pool, { rut, email: "otro@ejemplo.cl", cantidad: 2 });
  await pagar(base.pool, ajena);

  await assert.rejects(puerta(base.pool, alumnoId, 2, 0), /EXCEDE_CARTONES/);
  await assert.rejects(puerta(base.pool, alumnoId, 0, 3), /EXCEDE_PERSONAS/);
  const ok = await puerta(base.pool, alumnoId, 1, 2);
  assert.deepEqual(ok, { pagadas: 1, entregadas: 1, ingresados: 2, presenciales: 0 });
});
