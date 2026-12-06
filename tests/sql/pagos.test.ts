import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import {
  alumnoDe, compraOnline, compraPagada, crearBase, idPago, pagar, randomUUID, resumen, rutNuevo, type BasePrueba,
} from "./base.ts";

let base: BasePrueba;
before(async () => { base = await crearBase(); });
after(async () => { await base?.cerrar(); });

test("crear_compra deja la compra pendiente con el monto calculado y el correo en minúsculas", async () => {
  const rut = rutNuevo();
  const id = await compraOnline(base.pool, { rut, email: "Mamá@Ejemplo.CL", cantidad: 3, precio: 2500 });
  const { rows } = await base.pool.query("select * from compras where id = $1", [id]);
  assert.equal(rows[0].estado, "pendiente");
  assert.equal(rows[0].monto, 7500);
  assert.equal(rows[0].comprador_email, "mamá@ejemplo.cl");
  assert.equal((await resumen(base.pool, await alumnoDe(base.pool, rut))).pagadas, 0);
});

test("una segunda compra del mismo RUT reutiliza al alumno y conserva su nombre", async () => {
  const rut = rutNuevo();
  await compraOnline(base.pool, { rut });
  await base.pool.query(
    "select crear_compra($1, 'Otro Nombre', '2º Medio B TP', 1, 1000, 'X', 'familia@ejemplo.cl', '', 0, 30)", [rut],
  );
  const { rows } = await base.pool.query("select nombre, curso from alumnos where rut = $1", [rut]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].nombre, "Alumno Prueba");
});

test("un aviso de pago repetido no cuenta dos veces", async () => {
  const rut = rutNuevo();
  const compra = await compraOnline(base.pool, { rut, cantidad: 2 });
  const pago = idPago();
  assert.equal((await pagar(base.pool, compra, pago)).resultado, "nuevo");
  assert.equal((await pagar(base.pool, compra, pago)).resultado, "duplicado");
  assert.equal((await pagar(base.pool, compra, pago)).resultado, "duplicado");
  assert.equal((await resumen(base.pool, await alumnoDe(base.pool, rut))).pagadas, 2);
});

test("el mismo link pagado dos veces se registra como compra extra (no se pierde dinero)", async () => {
  const rut = rutNuevo();
  const compra = await compraOnline(base.pool, { rut, cantidad: 2 });
  await pagar(base.pool, compra);
  const extra = await pagar(base.pool, compra);
  assert.equal(extra.resultado, "extra");
  assert.notEqual(extra.compra_id, compra);
  const { rows } = await base.pool.query("select origen_id, estado from compras where id = $1", [extra.compra_id]);
  assert.equal(rows[0].origen_id, compra);
  assert.equal(rows[0].estado, "pagado");
  assert.equal((await resumen(base.pool, await alumnoDe(base.pool, rut))).pagadas, 4);
});

test("un pago de una compra inexistente no registra nada", async () => {
  assert.equal((await pagar(base.pool, randomUUID())).resultado, "no_existe");
});

test("dos avisos simultáneos del mismo pago dejan una sola compra pagada", async () => {
  const rut = rutNuevo();
  const compra = await compraOnline(base.pool, { rut });
  const pago = idPago();
  const resultados = await Promise.allSettled([pagar(base.pool, compra, pago), pagar(base.pool, compra, pago)]);
  // Uno gana; el otro ve el pago ya registrado o choca con el índice único de mp_payment_id
  // (el webhook responde 500 y Mercado Pago reintenta, y ahí sale "duplicado").
  const ok = resultados.filter((r) => r.status === "fulfilled").map((r) => (r as PromiseFulfilledResult<{ resultado: string }>).value.resultado);
  assert.ok(ok.includes("nuevo"));
  assert.ok(!ok.includes("extra"));
  assert.equal((await resumen(base.pool, await alumnoDe(base.pool, rut))).pagadas, 1);
});

// ---------- Correos autorizados por RUT ----------

test("el correo de la primera compra pagada queda autorizado", async () => {
  const rut = rutNuevo();
  const { alumnoId } = await compraPagada(base.pool, { rut, email: "primero@ejemplo.cl" });
  const { rows } = await base.pool.query("select email, origen from correos_autorizados where alumno_id = $1", [alumnoId]);
  assert.deepEqual(rows, [{ email: "primero@ejemplo.cl", origen: "primera_compra" }]);
});

test("un pago con otro correo deja el QR retenido; con el autorizado, no", async () => {
  const rut = rutNuevo();
  await compraPagada(base.pool, { rut, email: "primero@ejemplo.cl" });

  const ajena = await compraOnline(base.pool, { rut, email: "otro@ejemplo.cl" });
  await pagar(base.pool, ajena);
  const propia = await compraOnline(base.pool, { rut, email: "PRIMERO@ejemplo.cl" });
  await pagar(base.pool, propia);

  const { rows } = await base.pool.query("select id, qr_retenido from compras where id = any($1)", [[ajena, propia]]);
  const retenido = Object.fromEntries(rows.map((r) => [r.id, r.qr_retenido]));
  assert.equal(retenido[ajena], true);
  assert.equal(retenido[propia], false);
  // El pago retenido igual cuenta: el dinero ya se cobró
  assert.equal((await resumen(base.pool, await alumnoDe(base.pool, rut))).pagadas, 3);
});

test("dos primeros pagos simultáneos con correos distintos autorizan solo uno", async () => {
  const rut = rutNuevo();
  const a = await compraOnline(base.pool, { rut, email: "a@ejemplo.cl" });
  const b = await compraOnline(base.pool, { rut, email: "b@ejemplo.cl" });
  await Promise.all([pagar(base.pool, a), pagar(base.pool, b)]);
  const alumno = await alumnoDe(base.pool, rut);
  const { rows: autorizados } = await base.pool.query("select email from correos_autorizados where alumno_id = $1", [alumno]);
  const { rows: retenidas } = await base.pool.query("select count(*)::int as n from compras where alumno_id = $1 and qr_retenido", [alumno]);
  assert.equal(autorizados.length, 1);
  assert.equal(retenidas[0].n, 1);
});

// ---------- Venta presencial y POS ----------

function ventaPresencial(compraId: string, rut: string | null, cantidad = 2, ingresar = true) {
  return base.pool.query(
    "select * from registrar_venta_presencial($1, $2, 'Alumno', '3º Básico A', $3, 15000, '', '', '', 'efectivo', '', 'Caja', $4)",
    [compraId, rut ?? "", cantidad, ingresar],
  );
}

test("una venta presencial enviada dos veces (doble clic) no se duplica", async () => {
  const rut = rutNuevo();
  const id = randomUUID();
  assert.equal((await ventaPresencial(id, rut)).rows[0].resultado, "nuevo");
  assert.equal((await ventaPresencial(id, rut)).rows[0].resultado, "duplicado");
  const r = await resumen(base.pool, await alumnoDe(base.pool, rut));
  assert.equal(r.presenciales, 2);
  assert.equal(r.ingresados, 2);
  assert.equal(r.pagadas, 0, "la venta presencial es solo ingreso, sin cartón");
});

test("la venta presencial acepta no tener RUT", async () => {
  const { rows } = await ventaPresencial(randomUUID(), null, 1);
  assert.equal(rows[0].resultado, "nuevo");
  assert.equal(rows[0].alumno_id, null);
});

test("un medio de pago desconocido se rechaza", async () => {
  await assert.rejects(
    base.pool.query(
      "select * from registrar_venta_presencial($1, '', '', '', 1, 15000, '', '', '', 'cheque', '', 'Caja', false)", [randomUUID()],
    ),
    /MEDIO_INVALIDO/,
  );
});

test("cobro POS: al aprobarse marca el ingreso y un segundo pago no crea una compra extra", async () => {
  const rut = rutNuevo();
  const id = randomUUID();
  await base.pool.query(
    "select * from crear_compra_pos($1, $2, 'Alumno', '4º Básico B', 3, 15000, '', '', '', 'Caja POS', true)", [id, rut],
  );
  const alumno = await alumnoDe(base.pool, rut);
  assert.equal((await resumen(base.pool, alumno)).ingresados, 0, "pendiente: aún no ingresa");

  assert.equal((await pagar(base.pool, id)).resultado, "nuevo");
  assert.equal((await pagar(base.pool, id)).resultado, "duplicado", "una orden POS nunca genera compras extra");

  const r = await resumen(base.pool, alumno);
  assert.equal(r.presenciales, 3);
  assert.equal(r.ingresados, 3);
});
