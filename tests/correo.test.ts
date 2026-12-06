import { test } from "node:test";
import assert from "node:assert/strict";
import { correoVigente, datosReenvio, esPrimeraCompraPagada, qrVisibleEnRetorno, VENTANA_QR_RETORNO_MIN } from "../src/lib/correo.ts";

test("un correo quitado o ausente deja de estar vigente", () => {
  assert.equal(correoVigente("a@b.cl", ["a@b.cl", "c@d.cl"]), true);
  assert.equal(correoVigente("A@B.cl", ["a@b.cl"]), true);
  assert.equal(correoVigente("a@b.cl", ["c@d.cl"]), false);
  assert.equal(correoVigente("a@b.cl", []), false);
  assert.equal(correoVigente(null, ["a@b.cl"]), false);
});

test("solo la primera compra pagada del RUT muestra el QR en la página de retorno", () => {
  const a = { id: "a", pagado_at: "2027-01-01T10:00:00Z" };
  const b = { id: "b", pagado_at: "2027-01-02T10:00:00+00:00" };
  assert.equal(esPrimeraCompraPagada(a, [a]), true);
  assert.equal(esPrimeraCompraPagada(a, [a, b]), true);
  assert.equal(esPrimeraCompraPagada(b, [a, b]), false);
  // empate o fecha desconocida: no se muestra
  assert.equal(esPrimeraCompraPagada(b, [b, { id: "c", pagado_at: b.pagado_at }]), false);
  assert.equal(esPrimeraCompraPagada(b, [b, { id: "c", pagado_at: null }]), false);
  assert.equal(esPrimeraCompraPagada({ id: "a", pagado_at: null }, []), false);
});

test("datosReenvio funciona tanto con compra propia como para correo autorizado en /admin sin compra", () => {
  assert.deepEqual(
    datosReenvio({ comprador_nombre: "Ana", cantidad: 2, tipo_entrada: "carton" }),
    { compradorNombre: "Ana", cantidadCompra: 2, tipo: "carton" },
  );
  assert.deepEqual(datosReenvio(undefined), { compradorNombre: "", cantidadCompra: 0 });
});

test("qrVisibleEnRetorno solo muestra el QR dentro de la ventana tras pagar la primera compra", () => {
  const t0 = Date.parse("2027-01-01T10:00:00Z");
  const a = { id: "a", pagado_at: new Date(t0).toISOString() };
  const b = { id: "b", pagado_at: new Date(t0 + 60_000).toISOString() };
  assert.equal(qrVisibleEnRetorno(a, [a], t0 + 5 * 60_000), true);
  assert.equal(qrVisibleEnRetorno(a, [a], t0 + VENTANA_QR_RETORNO_MIN * 60_000), true);
  assert.equal(qrVisibleEnRetorno(a, [a], t0 + (VENTANA_QR_RETORNO_MIN + 1) * 60_000), false);
  assert.equal(qrVisibleEnRetorno(b, [a, b], t0 + 2 * 60_000), false);
});
