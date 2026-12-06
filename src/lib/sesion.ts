import "server-only";
import { cookies, headers } from "next/headers";
import { config } from "./config";
import { db } from "./db";
import { firmarSesion, verificarSesion } from "./firma";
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
  const { data, error } = await db().from("configuracion").select("valor").eq("clave", "sesion_version").maybeSingle();
  if (error) throw error;
  const v = Number(data?.valor ?? 1);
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

export async function rolActual(): Promise<Rol | null> {
  // Una petición enviada desde otro sitio (incluidos otros subdominios) no usa la sesión: ver origen.ts
  if (!(await origenValido())) return null;
  const c = await cookies();
  const s = verificarSesion(c.get(COOKIE)?.value, config.sessionSecret());
  if (!s || (s.rol !== "staff" && s.rol !== "admin")) return null;
  if (s.version !== (await versionSesion())) return null;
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
  c.set(COOKIE, firmarSesion(rol, v, exp, config.sessionSecret()), {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 16 * 3600,
  });
}

/** Sube la versión: todas las sesiones abiertas (staff y admin) dejan de servir. Devuelve la nueva versión. */
export async function cerrarTodasLasSesiones(quien: string): Promise<number> {
  const { data, error } = await db().rpc("cerrar_todas_las_sesiones", { p_quien: quien });
  if (error) throw error;
  const version = Number(data);
  cache = { version, hasta: Date.now() + CACHE_MS };
  return version;
}

export async function cerrarSesion() {
  const c = await cookies();
  c.delete(COOKIE);
}
