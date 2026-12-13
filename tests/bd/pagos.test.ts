import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import {
  compraOnline, compraPagada, crearBase, idPago, pagar, randomUUID, rutNuevo, type BasePrueba,
} from "./base.ts";

let base: BasePrueba;
before(() => { base = crearBase(); });
after(() => { base?.cerrar(); });

test("crearCompra deja la compra pendiente con el monto calculado y el correo en minúsculas", () => {
  const rut = rutNuevo();
  const id = compraOnline(base.motor, { rut, email: "Mamá@Ejemplo.CL", cantidad: 3, precio: 2500 });
  const compra = base.motor.obtenerCompra(id)!;
  assert.equal(compra.estado, "pendiente");
  assert.equal(compra.monto, 7500);
  assert.equal(compra.comprador_email, "mamá@ejemplo.cl");
  assert.equal(base.motor.resumenPorRut(rut)!.pagadas, 0);
});

test("crearCompra respeta el cupo máximo cuando max > 0", () => {
  const local = crearBase();
  try {
    compraOnline(local.motor, { rut: rutNuevo(), cantidad: 4, max: 5 });
    assert.throws(() => compraOnline(local.motor, { rut: rutNuevo(), cantidad: 2, max: 5 }), /AGOTADO/);
    compraOnline(local.motor, { rut: rutNuevo(), cantidad: 1, max: 5 });
  } finally {
    local.cerrar();
  }
});

test("una segunda compra del mismo RUT reutiliza al alumno y conserva su nombre", () => {
  const rut = rutNuevo();
  compraOnline(base.motor, { rut });
  compraOnline(base.motor, { rut, alumnoNombre: "Otro Nombre", curso: "2º Medio B TP" });
  const filas = base.sql.exec<{ nombre: string; curso: string }>("SELECT nombre, curso FROM alumnos WHERE rut = ?", rut);
  assert.equal(filas.length, 1);
  assert.equal(filas[0].nombre, "Alumno Prueba");
});

test("un aviso de pago repetido no cuenta dos veces", () => {
  const rut = rutNuevo();
  const compra = compraOnline(base.motor, { rut, cantidad: 2 });
  const pago = idPago();
  assert.equal(pagar(base.motor, compra, pago).resultado, "nuevo");
  assert.equal(pagar(base.motor, compra, pago).resultado, "duplicado");
  assert.equal(pagar(base.motor, compra, pago).resultado, "duplicado");
  assert.equal(base.motor.resumenPorRut(rut)!.pagadas, 2);
});

test("el mismo link pagado dos veces se registra como compra extra (no se pierde dinero)", () => {
  const rut = rutNuevo();
  const compra = compraOnline(base.motor, { rut, cantidad: 2 });
  pagar(base.motor, compra);
  const extra = pagar(base.motor, compra);
  assert.equal(extra.resultado, "extra");
  assert.notEqual(extra.compra_id, compra);
  const fila = base.motor.obtenerCompra(extra.compra_id!)!;
  assert.equal(fila.origen_id, compra);
  assert.equal(fila.estado, "pagado");
  assert.equal(base.motor.resumenPorRut(rut)!.pagadas, 4);
});

test("un pago de una compra inexistente no registra nada", () => {
  assert.equal(pagar(base.motor, randomUUID()).resultado, "no_existe");
});

test("dos avisos seguidos del mismo pago dejan una sola compra pagada", () => {
  const rut = rutNuevo();
  const compra = compraOnline(base.motor, { rut });
  const pago = idPago();
  const resultados = [pagar(base.motor, compra, pago), pagar(base.motor, compra, pago)];
  const estados = resultados.map((r) => r.resultado).sort();
  assert.deepEqual(estados, ["duplicado", "nuevo"]);
  assert.equal(base.motor.resumenPorRut(rut)!.pagadas, 1);
});

// ---------- Correos autorizados por RUT ----------

test("el correo de la primera compra pagada queda autorizado", () => {
  const rut = rutNuevo();
  const { alumnoId } = compraPagada(base.motor, { rut, email: "primero@ejemplo.cl" });
  const filas = base.sql.exec<{ email: string; origen: string }>(
    "SELECT email, origen FROM correos_autorizados WHERE alumno_id = ?",
    alumnoId,
  );
  assert.deepEqual(filas, [{ email: "primero@ejemplo.cl", origen: "primera_compra" }]);
});

test("un pago con otro correo deja el QR retenido; con el autorizado, no", () => {
  const rut = rutNuevo();
  compraPagada(base.motor, { rut, email: "primero@ejemplo.cl" });

  const ajena = compraOnline(base.motor, { rut, email: "otro@ejemplo.cl" });
  pagar(base.motor, ajena);
  const propia = compraOnline(base.motor, { rut, email: "PRIMERO@ejemplo.cl" });
  pagar(base.motor, propia);

  assert.equal(base.motor.obtenerCompra(ajena)!.qr_retenido, true);
  assert.equal(base.motor.obtenerCompra(propia)!.qr_retenido, false);

  const alumnoId = base.motor.resumenPorRut(rut)!.id;
  assert.equal(base.motor.resumenPorId(alumnoId)!.pagadas, 2);

  // Al autorizar el correo desde /admin se libera de inmediato y pasa a sumar
  const { liberadas } = base.motor.agregarCorreoAutorizado(alumnoId, "otro@ejemplo.cl", "admin");
  assert.deepEqual(liberadas, [ajena]);
  assert.equal(base.motor.resumenPorId(alumnoId)!.pagadas, 3);
});

test("quitar un correo autorizado retiene sus compras y rota el QR atómicamente", () => {
  const rut = rutNuevo();
  const { alumnoId } = compraPagada(base.motor, { rut, email: "primero@ejemplo.cl", cantidad: 2 });
  const qrAntes = base.motor.resumenPorId(alumnoId)!.qr_token;

  const { alumno } = base.motor.quitarCorreoAutorizado(alumnoId, "primero@ejemplo.cl", "a".repeat(32));
  assert.equal(alumno!.qr_token, "a".repeat(32));
  assert.notEqual(alumno!.qr_token, qrAntes);
  assert.equal(alumno!.pagadas, 0);
  assert.deepEqual(base.motor.correosAutorizados(alumnoId), []);
});

test("dos primeros pagos con correos distintos autorizan solo uno y retienen el otro", () => {
  const rut = rutNuevo();
  const a = compraOnline(base.motor, { rut, email: "a@ejemplo.cl" });
  const b = compraOnline(base.motor, { rut, email: "b@ejemplo.cl" });
  pagar(base.motor, a);
  pagar(base.motor, b);
  const alumno = base.motor.resumenPorRut(rut)!.id;
  assert.equal(base.motor.correosAutorizados(alumno).length, 1);
  const retenidas = base.sql.exec<{ n: number }>(
    "SELECT COUNT(*) AS n FROM compras WHERE alumno_id = ? AND qr_retenido = 1",
    alumno,
  )[0].n;
  assert.equal(retenidas, 1);
});

// ---------- Venta presencial y POS ----------

function ventaPresencial(compraId: string, rut: string | null, cantidad = 2, ingresar = true) {
  return base.motor.registrarVentaPresencial({
    compraId,
    rut: rut ?? "",
    alumnoNombre: "Alumno",
    curso: "3º Básico A",
    cantidad,
    precio: 15000,
    compradorNombre: "",
    email: "",
    telefono: "",
    medio: "efectivo",
    referencia: "",
    staff: "Caja",
    ingresar,
  });
}

test("una venta presencial enviada dos veces (doble clic) no se duplica", () => {
  const rut = rutNuevo();
  const id = randomUUID();
  assert.equal(ventaPresencial(id, rut).resultado, "nuevo");
  assert.equal(ventaPresencial(id, rut).resultado, "duplicado");
  const r = base.motor.resumenPorRut(rut)!;
  assert.equal(r.presenciales, 2);
  assert.equal(r.ingresados, 2);
  assert.equal(r.pagadas, 0, "la venta presencial es solo ingreso, sin cartón");
});

test("la venta presencial acepta no tener RUT", () => {
  const r = ventaPresencial(randomUUID(), null, 1);
  assert.equal(r.resultado, "nuevo");
  assert.equal(r.alumno_id, null);
});

test("un medio de pago desconocido se rechaza", () => {
  assert.throws(
    () =>
      base.motor.registrarVentaPresencial({
        compraId: randomUUID(),
        rut: "",
        alumnoNombre: "",
        curso: "",
        cantidad: 1,
        precio: 15000,
        compradorNombre: "",
        email: "",
        telefono: "",
        medio: "cheque",
        referencia: "",
        staff: "Caja",
        ingresar: false,
      }),
    /MEDIO_INVALIDO/,
  );
});

test("cobro POS: al aprobarse marca el ingreso y un segundo pago no crea una compra extra", () => {
  const rut = rutNuevo();
  const id = randomUUID();
  base.motor.crearCompraPos({
    terminalId: "terminal-prueba",
    compraId: id,
    rut,
    alumnoNombre: "Alumno",
    curso: "4º Básico B",
    cantidad: 3,
    precio: 15000,
    compradorNombre: "",
    email: "",
    telefono: "",
    staff: "Caja POS",
    ingresar: true,
  });
  const alumno = base.motor.resumenPorRut(rut)!.id;
  assert.equal(base.motor.resumenPorId(alumno)!.ingresados, 0, "pendiente: aún no ingresa");

  assert.equal(pagar(base.motor, id).resultado, "nuevo");
  assert.equal(pagar(base.motor, id).resultado, "duplicado", "una orden POS nunca genera compras extra");

  const r = base.motor.resumenPorId(alumno)!;
  assert.equal(r.presenciales, 3);
  assert.equal(r.ingresados, 3);
});

// ---------- Endurecimiento ----------

test("una compra impaga no fija el nombre/curso del alumno: prevalece la primera compra pagada", () => {
  const rut = rutNuevo();
  compraOnline(base.motor, { rut, alumnoNombre: "Nombre Falso", curso: "7º Básico A", email: "falso@ejemplo.cl" });
  const real = compraOnline(base.motor, { rut, alumnoNombre: "María González", curso: "2º Medio B HC", email: "real@ejemplo.cl" });
  pagar(base.motor, real);
  const alumno = base.motor.resumenPorRut(rut)!;
  assert.equal(alumno.nombre, "María González");
  assert.equal(alumno.curso, "2º Medio B HC");

  const segunda = compraOnline(base.motor, { rut, alumnoNombre: "Otro Nombre", curso: "3º Medio A TP", email: "real@ejemplo.cl" });
  pagar(base.motor, segunda);
  const despues = base.motor.resumenPorRut(rut)!;
  assert.equal(despues.nombre, "María González");
  assert.equal(despues.curso, "2º Medio B HC");
});

test("si ya existe una venta presencial sin correo, una compra online posterior queda retenida", () => {
  const rut = rutNuevo();
  ventaPresencial(randomUUID(), rut, 2, false);
  const online = compraOnline(base.motor, { rut, email: "extrano@ejemplo.cl" });
  pagar(base.motor, online);
  assert.equal(base.motor.obtenerCompra(online)!.qr_retenido, true);
  const alumno = base.motor.resumenPorRut(rut)!;
  assert.deepEqual(base.motor.correosAutorizados(alumno.id), []);
  assert.equal(alumno.presenciales, 2);
  assert.equal(alumno.pagadas, 0);
});

test("un pago nuevo sobre una compra reembolsada crea fila extra sin sobrescribir el reembolso", () => {
  const rut = rutNuevo();
  const { compraId, paymentId } = compraPagada(base.motor, { rut, email: "f@ejemplo.cl", cantidad: 2 });
  base.motor.registrarReembolso(paymentId, "refunded", "b".repeat(32));

  const pagoNuevo = idPago();
  const extra = pagar(base.motor, compraId, pagoNuevo);
  assert.equal(extra.resultado, "extra");
  assert.notEqual(extra.compra_id, compraId);

  const orig = base.motor.obtenerCompra(compraId)!;
  assert.equal(orig.estado, "reembolsado");
  assert.equal(orig.mp_payment_id, paymentId);

  const nueva = base.motor.obtenerCompra(extra.compra_id!)!;
  assert.equal(nueva.estado, "pagado");
  assert.equal(nueva.mp_payment_id, pagoNuevo);
  assert.equal(nueva.origen_id, compraId);
});
