// Contrato asíncrono del cliente de BD: coincide exactamente con los métodos públicos de MotorBingo.
// Lo satisfacen tanto el stub RPC de BingoDB (Cloudflare Durable Object) como el adaptador local (node:sqlite).

import type { MotorBingo } from "./motor";

type MetodosAsync<T> = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [K in keyof T]: T[K] extends (...args: infer A) => infer R ? (...args: A) => Promise<Awaited<R>> : never;
};

export interface DurableObjectId {
  toString(): string;
}

export interface DurableObjectNamespace<T = unknown> {
  idFromName(name: string): DurableObjectId;
  get(id: DurableObjectId): T;
}

export type ClienteBD = MetodosAsync<MotorBingo>;

/** Enuelve un MotorBingo síncrono (p. ej. node:sqlite en next dev) como ClienteBD asíncrono. */
export function adaptarMotorAsync(motor: MotorBingo): ClienteBD {
  return new Proxy({} as ClienteBD, {
    get(_target, prop: string) {
      const fn = (motor as unknown as Record<string, unknown>)[prop];
      if (typeof fn !== "function") return undefined;
      return (...args: unknown[]) => {
        try {
          return Promise.resolve((fn as (...a: unknown[]) => unknown).apply(motor, args));
        } catch (e) {
          return Promise.reject(e);
        }
      };
    },
  });
}
