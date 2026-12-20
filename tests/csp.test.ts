import { test } from "node:test";
import assert from "node:assert/strict";
import { nonceDePolitica, nuevoNonce, politicaCsp } from "../src/lib/csp.ts";

function directiva(politica: string, nombre: string): string[] {
  const d = politica.split("; ").find((x) => x.startsWith(`${nombre} `));
  assert.ok(d, `falta ${nombre}`);
  return d.split(" ").slice(1);
}

test("con nonce: solo corren scripts con el nonce o cargados por ellos", () => {
  const nonce = nuevoNonce();
  const scripts = directiva(politicaCsp({ nonce }), "script-src");
  assert.equal(scripts[0], `'nonce-${nonce}'`);
  assert.ok(scripts.includes("'strict-dynamic'"), "con 'strict-dynamic' los navegadores modernos ignoran 'unsafe-inline' y los orígenes");
  assert.ok(!scripts.includes("'unsafe-eval'"));
});

test("el nonce es aleatorio, de 128 bits y Next.js lo puede extraer de la política", () => {
  const a = nuevoNonce();
  assert.notEqual(a, nuevoNonce());
  assert.equal(atob(a).length, 16);
  assert.equal(nonceDePolitica(politicaCsp({ nonce: a })), a);
  assert.equal(nonceDePolitica(politicaCsp()), undefined);
  assert.equal(nonceDePolitica(null), undefined);
});

test("respaldo sin nonce y 'unsafe-eval' solo en desarrollo", () => {
  assert.ok(!directiva(politicaCsp(), "script-src").includes("'unsafe-eval'"));
  assert.ok(directiva(politicaCsp({ desarrollo: true }), "script-src").includes("'unsafe-eval'"));
});

test("mantiene las demás protecciones", () => {
  const p = politicaCsp({ nonce: nuevoNonce() });
  assert.deepEqual(directiva(p, "frame-ancestors"), ["'none'"]);
  assert.deepEqual(directiva(p, "object-src"), ["'none'"]);
  assert.deepEqual(directiva(p, "base-uri"), ["'self'"]);
  assert.deepEqual(directiva(p, "frame-src"), ["https://challenges.cloudflare.com"]);
});
