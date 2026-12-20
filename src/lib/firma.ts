import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Valida la cabecera x-signature de Mercado Pago.
 * Formato: "ts=1704908010,v1=<hmac hex>"
 * Manifiesto: "id:<data.id>;request-id:<x-request-id>;ts:<ts>;"
 * (las partes ausentes se omiten, según la documentación de MP)
 */
export function validarFirmaMP(opts: {
  xSignature: string | null;
  xRequestId: string | null;
  dataId: string | null;
  secret: string;
  toleranciaSeg?: number;
  ahoraSeg?: number;
}): boolean {
  const { xSignature, xRequestId, dataId, secret } = opts;
  if (!xSignature) return false;

  let ts: string | undefined;
  let v1: string | undefined;
  for (const parte of xSignature.split(",")) {
    const [k, v] = parte.split("=").map((s) => s.trim());
    if (k === "ts") ts = v;
    if (k === "v1") v1 = v;
  }
  if (!ts || !v1) return false;

  if (opts.toleranciaSeg) {
    const ahora = opts.ahoraSeg ?? Math.floor(Date.now() / 1000);
    // ts puede venir en segundos o milisegundos
    const tsSeg = ts.length > 11 ? Math.floor(Number(ts) / 1000) : Number(ts);
    if (!Number.isFinite(tsSeg) || Math.abs(ahora - tsSeg) > opts.toleranciaSeg) return false;
  }

  // El SDK oficial firma data.id tal cual (ej. "ORD01..."); la documentación antigua lo pedía en minúsculas.
  // Se aceptan ambas variantes.
  const ids = dataId ? [...new Set([dataId.trim(), dataId.trim().toLowerCase()])] : [""];
  const b = Buffer.from(v1, "hex");
  return ids.some((id) => {
    let manifiesto = "";
    if (id) manifiesto += `id:${id};`;
    if (xRequestId) manifiesto += `request-id:${xRequestId.trim()};`;
    manifiesto += `ts:${ts};`;
    const a = Buffer.from(createHmac("sha256", secret).update(manifiesto).digest("hex"), "hex");
    return a.length === b.length && timingSafeEqual(a, b);
  });
}

/** Id aleatorio de una sesión (permite revocarla sola al cerrar sesión). */
export function nuevoIdSesion(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

const ID_SESION = /^[a-f0-9]{32}$/;

/** Firma simple para cookies de sesión: "<rol>.<versión>.<exp>.<id>.<hmac>" */
export function firmarSesion(rol: string, version: number, expSeg: number, id: string, secret: string): string {
  const base = `${rol}.${version}.${expSeg}.${id}`;
  const mac = createHmac("sha256", secret).update(base).digest("base64url");
  return `${base}.${mac}`;
}

export type DatosSesion = { rol: string; version: number; exp: number; id: string };

/**
 * Devuelve los datos de la sesión, o null si la firma no es válida o expiró.
 * Las cookies del formato anterior (sin id) se rechazan: obligan a entrar de nuevo una vez.
 */
export function verificarSesion(
  valor: string | undefined, secret: string, ahoraSeg = Math.floor(Date.now() / 1000),
): DatosSesion | null {
  if (!valor) return null;
  const partes = valor.split(".");
  if (partes.length !== 5) return null;
  const [rol, version, exp, id, mac] = partes;
  const esperado = createHmac("sha256", secret).update(`${rol}.${version}.${exp}.${id}`).digest("base64url");
  const a = Buffer.from(esperado);
  const b = Buffer.from(mac);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const e = Number(exp);
  if (!Number.isInteger(e) || e < ahoraSeg) return null;
  const v = Number(version);
  if (!Number.isInteger(v) || !ID_SESION.test(id)) return null;
  return { rol, version: v, exp: e, id };
}

/** Comparación de contraseñas en tiempo constante */
export function igualSeguro(a: string, b: string): boolean {
  const ha = createHmac("sha256", "cmp").update(a).digest();
  const hb = createHmac("sha256", "cmp").update(b).digest();
  return timingSafeEqual(ha, hb) && a.length === b.length;
}

/**
 * Rol que corresponde a una contraseña. Si ADMIN_PASSWORD y STAFF_PASSWORD son iguales (error de
 * configuración), nadie obtiene el rol admin: de lo contrario todo el staff entraría como directiva.
 * Ambas comparaciones se hacen siempre, para no revelar por tiempo cuál coincidió.
 */
export function rolPorContrasena(
  password: string, admin: string, staff: string,
): { rol: "admin" | "staff" | null; clavesIguales: boolean } {
  const clavesIguales = igualSeguro(admin, staff);
  const esAdmin = password.length > 0 && igualSeguro(password, admin);
  const esStaff = password.length > 0 && igualSeguro(password, staff);
  if (esAdmin && !clavesIguales) return { rol: "admin", clavesIguales };
  if (esStaff) return { rol: "staff", clavesIguales };
  return { rol: null, clavesIguales };
}
