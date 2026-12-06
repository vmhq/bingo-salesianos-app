// Solo el servidor (clave secreta de Supabase) debe acceder a los datos. La base de prueba replica los
// permisos por defecto de Supabase (anon y authenticated reciben todo lo nuevo), así que si una migración
// olvida un REVOKE o el RLS de una tabla nueva, estas pruebas fallan.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { crearBase, type BasePrueba } from "./base.ts";

let base: BasePrueba;
before(async () => { base = await crearBase(); });
after(async () => { await base?.cerrar(); });

const ROLES_PUBLICOS = ["anon", "authenticated"];

test("ninguna función de public se puede ejecutar con la clave pública", async () => {
  for (const rol of ROLES_PUBLICOS) {
    const { rows } = await base.pool.query(
      `select p.oid::regprocedure::text as funcion
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and has_function_privilege($1, p.oid, 'execute')
          and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')`,
      [rol],
    );
    assert.deepEqual(rows.map((r) => r.funcion), [], `${rol} puede ejecutar estas funciones`);
  }
});

test("ninguna tabla ni vista de public se puede leer o escribir con la clave pública", async () => {
  for (const rol of ROLES_PUBLICOS) {
    const { rows } = await base.pool.query(
      `select c.relname
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind in ('r', 'v', 'm')
          and has_table_privilege($1, c.oid, 'select, insert, update, delete')`,
      [rol],
    );
    assert.deepEqual(rows.map((r) => r.relname), [], `${rol} tiene acceso a estas tablas`);
  }
});

test("todas las tablas tienen RLS activo", async () => {
  const { rows } = await base.pool.query(
    `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`,
  );
  assert.deepEqual(rows.map((r) => r.relname), []);
});

test("las vistas se ejecutan con los permisos de quien consulta (security_invoker)", async () => {
  const { rows } = await base.pool.query(
    `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'v'
        and not coalesce('security_invoker=true' = any(c.reloptions), false)`,
  );
  assert.deepEqual(rows.map((r) => r.relname), []);
});

test("las funciones security definer fijan search_path", async () => {
  const { rows } = await base.pool.query(
    `select p.oid::regprocedure::text as funcion
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.prosecdef
        and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) cfg where cfg like 'search_path=%')`,
  );
  assert.deepEqual(rows.map((r) => r.funcion), []);
});
