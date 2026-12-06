// Base de datos de prueba para las funciones SQL de supabase/migrations.
//
// Cada archivo de prueba crea su propia base (bingo_prueba_<aleatorio>), le aplica todas las
// migraciones en orden (0001→N, igual que en producción) y la borra al terminar. Así los archivos
// corren en paralelo sin pisarse y, de paso, se comprueba que las migraciones aplican limpias.
//
// Necesita DATABASE_URL_PRUEBAS apuntando a un Postgres LOCAL (ver README, "Pruebas de la base").
// Se niega a correr contra otro host: crea y borra bases, nunca debe tocar Supabase.

import { readdir, readFile } from "node:fs/promises";
import { randomBytes, randomUUID } from "node:crypto";
import { join } from "node:path";
import pg from "pg";

const MIGRACIONES = join(import.meta.dirname, "../../supabase/migrations");
const HOSTS_LOCALES = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
// En GitLab CI el servicio de Postgres se alcanza por su nombre, no por localhost (GitLab define CI=true)
const HOSTS_CI = new Set(["postgres"]);

function urlAdmin(): URL {
  const texto = process.env.DATABASE_URL_PRUEBAS;
  if (!texto) {
    throw new Error(
      "Falta DATABASE_URL_PRUEBAS (ej. postgres://postgres:postgres@localhost:54329/postgres). " +
        "Ver README, sección «Pruebas de la base».",
    );
  }
  const url = new URL(texto);
  const enCi = process.env.CI === "true";
  if (!HOSTS_LOCALES.has(url.hostname) && !(enCi && HOSTS_CI.has(url.hostname))) {
    throw new Error(`DATABASE_URL_PRUEBAS debe ser local (es ${url.hostname}): las pruebas crean y borran bases.`);
  }
  return url;
}

/**
 * Lo que Supabase ya trae en cada proyecto: pgcrypto en el esquema extensions (así el
 * "create extension if not exists" de 0001 no hace nada, igual que allá) y los roles con sus
 * permisos por defecto, para que los REVOKE se prueben de verdad.
 */
const AMBIENTE_SUPABASE = `
  create schema if not exists extensions;
  create extension if not exists pgcrypto with schema extensions;
  set search_path to public, extensions;
  do $$
  declare r text;
  begin
    foreach r in array array['anon', 'authenticated', 'service_role'] loop
      begin
        execute format('create role %I nologin', r);
      exception when duplicate_object or unique_violation then null; -- otro archivo lo creó en paralelo
      end;
    end loop;
  end $$;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
`;

export type BasePrueba = { pool: pg.Pool; cerrar: () => Promise<void> };

export async function crearBase(): Promise<BasePrueba> {
  const admin = urlAdmin();
  const nombre = `bingo_prueba_${randomBytes(6).toString("hex")}`;

  const raiz = new pg.Client({ connectionString: admin.toString() });
  await raiz.connect();
  await raiz.query(`create database ${nombre}`);
  await raiz.query(`alter database ${nombre} set search_path to "$user", public, extensions`);
  await raiz.end();

  const url = new URL(admin);
  url.pathname = `/${nombre}`;
  const pool = new pg.Pool({ connectionString: url.toString(), max: 6 });

  const archivos = (await readdir(MIGRACIONES)).filter((f) => f.endsWith(".sql")).sort();
  const cliente = await pool.connect();
  try {
    await cliente.query(AMBIENTE_SUPABASE);
    for (const archivo of archivos) {
      try {
        await cliente.query(await readFile(join(MIGRACIONES, archivo), "utf8"));
      } catch (e) {
        throw new Error(`La migración ${archivo} falló: ${e instanceof Error ? e.message : e}`);
      }
    }
  } finally {
    cliente.release();
  }

  return {
    pool,
    async cerrar() {
      await pool.end();
      const c = new pg.Client({ connectionString: admin.toString() });
      await c.connect();
      await c.query(`drop database if exists ${nombre} with (force)`);
      await c.end();
    },
  };
}

// ---------- Atajos para armar escenarios ----------

let correlativo = 0;
/** RUT de prueba único dentro de la base (el SQL no valida el dígito verificador). */
export function rutNuevo(): string {
  correlativo++;
  return `${10_000_000 + correlativo}-${correlativo % 10}`;
}

export function idPago(): string {
  return String(Math.floor(Math.random() * 1e12));
}

/** Compra online pendiente (como /api/checkout). Devuelve el id de la compra. */
export async function compraOnline(
  db: pg.Pool,
  { rut, email = "familia@ejemplo.cl", cantidad = 1, precio = 1000 }: { rut: string; email?: string; cantidad?: number; precio?: number },
): Promise<string> {
  const { rows } = await db.query(
    "select public.crear_compra($1, 'Alumno Prueba', '1º Medio A HC', $2, $3, 'Apoderado', $4, '', 0, 30) as id",
    [rut, cantidad, precio, email],
  );
  return rows[0].id;
}

/** Aviso de pago aprobado (como procesarPago). Devuelve { resultado, compra_id }. */
export async function pagar(db: pg.Pool, compraId: string, paymentId = idPago()) {
  const { rows } = await db.query("select * from public.registrar_pago_aprobado($1, $2, 'accredited')", [compraId, paymentId]);
  return rows[0] as { resultado: string; compra_id: string };
}

/** Compra online ya pagada. Devuelve ids útiles para las pruebas. */
export async function compraPagada(db: pg.Pool, datos: { rut: string; email?: string; cantidad?: number }) {
  const compraId = await compraOnline(db, datos);
  const paymentId = idPago();
  await pagar(db, compraId, paymentId);
  return { compraId, paymentId, alumnoId: await alumnoDe(db, datos.rut) };
}

export async function alumnoDe(db: pg.Pool, rut: string): Promise<string> {
  const { rows } = await db.query("select id from public.alumnos where rut = $1", [rut]);
  return rows[0].id;
}

export async function resumen(db: pg.Pool, alumnoId: string) {
  const { rows } = await db.query("select * from public.resumen_alumnos where id = $1", [alumnoId]);
  return rows[0] as { pagadas: number; entregadas: number; ingresados: number; presenciales: number; qr_token: string };
}

/** Puerta (como /api/staff/entregar). */
export async function puerta(db: pg.Pool | pg.PoolClient, alumnoId: string, cartones: number, personas: number) {
  const { rows } = await db.query("select * from public.registrar_puerta($1, $2, $3, 'Puerta prueba')", [alumnoId, cartones, personas]);
  return rows[0] as { pagadas: number; entregadas: number; ingresados: number; presenciales: number };
}

export { randomUUID };
