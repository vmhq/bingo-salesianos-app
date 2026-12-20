// Login, límite de peticiones, idempotencia de correos y cierre de sesiones.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { crearBase, type BasePrueba } from "./base.ts";

let base: BasePrueba;
before(() => { base = crearBase(); });
after(() => { base?.cerrar(); });

// ---------- Login ----------

test("login: tras 10 intentos la IP queda bloqueada; otra IP no se ve afectada", () => {
  for (let i = 0; i < 10; i++) assert.equal(base.motor.intentoLogin("1.1.1.1"), "ok");
  assert.equal(base.motor.intentoLogin("1.1.1.1"), "bloqueado_ip");
  assert.equal(base.motor.intentoLogin("2.2.2.2"), "ok", "otra IP no se ve afectada");
});

test("login: un acierto descuenta solo su intento, no los fallidos anteriores", () => {
  for (let i = 0; i < 4; i++) assert.equal(base.motor.intentoLogin("4.4.4.4"), "ok"); // 3 fallidos + 1 correcto
  base.motor.loginExitoso("4.4.4.4");
  // Quedan 3 fallidos: caben 7 intentos más antes del bloqueo
  for (let i = 0; i < 7; i++) assert.equal(base.motor.intentoLogin("4.4.4.4"), "ok");
  assert.equal(base.motor.intentoLogin("4.4.4.4"), "bloqueado_ip");
});

test("login: alternar aciertos de staff no permite intentos ilimitados contra admin", () => {
  let fallidos = 0;
  let bloqueado = false;
  for (let ronda = 0; ronda < 50 && !bloqueado; ronda++) {
    for (let i = 0; i < 9; i++) {
      if (base.motor.intentoLogin("6.6.6.6", 10, 1000) !== "ok") { bloqueado = true; break; }
      fallidos++;
    }
    if (bloqueado) break;
    if (base.motor.intentoLogin("6.6.6.6", 10, 1000) !== "ok") { bloqueado = true; break; }
    base.motor.loginExitoso("6.6.6.6"); // login correcto con la clave de staff
  }
  assert.ok(bloqueado, "la IP termina bloqueada");
  assert.ok(fallidos <= 10, `como máximo 10 intentos fallidos por ventana (hubo ${fallidos})`);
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

test("revocarSesion invalida solo esa sesión y es idempotente", () => {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const version = Number(base.motor.obtenerConfiguracion("sesion_version"));
  assert.deepEqual(base.motor.estadoSesion("a".repeat(32)), { version, revocada: false });

  base.motor.revocarSesion("a".repeat(32), exp);
  base.motor.revocarSesion("a".repeat(32), exp);
  assert.deepEqual(base.motor.estadoSesion("a".repeat(32)), { version, revocada: true });
  assert.deepEqual(base.motor.estadoSesion("b".repeat(32)), { version, revocada: false }, "otra sesión sigue vigente");
});

test("revocarSesion limpia las revocaciones ya vencidas", () => {
  const ahora = Math.floor(Date.now() / 1000);
  base.motor.revocarSesion("c".repeat(32), ahora - 10); // cookie que ya venció
  base.motor.revocarSesion("d".repeat(32), ahora + 3600);
  assert.equal(base.motor.estadoSesion("c".repeat(32)).revocada, false, "la vencida se borró (su cookie ya no sirve)");
  assert.equal(base.motor.estadoSesion("d".repeat(32)).revocada, true);
});

// ---------- Alertas del panel ----------

test("el rechazo de un correo no autorizado aparece como alerta en el panel", () => {
  base.motor.registrarEvento("checkout", null, "correo_no_autorizado", { rut: "12345678-5", email: "otro@correo.cl" });
  const hace = new Date(Date.now() - 3600_000).toISOString();
  const panel = base.motor.datosPanelAdmin("", hace, hace);
  const alerta = panel.eventos.find((e) => e.resultado === "correo_no_autorizado");
  assert.ok(alerta, "se lista entre las alertas");
  assert.equal((alerta.detalle as { rut: string }).rut, "12345678-5");
});
