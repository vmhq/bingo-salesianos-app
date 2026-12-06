import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CRON_COMPLETO, CRON_RAPIDO, OPCIONES, modoPorCron, modoPorParametro,
} from "../src/lib/conciliacion.ts";

test("cada Cron Trigger elige su modo; uno desconocido usa el completo", () => {
  assert.equal(modoPorCron(CRON_RAPIDO), "rapido");
  assert.equal(modoPorCron(CRON_COMPLETO), "completo");
  assert.equal(modoPorCron("0 9 * * *"), "completo");
  assert.equal(modoPorCron(undefined), "completo");
});

test("la ruta del cron usa el completo salvo que pidan el rápido (Vercel no manda parámetro)", () => {
  assert.equal(modoPorParametro("rapido"), "rapido");
  assert.equal(modoPorParametro(null), "completo");
  assert.equal(modoPorParametro("cualquiera"), "completo");
});

test("wrangler.jsonc programa exactamente los dos crons de conciliacion.ts", () => {
  const texto = readFileSync(join(import.meta.dirname, "../wrangler.jsonc"), "utf8")
    .split("\n").filter((l) => !l.trim().startsWith("//")).join("\n"); // sin comentarios
  const crons = (JSON.parse(texto) as { triggers: { crons: string[] } }).triggers.crons;
  assert.deepEqual([...crons].sort(), [CRON_COMPLETO, CRON_RAPIDO].sort());
});

test("el completo no cae en un minuto del rápido (no corren los dos a la vez)", () => {
  const [minuto] = CRON_COMPLETO.split(" ");
  const paso = Number(CRON_RAPIDO.split(" ")[0].replace("*/", ""));
  assert.notEqual(Number(minuto) % paso, 0);
});

test("el rápido mira menos hacia atrás y consulta menos que el completo", () => {
  const { rapido, completo } = OPCIONES;
  assert.ok(rapido.horasCompras < completo.horasCompras);
  assert.ok(rapido.maxCompras < completo.maxCompras);
  assert.ok(rapido.maxCorreos < completo.maxCorreos);
  assert.notEqual(rapido.horasCorreos, null, "el rápido no reintenta correos viejos");
  assert.equal(completo.horasCompras, 72, "el completo sigue revisando 3 días, como antes");
});
