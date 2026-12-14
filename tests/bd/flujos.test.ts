// Ejecuta los handlers reales con SQLite en memoria. Solo se simulan sesión, red y bindings.
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { adaptarMotorAsync } from "../../src/bd/cliente.ts";
import { compraOnline, compraPagada, crearBase, randomUUID, rutNuevo } from "./base.ts";

const { mock } = require("bun:test");
let base = crearBase();
const cliente = () => adaptarMotorAsync(base.motor);
mock.module("server-only", () => ({}));
mock.module("../../src/lib/sesion.ts", () => ({ rolActual: async () => "staff", exigirRol: async () => true }));
mock.module("../../src/lib/db.ts", () => ({
  db: cliente,
  resumenPorToken: (token: string) => cliente().resumenPorToken(token),
  resumenPorRut: (rut: string) => cliente().resumenPorRut(rut),
  registrarEvento: (...args: Parameters<typeof base.motor.registrarEvento>) => cliente().registrarEvento(...args),
  resumenPorId: (id: string) => cliente().resumenPorId(id),
  correosAutorizados: (id: string) => cliente().correosAutorizados(id),
}));
mock.module("../../src/lib/config.ts", () => ({
  config: {
    mpAccessToken: () => "prueba", emailProveedor: () => "resend", resendKey: () => "prueba",
    emailFrom: () => "test@ejemplo.cl", emailReplyTo: () => "", evento: { nombre: "Bingo" },
    baseUrl: "https://ejemplo.cl",
  },
}));

const { POST: cobrar } = await import("../../src/app/api/staff/pos/cobrar/route.ts");
const { GET: estado } = await import("../../src/app/api/staff/pos/estado/route.ts");
const { POST: cancelar } = await import("../../src/app/api/staff/pos/cancelar/route.ts");
const { POST: manual } = await import("../../src/app/api/staff/venta-presencial/route.ts");
const { POST: consultar } = await import("../../src/app/api/staff/consultar/route.ts");
const { POST: entregar } = await import("../../src/app/api/staff/entregar/route.ts");
const { procesarOrden } = await import("../../src/lib/point.ts");
const { procesarPago, enviarCorreoCompra, conciliarTodo } = await import("../../src/lib/pagos.ts");
const fetchOriginal = globalThis.fetch;
function red(fn: (url: string, init?: RequestInit) => Promise<Response>) {
  globalThis.fetch = fn as typeof fetch;
}

beforeEach(() => {
  base.cerrar();
  base = crearBase();
  red(async () => { throw new Error("Llamada de red inesperada"); });
});
after(() => {
  base.cerrar();
  globalThis.fetch = fetchOriginal;
  mock.restore();
});

const peticion = (datos: object) => new Request("https://ejemplo.cl", { method: "POST", body: JSON.stringify(datos) });
const venta = () => ({ id: randomUUID(), cantidad: 1, ingresar: true, puesto: "  Ana   Pérez " });
const point = () => ({ ...venta(), terminalId: "terminal-prueba" });
const orden = (id: string) => ({ id: "orden1", external_reference: id, total_amount: "15000", status: "processed" });
const pago = (id: string) => ({ id: 123, external_reference: id, currency_id: "CLP", transaction_amount: 15000, status: "approved" });

test("la puerta exige nombre para el QR y el registro, y distingue operadores con el mismo rol", async () => {
  const rut = "12345678-5";
  const { alumnoId } = compraPagada(base.motor, { rut, cantidad: 2 });
  const codigo = base.motor.resumenPorId(alumnoId)!.qr_token;
  const datos = { alumnoId, cartones: 1, personas: 1 };
  for (const puesto of [undefined, "   ", "123", "A", "An", "Á ñ-1", "A".repeat(31)]) {
    assert.equal((await consultar(peticion({ codigo, puesto }))).status, 400);
    assert.equal((await entregar(peticion({ ...datos, operacionId: randomUUID(), puesto }))).status, 400);
  }
  const porRut = await consultar(peticion({ rut }));
  assert.equal((await porRut.json()).estado, "ok");
  for (const puesto of ["  Ana   Pérez ", "José"]) {
    const consulta = await consultar(peticion({ codigo, puesto }));
    assert.equal((await consulta.json()).estado, "ok");
    assert.equal((await entregar(peticion({ ...datos, operacionId: randomUUID(), puesto }))).status, 200);
  }
  const { entregas, ingresos } = base.motor.exportarRespaldo();
  for (const filas of [entregas, ingresos]) {
    assert.deepEqual(filas.map((fila) => fila.staff), ["staff:Ana Pérez", "staff:José"]);
  }
});

test("la API de puerta exige un identificador y tolera el reenvío parcial", async () => {
  const { alumnoId } = compraPagada(base.motor, { rut: rutNuevo(), cantidad: 2 });
  const datos = { alumnoId, cartones: 1, personas: 1, puesto: "Ana" };
  assert.equal((await entregar(peticion(datos))).status, 400);
  const solicitud = { ...datos, operacionId: randomUUID() };
  for (let i = 0; i < 2; i++) {
    const respuesta = await entregar(peticion(solicitud));
    assert.equal(respuesta.status, 200);
    assert.equal((await respuesta.json()).entregadas, 1);
  }
  assert.equal((await entregar(peticion({ ...solicitud, personas: 2 }))).status, 409);
});

test("toda venta presencial exige el nombre del operador antes de crear la compra", async () => {
  for (const puesto of [undefined, "   ", "123", "An", "Á ñ-1", "A".repeat(31)]) {
    for (const medio of ["efectivo", "pos"]) {
      assert.equal((await manual(peticion({ ...venta(), medio, puesto }))).status, 400);
    }
    assert.equal((await cobrar(peticion({ ...point(), puesto }))).status, 400);
  }
  assert.equal(base.motor.exportarRespaldo().compras.length, 0);
});

test("no se permiten ventas con ingreso diferido sin RUT en ninguno de los canales", async () => {
  assert.equal((await manual(peticion({ ...venta(), medio: "efectivo", ingresar: false }))).status, 400);
  assert.equal((await cobrar(peticion({ ...point(), ingresar: false }))).status, 400);
  assert.equal(base.motor.exportarRespaldo().compras.length, 0);
});

test("un reintento manual usa el monto original y rechaza cambios de cantidad o medio", async () => {
  const datos = { ...venta(), medio: "efectivo" };
  assert.equal((await manual(peticion(datos))).status, 200);
  assert.equal(base.motor.obtenerCompra(datos.id)?.registrado_por, "staff:Ana Pérez");
  base.motor.guardarConfiguracion("precio_presencial", 20000, "admin");
  const respuesta = await (await manual(peticion(datos))).json();
  assert.equal(respuesta.duplicado, true);
  assert.equal(respuesta.monto, 15000);
  assert.equal(respuesta.ingresar, true);
  assert.equal((await manual(peticion({ ...datos, cantidad: 3 }))).status, 409);
  assert.equal((await cobrar(peticion({ ...datos, terminalId: "terminal1" }))).status, 409);
  assert.equal(base.motor.exportarRespaldo().ingresos.length, 1);
});

test("un timeout conserva la operación Point, la clave y el cuerpo del cobro original", async () => {
  const datos = point();
  const llamadas: RequestInit[] = [];
  red(async (_, init) => {
    llamadas.push(init!);
    if (llamadas.length === 1) throw new Error("timeout");
    return Response.json(orden(datos.id));
  });
  assert.equal((await cobrar(peticion(datos))).status, 502);
  assert.equal(base.motor.obtenerCompra(datos.id)?.estado, "pendiente");
  assert.equal(base.motor.obtenerCompra(datos.id)?.registrado_por, "staff:Ana Pérez");
  base.motor.guardarConfiguracion("precio_presencial", 19000, "admin");
  assert.equal((await cobrar(peticion({ ...datos, terminalId: "otro-terminal" }))).status, 409);
  assert.equal((await cobrar(peticion({ recuperarId: datos.id }))).status, 200);
  assert.equal((await cobrar(peticion(datos))).status, 200);
  assert.equal(llamadas.length, 2);
  for (const init of llamadas) {
    assert.equal(new Headers(init.headers).get("X-Idempotency-Key"), "pos-" + datos.id);
    assert.equal(init.body, llamadas[0].body);
  }
  assert.equal(base.motor.obtenerCompra(datos.id)?.monto, 15000);
});

test("si el webhook ganó la carrera, un error tardío de creación nunca expira la venta", async () => {
  const datos = point();
  red(async () => {
    await procesarOrden(orden(datos.id), "webhook");
    return Response.json({}, { status: 400 });
  });
  assert.equal((await cobrar(peticion(datos))).status, 200);
  const compra = base.motor.obtenerCompra(datos.id);
  assert.equal(compra?.mp_order_id, "orden1");
  assert.equal(compra?.estado, "pagado");
  assert.equal(base.motor.exportarRespaldo().ingresos.length, 1);
});

for (const primero of ["payment", "order", "reembolso"]) {
  test(`reembolso de Point cuando llega primero ${primero}`, async () => {
    const datos = point();
    red(async () => Response.json(orden(datos.id)));
    await cobrar(peticion(datos));
    const o = orden(datos.id);
    const p = pago(datos.id);
    if (primero === "payment") {
      await procesarPago(p, "webhook");
      await procesarOrden(o, "webhook");
      await procesarOrden({ ...o, status: "refunded" }, "webhook");
    } else {
      if (primero === "order") await procesarOrden(o, "webhook");
      await procesarPago({ ...p, status: "refunded" }, "webhook");
    }
    assert.equal(base.motor.obtenerCompra(datos.id)?.estado, "reembolsado");
    assert.equal(await procesarOrden(o, "webhook"), "cancelado");
    await procesarPago(p, "webhook");
    assert.equal(base.motor.obtenerCompra(datos.id)?.estado, "reembolsado");
    assert.equal(base.motor.exportarRespaldo().ingresos.length, primero === "reembolso" ? 0 : 1);
  });
}

test("las órdenes POS expiradas no ocupan el cupo de conciliación rápida", async () => {
  const m = base.motor;
  for (let i = 0; i < 50; i++) {
    const datos = point();
    red(async () => Response.json({ id: String(i) }));
    await cobrar(peticion(datos));
    m.marcarCompraExpirada(datos.id, "expired");
  }
  const id = compraOnline(m, { rut: rutNuevo() });
  m.guardarPreferenciaMP(id, "preferencia");
  red(async (url) => {
    assert.equal(new URL(url).searchParams.get("external_reference"), id);
    return Response.json({ results: [] });
  });
  assert.equal((await conciliarTodo("rapido")).revisadas, 1);
});

test("al reautorizar el correo se envía el QR nuevo y se puede reintentar si falla", async () => {
  const m = base.motor;
  const email = "familia@ejemplo.cl";
  const { alumnoId, compraId } = compraPagada(m, { rut: rutNuevo(), email });
  const claves: string[] = [];
  red(async (_, init) => {
    claves.push(new Headers(init?.headers).get("Idempotency-Key")!);
    return Response.json({ id: "prueba" });
  });
  assert.equal(await enviarCorreoCompra(compraId), true);
  const viejo = m.resumenPorId(alumnoId)!.qr_token;
  m.quitarCorreoAutorizado(alumnoId, email, "b".repeat(32));
  m.agregarCorreoAutorizado(alumnoId, email);
  m.marcarCorreoEnviado(compraId, viejo);
  assert.equal(m.obtenerCompra(compraId)?.email_enviado_at, null);
  assert.equal(m.comprasSinCorreo(null, 10).length, 1);
  await enviarCorreoCompra(compraId);
  await enviarCorreoCompra(compraId);
  assert.equal(claves.length, 2);
  assert.notEqual(claves[0], claves[1]);
  assert.ok(!claves[0].includes(viejo));
  assert.equal(m.comprasSinCorreo(null, 10).length, 0);
});

test("el contador de correos del panel coincide con la cola de ventas presenciales", async () => {
  const m = base.motor;
  const datos = { ...venta(), rut: "12345678-5", medio: "efectivo", email: "familia@ejemplo.cl" };
  red(async () => Response.json({ id: "correo" }));
  await manual(peticion(datos));
  base.sql.exec("UPDATE compras SET email_enviado_at = NULL WHERE id = ?", datos.id);
  m.registrarErrorCorreo(datos.id, "fallo de envío");
  assert.equal(m.estadisticas(30, "2000", "2100").correos_fallidos, 1);
  assert.equal(m.comprasSinCorreo(null, 10).length, 1);
});

test("una orden incierta se consulta sin crear cobros y pasado el plazo ya no se reenvía", async () => {
  const datos = point();
  const consultar = async () => (await estado(new Request("https://ejemplo.cl?compra=" + datos.id))).json();
  let llamadas = 0;
  red(async () => {
    llamadas++;
    return Response.json({}, { status: 503 });
  });
  assert.equal((await cobrar(peticion(datos))).status, 502);
  assert.equal((await consultar()).recuperable, true);
  base.sql.exec("UPDATE compras SET created_at = '2000-01-01T00:00:00.000Z' WHERE id = ?", datos.id);
  assert.equal((await consultar()).recuperable, false);
  assert.equal((await cobrar(peticion({ recuperarId: datos.id }))).status, 409);
  assert.equal(llamadas, 1);
});

test("una cancelación incierta no invalida un pago recibido después", async () => {
  const datos = point();
  red(async () => Response.json({ id: "orden1" }));
  await cobrar(peticion(datos));
  red(async (url) => {
    if (url.endsWith("/cancel")) return new Response(null, { status: 202 });
    throw new Error("timeout");
  });
  const resultado = await (await cancelar(peticion({ compra: datos.id }))).json();
  assert.equal(resultado.estado, "cancelacion_solicitada");
  assert.equal(base.motor.obtenerCompra(datos.id)?.estado, "pendiente");
  await procesarOrden(orden(datos.id), "webhook");
  assert.equal(base.motor.obtenerCompra(datos.id)?.estado, "pagado");
});

test("el rechazo inicial definitivo permite iniciar otra venta sin expirar la ya pagada", async () => {
  const datos = point();
  red(async () => Response.json({}, { status: 400 }));
  const r = await cobrar(peticion(datos));
  assert.equal((await r.json()).rechazado, true);
  assert.equal(base.motor.obtenerCompra(datos.id)?.estado, "expirado");
  const { compraId } = compraPagada(base.motor, { rut: rutNuevo() });
  base.motor.marcarCompraExpirada(compraId);
  assert.equal(base.motor.obtenerCompra(compraId)?.estado, "pagado");
});
