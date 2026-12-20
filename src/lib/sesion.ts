import "server-only";
import { cookies, headers } from "next/headers";
import { config } from "./config";
import { db } from "./db";
import { firmarSesion, nuevoIdSesion, verificarSesion } from "./firma";
import { origenConfiable } from "./origen";

export type Rol = "staff" | "admin";
const COOKIE = "bingo_sesion";

/**
 * Versión vigente de las sesiones (en la tabla configuracion). Se guarda unos segundos en memoria
 * para no consultar la BD en cada escaneo; "Cerrar todas las sesiones" tarda como máximo eso en aplicar.
 */
const CACHE_MS = 10_000;
let cache: { version: number; hasta: number } | null = null;

export async function versionSesion(forzar = false): Promise<number> {
  if (!forzar && cache && cache.hasta > Date.now()) return cache.version;
  const v = Number((await db().obtenerConfiguracion("sesion_version")) ?? 1);
  const version = Number.isInteger(v) ? v : 1;
  cache = { version, hasta: Date.now() + CACHE_MS };
  return version;
}

export async function origenValido(): Promise<boolean> {
  const h = await headers();
  return origenConfiable(
    h.get("origin"),
    h.get("host"),
    config.baseUrl,
    h.get("sec-fetch-site"),
    h.get("sec-fetch-mode"),
  );
}

/**
 * Estado de cada sesión (versión vigente + si fue revocada al salir), en memoria unos segundos por la misma
 * razón que la versión: no consultar la BD en cada escaneo. Una cookie revocada deja de servir en otros
 * servidores como máximo tras CACHE_MS; en el que atendió el "Salir", de inmediato.
 */
const MAX_CACHE_SESIONES = 500;
const cacheSesiones = new Map<string, { revocada: boolean; hasta: number }>();

async function sesionVigente(id: string, version: number): Promise<boolean> {
  const ahora = Date.now();
  const enCache = cacheSesiones.get(id);
  if (enCache && enCache.hasta > ahora && cache && cache.hasta > ahora) {
    return !enCache.revocada && version === cache.version;
  }
  const estado = await db().estadoSesion(id);
  cache = { version: estado.version, hasta: ahora + CACHE_MS };
  if (cacheSesiones.size >= MAX_CACHE_SESIONES) {
    for (const [clave, valor] of cacheSesiones) if (valor.hasta <= ahora) cacheSesiones.delete(clave);
    if (cacheSesiones.size >= MAX_CACHE_SESIONES) cacheSesiones.clear();
  }
  cacheSesiones.set(id, { revocada: estado.revocada, hasta: ahora + CACHE_MS });
  return !estado.revocada && version === estado.version;
}

export async function rolActual(): Promise<Rol | null> {
  // Una petición enviada desde otro sitio (incluidos otros subdominios) no usa la sesión: ver origen.ts
  if (!(await origenValido())) return null;
  const c = await cookies();
  const s = verificarSesion(c.get(COOKIE)?.value, config.sessionSecret());
  if (!s || (s.rol !== "staff" && s.rol !== "admin")) return null;
  if (!(await sesionVigente(s.id, s.version))) return null;
  return s.rol;
}

/** admin también puede usar el escáner */
export async function exigirRol(rol: Rol): Promise<boolean> {
  const actual = await rolActual();
  if (!actual) return false;
  return rol === "staff" ? true : actual === "admin";
}

export async function iniciarSesion(rol: Rol, version?: number) {
  const exp = Math.floor(Date.now() / 1000) + 16 * 3600;
  const v = version ?? (await versionSesion(true));
  const c = await cookies();
  c.set(COOKIE, firmarSesion(rol, v, exp, nuevoIdSesion(), config.sessionSecret()), {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 16 * 3600,
  });
}

/** Sube la versión: todas las sesiones abiertas (staff y admin) dejan de servir. Devuelve la nueva versión. */
export async function cerrarTodasLasSesiones(quien: string): Promise<number> {
  const version = await db().cerrarTodasLasSesiones(quien);
  cache = { version, hasta: Date.now() + CACHE_MS };
  return version;
}

/**
 * Cierra esta sesión: borra la cookie y la revoca en la BD, para que una copia de la cookie
 * (otro dispositivo, una captura) tampoco sirva. Si la BD falla, la cookie se borra igual.
 */
export async function cerrarSesion() {
  const c = await cookies();
  const s = verificarSesion(c.get(COOKIE)?.value, config.sessionSecret());
  c.delete(COOKIE);
  if (!s) return;
  cacheSesiones.set(s.id, { revocada: true, hasta: Date.now() + CACHE_MS });
  try {
    await db().revocarSesion(s.id, s.exp);
  } catch (error) {
    console.error("revocar_sesion", error);
  }
}
