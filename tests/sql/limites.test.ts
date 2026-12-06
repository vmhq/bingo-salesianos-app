// Login, límite de peticiones, idempotencia de correos y cierre de sesiones.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { crearBase, type BasePrueba } from "./base.ts";

let base: BasePrueba;
before(async () => { base = await crearBase(); });
after(async () => { await base?.cerrar(); });

async function uno<T>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await base.pool.query(sql, params);
  return Object.values(rows[0])[0] as T;
}

// ---------- Login ----------

test("login: tras 10 intentos la IP queda bloqueada y un login correcto la libera", async () => {
  for (let i = 0; i < 10; i++) assert.equal(await uno("select intento_login('1.1.1.1')"), "ok");
  assert.equal(await uno("select intento_login('1.1.1.1')"), "bloqueado_ip");
  assert.equal(await uno("select intento_login('2.2.2.2')"), "ok", "otra IP no se ve afectada");

  await base.pool.query("select login_exitoso('1.1.1.1')");
  assert.equal(await uno("select intento_login('1.1.1.1')"), "ok");
});

test("login: el límite global frena ataques desde muchas IP", async () => {
  // Límite global bajo para la prueba (ya hay intentos de la prueba anterior en la ventana)
  const resultados: string[] = [];
  for (let i = 0; i < 30; i++) resultados.push(await uno("select intento_login($1, 10, 20)", [`9.9.9.${i}`]));
  assert.ok(resultados.includes("bloqueado_global"));
  assert.equal(resultados.at(-1), "bloqueado_global");
});

test("login: intentos en paralelo no saltan el límite por IP", async () => {
  const r = await Promise.all(Array.from({ length: 25 }, () => uno<string>("select intento_login('3.3.3.3', 10, 1000)")));
  assert.equal(r.filter((x) => x === "ok").length, 10);
});

// ---------- Límite de peticiones ----------

test("permitir_peticion corta al llegar al máximo, por clave", async () => {
  const r = [];
  for (let i = 0; i < 5; i++) r.push(await uno("select permitir_peticion('checkout:5.5.5.5', 3, 10)"));
  assert.deepEqual(r, [true, true, true, false, false]);
  assert.equal(await uno("select permitir_peticion('checkout:6.6.6.6', 3, 10)"), true);
});

test("permitir_peticion: una ráfaga en paralelo no salta el límite", async () => {
  const r = await Promise.all(Array.from({ length: 20 }, () => uno<boolean>("select permitir_peticion('rafaga', 5, 10)")));
  assert.equal(r.filter(Boolean).length, 5);
});

// ---------- Correos (un envío por clave) ----------

test("reservar_correo: un solo proceso envía cada correo", async () => {
  assert.equal(await uno("select reservar_correo('entrada-1')"), "reservado");
  assert.equal(await uno("select reservar_correo('entrada-1')"), "en_curso");
  await base.pool.query("select terminar_correo('entrada-1', true, 'cloudflare')");
  assert.equal(await uno("select reservar_correo('entrada-1')"), "enviado");
});

test("reservar_correo: un envío fallido libera la clave para reintentar", async () => {
  assert.equal(await uno("select reservar_correo('entrada-2')"), "reservado");
  await base.pool.query("select terminar_correo('entrada-2', false)");
  assert.equal(await uno("select reservar_correo('entrada-2')"), "reservado");
});

test("reservar_correo: una reserva colgada se retoma pasado el plazo", async () => {
  assert.equal(await uno("select reservar_correo('entrada-3')"), "reservado");
  await base.pool.query("update correos_enviados set reservado_at = now() - interval '5 minutes' where clave = 'entrada-3'");
  assert.equal(await uno("select reservar_correo('entrada-3', 2)"), "reservado");
  assert.equal(await uno("select reservar_correo('entrada-3', 2)"), "en_curso");
});

test("reservar_correo: varios procesos a la vez, solo uno reserva", async () => {
  const r = await Promise.all(Array.from({ length: 8 }, () => uno<string>("select reservar_correo('entrada-4')")));
  assert.equal(r.filter((x) => x === "reservado").length, 1);
});

// ---------- Sesiones ----------

test("cerrar_todas_las_sesiones sube la versión de sesión", async () => {
  const v1 = await uno<number>("select cerrar_todas_las_sesiones('admin')");
  const v2 = await uno<number>("select cerrar_todas_las_sesiones('admin')");
  assert.equal(v2, v1 + 1);
  assert.equal(await uno("select valor::text::int from configuracion where clave = 'sesion_version'"), v2);
});
