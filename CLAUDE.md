# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Venta de entradas para el Bingo Salesianos: Next.js 16 (App Router, React 19) en Cloudflare Workers vía OpenNext (también despliega en Vercel) + Supabase (Postgres) + Mercado Pago (Checkout Pro y POS Point) + Cloudflare Email Service con Resend de respaldo. Todo el código, los textos de la UI, los nombres de variables/funciones y los commits están **en español**; mantener esa convención.

## Comandos

```bash
bun install
cp .env.example .env.local   # completar variables
bun run dev                  # servidor local
bun run build                # build de producción (también valida tipos de Next)
bun run preview              # build con OpenNext y worker local de Cloudflare (usa .dev.vars)
bun run deploy               # build con OpenNext y despliegue a Cloudflare Workers
bun run typecheck            # tsc --noEmit
bun run test                 # pruebas de módulos puros (bun test sobre tests/*.test.ts; usar `bun run test` para excluir tests/sql)
bun test tests/rut.test.ts   # una sola prueba
bun run test:sql             # pruebas de funciones SQL (requiere DATABASE_URL_PRUEBAS, Postgres local)
```

Bun 1.4.5 (`packageManager`) + Node 26 (`.node-version` y `engines`, usado por Next/OpenNext en build). No hay linter configurado.

## Pruebas

- Corren con `bun test` usando `node:test` y `node:assert/strict`, **sin bundler**: los tests importan con extensión explícita (`../src/lib/rut.ts`) y no resuelven el alias `@/`. Usar `bun run test` (no `bun test` sin argumentos, que también descubre `tests/sql/`).
- **Funciones SQL**: `tests/sql/` las prueba contra un Postgres real con el cliente `pg`. `tests/sql/base.ts` crea una base por archivo, replica lo que Supabase trae (pgcrypto en `extensions`, roles `anon`/`authenticated`/`service_role` con sus permisos por defecto), aplica todas las migraciones en orden y la borra al final. Solo acepta hosts locales, más el host `postgres` cuando `CI=true` (servicio de GitLab CI). `seguridad.test.ts` falla si una migración nueva olvida un `revoke`, el RLS o el `search_path`. Toda función o regla nueva en SQL debería llevar su prueba aquí. GitLab CI (`.gitlab-ci.yml`) corre tipos, ambas suites y el build. El repo principal es GitLab (`origin`); el de GitHub ya no se usa.
- En `bun run test` solo se prueban módulos puros de `src/lib/` (`rut`, `firma`, `cursos`, `correo`, `remitente`, `plataforma`, `proveedores-correo`, `reembolso`, `periodo-venta`, `origen`, `csv`, `conciliacion`), que no importan `server-only`, ni Supabase ni `config`. Si se quiere probar lógica nueva, extraerla a un módulo puro así; no agregar `import "server-only"` ni dependencias de BD a esos archivos.

## Arquitectura

**Toda la lógica crítica vive en funciones SQL de Postgres** (`supabase/migrations/`, aplicadas a mano y en orden 0001→N). La app Next las llama con `db().rpc(...)`: `crear_compra`, `crear_compra_pos`, `registrar_pago_aprobado` (idempotente), `registrar_puerta` / `registrar_entrega` (atómicas, nunca entregan más de lo pagado), `registrar_venta_presencial`, `registrar_reembolso`, `aplicar_regla_correo`, `permitir_peticion` (rate limit), `reservar_correo` / `terminar_correo` (idempotencia de correos), `intento_login` / `login_exitoso`, `cerrar_todas_las_sesiones`, `estadisticas`. Cambios de reglas de negocio normalmente requieren **una migración nueva** (`000N_descripcion.sql`, nunca editar una ya aplicada) además del código TS. Las funciones son `security definer` con `search_path` fijo y permisos revocados; RLS está activo **sin políticas**, así que solo el servidor (clave secreta de Supabase) accede a los datos.

`src/lib/` (servidor salvo los módulos puros):
- `config.ts` — único punto de lectura de variables de entorno (las obligatorias lanzan error al usarse).
- `db.ts` — cliente Supabase singleton + tipos (`Compra`, `Alumno`, `ResumenAlumno`; vista `resumen_alumnos`).
- `pagos.ts` — `procesarPago`: el pago **siempre se consulta a la API de MP** (nunca se confía en el aviso), se valida monto/moneda contra la compra y se llama a `registrar_pago_aprobado`; luego envía el correo. Usado por webhook, página de retorno `/compra/[id]`, crons de conciliación y "Conciliar" en `/admin`.
- `mercadopago.ts` (Checkout Pro) y `point.ts` (API Orders para el POS Point; `external_reference` = id de la compra).
- `firma.ts` — validación HMAC de `x-signature` de MP y cookies de sesión firmadas `rol.version.exp.hmac`.
- `sesion.ts` — roles `staff` y `admin` (admin puede todo lo de staff). La `sesion_version` en la tabla `configuracion` permite invalidar todas las sesiones. `rolActual` ignora la sesión si la cabecera `Origin` no es de este sitio (`origen.ts`, puro): la cookie `SameSite=Lax` no protege de CSRF desde otros subdominios.
- `proteccion.ts` — IP del cliente, rate limit en BD (falla abierto) y CAPTCHA Turnstile (activo solo si están ambas variables).
- `plataforma.ts` (puro) — detecta Cloudflare Workers y elige la cabecera de IP confiable (`cf-connecting-ip` en Cloudflare; `x-real-ip`/`x-forwarded-for` en Vercel). No confiar en otras: el cliente puede inventarlas.
- `email.ts` — arma el correo del QR y lo envía **una vez por clave** (`reservar_correo` en la BD reemplaza la Idempotency-Key, que Cloudflare no tiene; si la BD falla, envía igual). Proveedor: binding `EMAIL` de Cloudflare y, si falla o no existe, Resend. `proveedores-correo.ts` (puro) traduce el mensaje a cada API.
- `venta.ts` + `periodo-venta.ts` (puro) — periodo de venta online editable desde `/admin` (`configuracion.venta_periodo`, en UTC). `/api/checkout` lo valida; `VENTAS_ABIERTAS=false` manda sobre las fechas. Se escribe y muestra en `ZONA_HORARIA` (por defecto America/Santiago). No afecta la venta presencial.
- `precio.ts` — precio editable desde `/admin` (tabla `configuracion`); `PRECIO_ENTRADA` es solo respaldo. El monto se guarda en cada compra.

Rutas: `/` compra · `/reenviar` · `/compra/[id]` retorno de MP · `/entrada/[token]` · `/staff` escáner y venta presencial · `/admin` directiva. Las APIs están en `src/app/api/` agrupadas por rol (`staff/`, `admin/`, `webhooks/`, `cron/`); cada handler verifica su rol con `exigirRol`. El cron llama a `/api/cron/conciliar` protegido con `CRON_SECRET`. En Cloudflare son dos Cron Triggers (`wrangler.jsonc`) que disparan `worker-cloudflare.ts` (envuelve el worker de OpenNext): cada 10 minutos pide `?modo=rapido` (últimas 2 horas) y a diario el completo (3 días). Los horarios y límites de cada modo están en `conciliacion.ts` (puro); `tests/conciliacion.test.ts` comprueba que coincidan con `wrangler.jsonc`. En Vercel (`vercel.json`) solo corre el diario, sin parámetro, que es el completo; el botón de `/admin` también usa el completo. `maxDuration` no aplica en Cloudflare. `next.config.ts` define cabeceras de seguridad y `noindex` en rutas privadas.

## Reglas de negocio clave (ver PLAN.md)

- Compras asociadas al **RUT del alumno** (validado con dígito verificador). **Un solo QR por alumno** (`qr_token`) cubre todas sus entradas pagadas.
- Online: 1 entrada = 1 cartón = 2 personas. Presencial (efectivo/POS): solo ingreso, 1 persona, precio `precio_presencial`, RUT opcional. `compras.tipo_entrada` = `carton` | `ingreso`. Se llevan dos contadores: cartones entregados (`entregas`) y personas ingresadas (`ingresos`).
- **Correos autorizados por RUT**: el correo de la primera compra pagada queda autorizado; un pago con otro correo deja el **QR retenido** (`qr_retenido`) hasta que el admin lo libere. Quitar un correo retiene sus compras, y `/compra/[id]` solo muestra el QR si el correo sigue autorizado y es la primera compra pagada del RUT (en las siguientes va solo por correo: conocer el correo autorizado no basta para obtener el QR). `/reenviar` solo envía a correos autorizados.
- **Reembolsos**: `/admin` reembolsa el total de compras online pagadas por la API de Mercado Pago (`reembolso.ts` es puro). POS y efectivo se manejan fuera de la app. Todo reembolso detectado (panel, webhook o conciliación) pasa por `registrar_reembolso`: reemplaza el QR del alumno, salvo si la compra estaba retenida y nunca se le envió, y quita el correo si no le quedan compras pagadas.
- Idempotencia en todas partes: `mp_payment_id` único, id de venta presencial generado en el cliente, clave de correo (`entrada-<id>`) reservada en `correos_enviados` y enviada también como Idempotency-Key a Resend.
