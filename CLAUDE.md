# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Venta de entradas para el Bingo Salesianos: Next.js 16 (App Router, React 19) en **Cloudflare Workers** vía OpenNext + **Cloudflare Durable Objects con SQLite** (`BingoDB`) + Mercado Pago (Checkout Pro y POS Point) + Cloudflare Email Service con Resend de respaldo. Todo el código, los textos de la UI, los nombres de variables/funciones y los commits están **en español**; mantener esa convención.

## Comandos

```bash
bun install
cp .env.example .env.local   # completar variables
bun run dev                  # servidor local (SQLite local en .wrangler/bingo-local.sqlite vía node:sqlite)
bun run build                # build de producción (también valida tipos de Next)
bun run preview              # build con OpenNext y worker + Durable Object local de Cloudflare (usa .dev.vars)
bun run deploy               # build con OpenNext y despliegue a Cloudflare Workers
bun run typecheck            # tsc --noEmit
bun run test                 # pruebas de módulos puros (bun test sobre tests/*.test.ts; usar `bun run test` para excluir tests/bd)
bun test tests/rut.test.ts   # una sola prueba
bun run test:bd              # pruebas del motor SQLite y sus transacciones (en memoria con bun:sqlite)
```

Bun 1.4.5 (`packageManager`) + Node 26 (`.node-version` y `engines`, usado por Next/OpenNext en build y `node:sqlite` en `next dev`). No hay linter configurado.

## Pruebas

- Corren con `bun test` usando `node:test` y `node:assert/strict`, **sin bundler**: los tests importan con extensión explícita (`../src/lib/rut.ts`) y no resuelven el alias `@/`. Usar `bun run test` (no `bun test` sin argumentos, que también descubre `tests/bd/`).
- **Motor SQLite**: `tests/bd/` prueba `src/bd/motor.ts` y `src/bd/esquema.ts` contra una base SQLite en memoria (`bun:sqlite` con `PRAGMA foreign_keys = ON` y transacciones síncronas `BEGIN IMMEDIATE`/`COMMIT`/`ROLLBACK`, replicando Durable Objects SQLite). No requiere Docker ni servicios externos. Toda regla o consulta nueva en `src/bd/` debería llevar su prueba aquí. GitLab CI (`.gitlab-ci.yml`) corre tipos, ambas suites y el build. El repo principal es GitLab (`origin`); el de GitHub ya no se usa.
- En `bun run test` solo se prueban módulos puros de `src/lib/` (`rut`, `firma`, `cursos`, `correo`, `remitente`, `plataforma`, `proveedores-correo`, `reembolso`, `periodo-venta`, `origen`, `csv`, `conciliacion`, `csp`, `plural`), que no importan `server-only`, ni BD ni `config`. Si se quiere probar lógica nueva, extraerla a un módulo puro así; no agregar `import "server-only"` ni dependencias de BD a esos archivos.

## Arquitectura

**Toda la lógica crítica de datos vive en el motor SQLite transaccional** (`src/bd/`), ejecutado de forma serializada dentro de un **Cloudflare Durable Object único (`BingoDB`)**:
- `src/bd/esquema.ts` — DDL de las 12 tablas + vista `resumen_alumnos` y migraciones incrementales idempotentes (`_migraciones`). Cambios de esquema requieren **agregar una nueva versión** en `MIGRACIONES` (nunca editar una ya aplicada).
- `src/bd/motor.ts` — `MotorBingo`: ejecuta todas las operaciones críticas en `transactionSync()` (`crearCompra`, `crearCompraPos`, `registrarPagoAprobado`, `registrarPuerta`, `registrarVentaPresencial`, `registrarReembolso`, `agregarCorreoAutorizado`, `quitarCorreoAutorizado`, `permitirPeticion`, `reservarCorreo`, `terminarCorreo`, `intentoLogin`, `loginExitoso`, `cerrarTodasLasSesiones`, `revocarSesion`, `estadisticas`, `datosPanelAdmin`, `fichaAlumno`, `exportarRespaldo`). No hace llamadas HTTP externas: toda red externa (Mercado Pago, Turnstile, correo) vive en el Worker de Next.js.
- `src/bd/durable-object.ts` — clase `BingoDB extends DurableObject`, exportada por `worker-cloudflare.ts` y declarada en `wrangler.jsonc` (`binding: BINGO_DB`, `new_sqlite_classes: ["BingoDB"]`).
- `src/bd/cliente.ts` y `src/bd/tipos.ts` — contrato RPC asíncrono `ClienteBD` y tipos de dominio compartidos.

`src/lib/` (servidor salvo los módulos puros):
- `config.ts` — único punto de lectura de variables de entorno (las obligatorias lanzan error al usarse).
- `db.ts` — obtiene el stub RPC de `BINGO_DB` vía `getCloudflareContext()` en Cloudflare Workers, o usa `MotorBingo` sobre `node:sqlite` (`.wrangler/bingo-local.sqlite`) en `next dev`.
- `pagos.ts` — `procesarPago`: el pago **siempre se consulta a la API de MP** (nunca se confía en el aviso), se valida monto/moneda contra la compra y se llama a `registrarPagoAprobado`; luego envía el correo. Usado por webhook, página de retorno `/compra/[id]`, crons de conciliación y "Conciliar" en `/admin`.
- `mercadopago.ts` (Checkout Pro) y `point.ts` (API Orders para el POS Point; `external_reference` = id de la compra).
- `firma.ts` — validación HMAC de `x-signature` de MP, cookies de sesión firmadas `rol.version.exp.id.hmac` y `rolPorContrasena` (si `ADMIN_PASSWORD` = `STAFF_PASSWORD`, nadie es admin).
- `sesion.ts` — roles `staff` y `admin` (admin puede todo lo de staff). La `sesion_version` en la tabla `configuracion` permite invalidar todas las sesiones, y "Salir" revoca solo la suya (`sesiones_revocadas`, por el id de la cookie); ambas se revisan con `estadoSesion` y un caché de 10 s. `rolActual` ignora la sesión si la cabecera `Origin` no es de este sitio (`origen.ts`, puro): la cookie `SameSite=Lax` no protege de CSRF desde otros subdominios.
- `proteccion.ts` — IP del cliente, rate limit en BD (falla abierto) y CAPTCHA Turnstile (activo solo si están ambas variables; falla abierto salvo en el login). El límite de login cuenta intentos fallidos: un acierto descuenta solo su propio intento (`loginExitoso`), para que la clave de staff no sirva para atacar la de admin.
- `plataforma.ts` (puro) — detecta Cloudflare Workers y elige la cabecera de IP confiable (`cf-connecting-ip` en Cloudflare; `x-real-ip`/`x-forwarded-for` solo en desarrollo local). No confiar en otras en Cloudflare: el cliente puede inventarlas.
- `email.ts` — arma el correo del QR y lo envía **una vez por clave** (`reservarCorreo` en la BD reemplaza la Idempotency-Key, que Cloudflare no tiene; si la BD falla, envía igual). Proveedor: binding `EMAIL` de Cloudflare y, si falla o no existe, Resend. `proveedores-correo.ts` (puro) traduce el mensaje a cada API.
- `venta.ts` + `periodo-venta.ts` (puro) — periodo de venta online editable desde `/admin` (`configuracion.venta_periodo`, en UTC) y `rangoDiaUtc` para la caja del día. `/api/checkout` lo valida; `VENTAS_ABIERTAS=false` manda sobre las fechas. Se escribe y muestra en `ZONA_HORARIA` (por defecto America/Santiago). No afecta la venta presencial.
- `precio.ts` — precio editable desde `/admin` (tabla `configuracion`); `PRECIO_ENTRADA` es solo respaldo. El monto se guarda en cada compra.

UI: estilos solo en `src/app/globals.css` (línea visual inspirada en vercel.com: grises neutros, bordes de 1 px, Geist y Geist Mono, acción principal negra/blanca; los colores del logo solo como acentos; modo claro/oscuro y clases utilitarias como `mt-12`, `chico`, `cabecera`); no usar `style={{…}}` en línea. `kumo.css` traduce esos tokens a Kumo en `/admin` y `/staff`. Iconos con `Icono.tsx` (SVG en línea), no emojis en la interfaz. Fuentes con `next/font` (por eso la CSP no permite Google Fonts); sus variables son `--fuente-geist*` para no chocar con `--font-sans` de Kumo. Componentes compartidos: `CampoRut` (formatea mientras se escribe con `formatearRutParcial`), `Boleto` (QR con forma de entrada), `Notificaciones` (avisos flotantes del panel, `notificar()`), `Esqueleto` (para `loading.tsx`). Los textos con cantidades usan `contar()`/`segun()` de `plural.ts` (puro), nunca "entrada(s)". En el celular, las tablas de Kumo dentro de `.kumo-tabla-wrap` se ven como tarjetas: cada `Table.Cell` lleva `data-etiqueta` con el nombre de su columna. `/admin` abre en la pestaña Resumen; sus indicadores llevan a las compras filtradas (`?filtro=pendientes|sin_correo`, en `datosPanelAdmin`). Los campos usan letra de 16 px para que Safari no haga zoom en iPhone. Los botones ocupados usan `aria-busy` para mostrar el spinner.

Rutas: `/` compra · `/reenviar` · `/compra/[id]` retorno de MP · `/entrada/[token]` · `/staff` escáner y venta presencial · `/admin` directiva (incluye descarga CSV y respaldo JSON en `/api/admin/respaldo`). Las APIs están en `src/app/api/` agrupadas por rol (`staff/`, `admin/`, `webhooks/`, `cron/`); cada handler verifica su rol con `exigirRol`. En Cloudflare hay dos Cron Triggers (`wrangler.jsonc`) que disparan `worker-cloudflare.ts` (envuelve el worker de OpenNext): cada 10 minutos pide `?modo=rapido` (últimas 2 horas) y a diario el completo (3 días). Los horarios y límites de cada modo están en `conciliacion.ts` (puro); `tests/conciliacion.test.ts` comprueba que coincidan con `wrangler.jsonc`. `next.config.ts` define cabeceras de seguridad y `noindex` en rutas privadas. La CSP sale de `csp.ts` (puro): en Cloudflare, `worker-cloudflare.ts` genera un nonce por petición y lo pone en la cabecera de la petición (Next lo aplica a sus scripts) y de la respuesta; por eso el layout lee `headers()` y todas las páginas son dinámicas. No se usa `proxy.ts` (en Next 16 corre solo en Node, experimental en OpenNext). Scripts propios en línea deben llevar `nonce`.

## Reglas de negocio clave (ver PLAN.md)

- Compras asociadas al **RUT del alumno** (validado con dígito verificador). **Un solo QR por alumno** (`qr_token`) cubre todas sus entradas pagadas.
- Online: 1 entrada = 1 cartón = 2 personas. Presencial (efectivo/POS): solo ingreso, 1 persona, precio `precio_presencial`, RUT opcional. `compras.tipo_entrada` = `carton` | `ingreso`. Se llevan dos contadores: cartones entregados (`entregas`) y personas ingresadas (`ingresos`).
- **Correos autorizados por RUT**: el correo de la primera compra pagada queda autorizado; un pago con otro correo deja el **QR retenido** (`qr_retenido`) hasta que el admin lo libere. Quitar un correo retiene sus compras y rota el QR atómicamente, y `/compra/[id]` solo muestra el QR si el correo sigue autorizado y es la primera compra pagada del RUT (en las siguientes va solo por correo: conocer el correo autorizado no basta para obtener el QR). `/reenviar` solo envía a correos autorizados.
- **Reembolsos**: `/admin` reembolsa el total de compras online pagadas por la API de Mercado Pago (`reembolso.ts` es puro). POS y efectivo se manejan fuera de la app. Todo reembolso detectado (panel, webhook o conciliación) pasa por `registrarReembolso`: reemplaza el QR del alumno, salvo si la compra estaba retenida y nunca se le envió, y quita el correo si no le quedan compras pagadas.
- Idempotencia en todas partes: `mp_payment_id` único, id de venta presencial generado en el cliente, clave de correo (`entrada-<id>`) reservada en `correos_enviados` y enviada también como Idempotency-Key a Resend.
