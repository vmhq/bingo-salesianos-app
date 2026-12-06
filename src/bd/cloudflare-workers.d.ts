// Declaración ambiental mínima de `cloudflare:workers` para Durable Objects con SQLite.
// Sin `export` de nivel superior para que TypeScript lo trate como declaración ambiental global.

declare module "cloudflare:workers" {
  export interface SqlStorageCursor<T = Record<string, unknown>> {
    toArray(): T[];
  }

  export interface SqlStorage {
    exec<T = Record<string, unknown>>(query: string, ...bindings: unknown[]): SqlStorageCursor<T>;
  }

  export interface DurableObjectStorage {
    sql: SqlStorage;
    transactionSync<T>(closure: () => T): T;
  }

  export interface DurableObjectState {
    storage: DurableObjectStorage;
    blockConcurrencyWhile<T>(callback: () => Promise<T>): Promise<T>;
  }

  export class DurableObject<Env = unknown> {
    protected readonly ctx: DurableObjectState;
    protected readonly env: Env;
    constructor(ctx: DurableObjectState, env: Env);
  }
}
