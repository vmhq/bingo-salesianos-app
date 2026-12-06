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
  const resultados = await Promise.all([pagar(base.pool, compra, pago), pagar(base.pool, compra, pago)]);
  const estados = resultados.map((r) => r.resultado).sort();
  assert.deepEqual(estados, ["duplicado", "nuevo"]);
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
  // La compra retenida NO suma al saldo utilizable en puerta hasta que el admin la libere
  const alumnoId = await alumnoDe(base.pool, rut);
  assert.equal((await resumen(base.pool, alumnoId)).pagadas, 2);
  // Al liberarla, pasa a sumar de inmediato
  await base.pool.query("update compras set qr_retenido = false where id = $1", [ajena]);
  assert.equal((await resumen(base.pool, alumnoId)).pagadas, 3);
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

// ---------- Endurecimiento (migración 0013) ----------

test("una compra impaga no fija el nombre/curso del alumno: prevalece la primera compra pagada", async () => {
  const rut = rutNuevo();
  await base.pool.query(
    "select crear_compra($1, 'Nombre Falso', '7º Básico A', 1, 1000, 'Tercero', 'falso@ejemplo.cl', '', 0, 30)", [rut],
  );
  const { rows: real } = await base.pool.query(
    "select crear_compra($1, 'María González', '2º Medio B HC', 1, 1000, 'Apoderada', 'real@ejemplo.cl', '', 0, 30) as id", [rut],
  );
  await pagar(base.pool, real[0].id);
  const { rows: alumno } = await base.pool.query("select nombre, curso from alumnos where rut = $1", [rut]);
  assert.deepEqual(alumno[0], { nombre: "María González", curso: "2º Medio B HC" });

  // Una segunda compra pagada posterior conserva el nombre ya confirmado
  const { rows: segunda } = await base.pool.query(
    "select crear_compra($1, 'Otro Nombre', '3º Medio A TP', 1, 1000, 'Apoderada', 'real@ejemplo.cl', '', 0, 30) as id", [rut],
  );
  await pagar(base.pool, segunda[0].id);
  const { rows: despues } = await base.pool.query("select nombre, curso from alumnos where rut = $1", [rut]);
  assert.deepEqual(despues[0], { nombre: "María González", curso: "2º Medio B HC" });
});

test("si ya existe una venta presencial sin correo, una compra online posterior queda retenida", async () => {
  const rut = rutNuevo();
  await ventaPresencial(randomUUID(), rut, 2, false);
  const online = await compraOnline(base.pool, { rut, email: "extrano@ejemplo.cl" });
  await pagar(base.pool, online);
  const { rows } = await base.pool.query("select qr_retenido from compras where id = $1", [online]);
  assert.equal(rows[0].qr_retenido, true);
  const alumnoId = await alumnoDe(base.pool, rut);
  const { rows: aut } = await base.pool.query("select email from correos_autorizados where alumno_id = $1", [alumnoId]);
  assert.equal(aut.length, 0);
  // El QR sigue teniendo solo las 2 presenciales, no la retenida
  const r = await resumen(base.pool, alumnoId);
  assert.equal(r.presenciales, 2);
  assert.equal(r.pagadas, 0);
});

test("un pago nuevo sobre una compra reembolsada crea fila extra sin sobrescribir el reembolso", async () => {
  const rut = rutNuevo();
  const { compraId, paymentId } = await compraPagada(base.pool, { rut, email: "f@ejemplo.cl", cantidad: 2 });
  await base.pool.query("select * from registrar_reembolso($1, 'refunded', 'nuevo-token-reemb')", [paymentId]);

  const pagoNuevo = idPago();
  const extra = await pagar(base.pool, compraId, pagoNuevo);
  assert.equal(extra.resultado, "extra");
  assert.notEqual(extra.compra_id, compraId);

  const { rows: orig } = await base.pool.query("select estado, mp_payment_id from compras where id = $1", [compraId]);
  assert.deepEqual(orig[0], { estado: "reembolsado", mp_payment_id: paymentId });

  const { rows: nueva } = await base.pool.query("select estado, mp_payment_id, origen_id from compras where id = $1", [extra.compra_id]);
  assert.deepEqual(nueva[0], { estado: "pagado", mp_payment_id: pagoNuevo, origen_id: compraId });
});
