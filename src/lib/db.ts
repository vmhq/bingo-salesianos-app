import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { adaptarMotorAsync, type ClienteBD, type DurableObjectNamespace } from "@/bd/cliente";
import { MotorBingo } from "@/bd/motor";
import type { ParamSql, SqliteSincrono } from "@/bd/tipos";
import { config } from "./config";
import { rangoDiaUtc } from "./periodo-venta";
import { enCloudflareWorkers } from "./plataforma";

export {
  NOMBRE_MEDIO,
  type Alumno,
  type Compra,
  type CompraConAlumno,
  type Estadisticas,
  type EventoPago,
  type FichaAlumno,
  type MedioPago,
  type RespaldoBD,
  type ResumenAlumno,
  type TipoEntrada,
} from "@/bd/tipos";

const NOMBRE_OBJETO = "bingo";

type EnvBD = { BINGO_DB?: DurableObjectNamespace<ClienteBD> };

/** Adaptador SQLite local para `next dev` (Node 26, sin workerd). Nunca se ejecuta en Cloudflare Workers. */
type ModuloSqliteNode = {
  DatabaseSync: new (ruta: string) => {
    exec(sql: string): void;
    prepare(sql: string): { all(...params: unknown[]): Record<string, unknown>[] };
  };
};
type ModuloFsNode = { mkdirSync(ruta: string, opts: { recursive: boolean }): void };
type ModuloPathNode = { resolve(...partes: string[]): string };

const GLOBAL_LOCAL = globalThis as unknown as { __bingoDbLocal?: ClienteBD };

function crearClienteLocal(): ClienteBD {
  if (GLOBAL_LOCAL.__bingoDbLocal) return GLOBAL_LOCAL.__bingoDbLocal;

  const getBuiltin = (process as unknown as { getBuiltinModule?: (id: string) => unknown }).getBuiltinModule;
  const sqlite = getBuiltin?.("node:sqlite") as ModuloSqliteNode | undefined;
  const fs = getBuiltin?.("node:fs") as ModuloFsNode | undefined;
  const path = getBuiltin?.("node:path") as ModuloPathNode | undefined;
  if (!sqlite || !fs || !path) {
    throw new Error("No existe el binding BINGO_DB de Cloudflare ni node:sqlite en este entorno.");
  }

  const dir = path.resolve(process.cwd(), ".wrangler");
  fs.mkdirSync(dir, { recursive: true });
  const archivo = process.env.BINGO_SQLITE_LOCAL || path.resolve(dir, "bingo-local.sqlite");
  const base = new sqlite.DatabaseSync(archivo);
  base.exec("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;");

  let enTransaccion = false;
  const sql: SqliteSincrono = {
    exec<T = Record<string, unknown>>(consulta: string, ...params: ParamSql[]): T[] {
      return base.prepare(consulta).all(...params).map((r) => ({ ...r })) as T[];
    },
    transactionSync<T>(fn: () => T): T {
      if (enTransaccion) return fn();
      enTransaccion = true;
      base.exec("BEGIN IMMEDIATE");
      try {
        const res = fn();
        base.exec("COMMIT");
        return res;
      } catch (e) {
        base.exec("ROLLBACK");
        throw e;
      } finally {
        enTransaccion = false;
      }
    },
  };

  GLOBAL_LOCAL.__bingoDbLocal = adaptarMotorAsync(new MotorBingo(sql));
  return GLOBAL_LOCAL.__bingoDbLocal;
}

/** Devuelve el stub RPC del Durable Object `BingoDB` en Cloudflare, o SQLite local en `next dev`. */
export function db(): ClienteBD {
  let env: EnvBD | null = null;
  try {
    env = getCloudflareContext().env as EnvBD;
  } catch {
    env = null;
  }
  if (env?.BINGO_DB) {
    return env.BINGO_DB.get(env.BINGO_DB.idFromName(NOMBRE_OBJETO));
  }
  if (enCloudflareWorkers()) {
    throw new Error("Falta el binding BINGO_DB del Durable Object en wrangler.jsonc");
  }
  return crearClienteLocal();
}

export async function resumenPorId(alumnoId: string | null) {
  if (!alumnoId) return null;
  return db().resumenPorId(alumnoId);
}

export async function resumenPorToken(token: string) {
  if (!/^[a-f0-9]{32}$/.test(token)) return null;
  return db().resumenPorToken(token);
}

export async function resumenPorRut(rut: string) {
  return db().resumenPorRut(rut);
}

export async function registrarEvento(origen: string, paymentId: string | null, resultado: string, detalle?: unknown) {
  try {
    await db().registrarEvento(origen, paymentId, resultado, detalle);
  } catch (e) {
    console.error("No se pudo registrar evento", e);
  }
}

export async function estadisticas(reservaMin: number) {
  const { inicio, fin } = rangoDiaUtc(config.zonaHoraria);
  return db().estadisticas(reservaMin, inicio, fin);
}

/** Correos autorizados de un alumno (el de la primera compra pagada + los que agregue el admin). */
export async function correosAutorizados(alumnoId: string): Promise<string[]> {
  return db().correosAutorizados(alumnoId);
}
