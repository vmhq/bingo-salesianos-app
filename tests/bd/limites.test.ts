// Login, límite de peticiones, idempotencia de correos y cierre de sesiones.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { crearBase, type BasePrueba } from "./base.ts";

let base: BasePrueba;
before(() => { base = crearBase(); });
after(() => { base?.cerrar(); });

// ---------- Login ----------

test("login: tras 10 intentos la IP queda bloqueada y un login correcto la libera", () => {
  for (let i = 0; i < 10; i++) assert.equal(base.motor.intentoLogin("1.1.1.1"), "ok");
  assert.equal(base.motor.intentoLogin("1.1.1.1"), "bloqueado_ip");
  assert.equal(base.motor.intentoLogin("2.2.2.2"), "ok", "otra IP no se ve afectada");

  base.motor.loginExitoso("1.1.1.1");
  assert.equal(base.motor.intentoLogin("1.1.1.1"), "ok");
});

test("login: el límite global frena ataques desde muchas IP", () => {
  const resultados: string[] = [];
  for (let i = 0; i < 30; i++) resultados.push(base.motor.intentoLogin(`9.9.9.${i}`, 10, 20));
  assert.ok(resultados.includes("bloqueado_global"));
  assert.equal(resultados.at(-1), "bloqueado_global");
});

test("login: 25 intentos seguidos solo permiten 10 por IP", () => {
  const r = Array.from({ length: 25 }, () => base.motor.intentoLogin("3.3.3.3", 10, 1000));
  assert.equal(r.filter((x) => x === "ok").length, 10);
});

// ---------- Límite de peticiones ----------

test("permitirPeticion corta al llegar al máximo, por clave", () => {
  const r = Array.from({ length: 5 }, () => base.motor.permitirPeticion("checkout:5.5.5.5", 3, 10));
  assert.deepEqual(r, [true, true, true, false, false]);
  assert.equal(base.motor.permitirPeticion("checkout:6.6.6.6", 3, 10), true);
});

test("permitirPeticion: una ráfaga de 20 peticiones solo deja pasar 5", () => {
  const r = Array.from({ length: 20 }, () => base.motor.permitirPeticion("rafaga", 5, 10));
  assert.equal(r.filter(Boolean).length, 5);
});

// ---------- Correos (un envío por clave) ----------

test("reservarCorreo: un solo proceso envía cada correo", () => {
  assert.equal(base.motor.reservarCorreo("entrada-1"), "reservado");
  assert.equal(base.motor.reservarCorreo("entrada-1"), "en_curso");
  base.motor.terminarCorreo("entrada-1", true, "cloudflare");
  assert.equal(base.motor.reservarCorreo("entrada-1"), "enviado");
});

test("reservarCorreo: un envío fallido libera la clave para reintentar", () => {
  assert.equal(base.motor.reservarCorreo("entrada-2"), "reservado");
  base.motor.terminarCorreo("entrada-2", false);
  assert.equal(base.motor.reservarCorreo("entrada-2"), "reservado");
});

test("reservarCorreo: una reserva colgada se retoma pasado el plazo", () => {
  assert.equal(base.motor.reservarCorreo("entrada-3"), "reservado");
  const hace5Min = new Date(Date.now() - 5 * 60_000).toISOString();
  base.sql.exec("UPDATE correos_enviados SET reservado_at = ? WHERE clave = 'entrada-3'", hace5Min);
  assert.equal(base.motor.reservarCorreo("entrada-3", 2), "reservado");
  assert.equal(base.motor.reservarCorreo("entrada-3", 2), "en_curso");
});

test("reservarCorreo: 8 intentos seguidos, solo uno reserva", () => {
  const r = Array.from({ length: 8 }, () => base.motor.reservarCorreo("entrada-4"));
  assert.equal(r.filter((x) => x === "reservado").length, 1);
});

// ---------- Sesiones ----------

test("cerrarTodasLasSesiones sube la versión de sesión", () => {
  const v1 = base.motor.cerrarTodasLasSesiones("admin");
  const v2 = base.motor.cerrarTodasLasSesiones("admin");
  assert.equal(v2, v1 + 1);
  assert.equal(base.motor.obtenerConfiguracion("sesion_version"), v2);
});
