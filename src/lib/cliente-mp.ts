import "server-only";
import { config } from "./config";

const API = "https://api.mercadopago.com";

export async function mp<T>(ruta: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API}${ruta}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${config.mpAccessToken()}`,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  const texto = await res.text();
  if (!res.ok) throw new ErrorMP(res.status, `Mercado Pago ${res.status} en ${ruta}: ${texto.slice(0, 400)}`);
  if (!texto && (init.method === "PATCH" || ruta.endsWith("/cancel"))) return {} as T;
  return JSON.parse(texto) as T;
}

export class ErrorMP extends Error {
  constructor(public status: number, mensaje: string) {
    super(mensaje);
  }
}
