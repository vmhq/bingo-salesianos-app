# Bingo Salesianos 🎱

Venta de entradas (1 cartón = 2 personas) con Mercado Pago, QR por correo y escáner en la puerta, desplegado 100% en **Cloudflare Workers** con base de datos SQLite en **Durable Objects**.

- **/** formulario de compra · **/reenviar** reenvío del QR
- **/staff** escáner de la entrada (contraseña staff o admin)
- **/staff?tab=presencial** venta presencial en efectivo o POS: registra el pago, marca el ingreso, envía el QR si hay correo y muestra la caja del día (contraseña staff o admin)
- **/admin** (solo admin) panel, precio, conciliación, lista de respaldo CSV y respaldo completo de BD en JSON
- **/admin → Acciones → Cerrar todas las sesiones**: obliga a todos (staff y directiva) a volver a entrar
- **/admin → Alumnos, correos y QR**: corrección manual por RUT (autorizar/quitar correos, liberar QR retenidos, regenerar el QR, corregir nombre y curso)

Ver [PLAN.md](PLAN.md) para las reglas de negocio y medidas contra fallos.

## Puesta en marcha (Cloudflare Workers)

Requiere el plan **Workers Paid (US$5/mes)**: cubre el cómputo de Next.js (OpenNext), el Durable Object SQLite (`BingoDB`), Cron Triggers y 3.000 correos al mes de Email Service.

1. **Base de datos**: no requiere configuración externa; `wrangler.jsonc` declara el Durable Object `BingoDB` con almacenamiento SQLite (`migrations: new_sqlite_classes`) y sus tablas se crean automáticamente al primer acceso.
2. **Dominio de correo en Cloudflare**: **Compute → Email Service → Email Sending → Onboard Domain** con el dominio de `EMAIL_FROM`
   (recomendado: un subdominio dedicado como `mail.tudominio.cl`, el mismo verificado en Resend de respaldo; así no se tocan el MX/SPF/DMARC de la raíz).
   Las cuentas nuevas parten con un **tope diario de envíos bajo** (no publicado) que sube con el uso: hazlo semanas antes
   de abrir la venta y, si hace falta, pide un aumento en la página de límites de Email Service.
   Revisa que el registro DMARC que agrega no choque con uno existente.
3. **Variables y secretos** (panel de Cloudflare → Workers → `salesianos-bingo` → Settings → Variables and Secrets, o por CLI):
   ```bash
   bunx wrangler secret put MP_ACCESS_TOKEN
   ```
   Carga ahí todas las variables de `.env.example` (incluida `BASE_URL`, `EVENTO_NOMBRE` y, si usas CAPTCHA, `TURNSTILE_SITE_KEY` y `TURNSTILE_SECRET_KEY`).
   Todas se leen en runtime y `keep_vars: true` en `wrangler.jsonc` las conserva en cada despliegue.
4. **Desplegar**: `bunx wrangler login` y luego `bun run deploy`. Probar antes en local con `bun run preview` (usa `.dev.vars` y ejecuta el Durable Object real en Miniflare).
5. **Asignar el dominio**: panel → Workers → `salesianos-bingo` → Settings → Domains & Routes.
   **Ojo con el firewall de la zona**: al pasar por Cloudflare se aplican sus reglas (WAF). Un bloqueo por país
   deja fuera los webhooks de Mercado Pago (llegan desde fuera de Chile), el proxy de imágenes de Gmail y las vistas
   previas de WhatsApp. Si tienes una regla de bloqueo por país en Cloudflare, excluye el host del bingo.
6. **Mercado Pago** → *Tus integraciones* → tu app → **Webhooks**:
   - URL: `https://bingo.tudominio.cl/api/webhooks/mercadopago` (obligatorio: es la única vía de avisos)
   - Eventos: **Pagos** y **Order (Mercado Pago)** (este último para el POS Point)
   - Copia la *clave secreta* en `MP_WEBHOOK_SECRET`.
7. **Crons de conciliación**: definidos en `wrangler.jsonc` (`triggers`), llaman a `/api/cron/conciliar` con `CRON_SECRET`: cada 10 minutos el **rápido** (compras de las últimas 2 horas) y a diario, 09:05 UTC, el **completo** (últimos 3 días). Ver `src/lib/conciliacion.ts`.
8. **Prueba real**: enviar una compra de prueba o `/reenviar` y revisar que el QR se vea dentro del correo.

## Desarrollo

```bash
bun install
cp .env.example .env.local   # completar
bun run dev                  # servidor Next.js local (usa SQLite en .wrangler/bingo-local.sqlite)
bun run preview              # build OpenNext + worker y Durable Object reales en local (.dev.vars)
bun run test                 # pruebas de módulos puros
bun run test:bd              # pruebas del motor SQLite en memoria
```

GitLab CI (`.gitlab-ci.yml`) corre tipos, `bun run test`, `bun run test:bd` y el build en cada merge request y en cada push a una rama sin MR abierto. La imagen `node:26` debe coincidir con `.node-version` e instala la versión de Bun indicada en `package.json` (`packageManager`).

## Reintentos en caja y puerta

- **POS Point**. Si se pierde la conexión, revisa el terminal. La misma pestaña recupera el cobro al recargar. Si el POS no recibió la orden, usa **Recuperar el mismo cobro** durante los primeros cinco minutos. Se conservan el importe, el terminal y el identificador originales. Si sigue sin confirmación, verifica el resultado en Mercado Pago antes de iniciar otra venta.
- **Efectivo y POS manual**. Si falla la respuesta, reintenta con los mismos datos. Si eliges registrar el ingreso después, debes indicar el RUT para que el escáner encuentre la compra.
- **Puerta**. Si se corta la conexión al registrar, vuelve a pulsar **Registrar** en la misma ficha. El reintento conserva el identificador de la operación. Si ya cambiaste de ficha, consulta el saldo antes de marcar un nuevo ingreso.

El esquema SQLite se actualiza automáticamente a la versión 3 al primer acceso. Tras actualizar la aplicación, recarga las pestañas de escáner que estuvieran abiertas para que envíen el identificador de cada operación.

## Día del evento ✅

- [ ] Hacer una compra de prueba real y escanearla.
- [ ] En `/admin`: **Conciliar con Mercado Pago** y revisar que “Correos sin enviar” esté en 0.
- [ ] Revisar en Cloudflare Email Service → Email Sending que los envíos no estén rebotando ni topando el límite diario.
- [ ] Descargar la **lista CSV** y el **respaldo JSON** desde `/admin` (por si falla internet).
- [ ] Revisar en `/admin` las fechas de la venta online (o usar `VENTAS_ABIERTAS=false` para cerrarla a mano).
- [ ] Cada persona abre `/staff` con la clave compartida, escribe su nombre y activa la cámara. Si cambia el operador en el mismo dispositivo, pulsa **Cambiar operador**. Al recargar se vuelve a pedir el nombre.

## Seguridad 🔐

- **Claves**: `ADMIN_PASSWORD` y `STAFF_PASSWORD` deben ser distintas (si son iguales, nadie entra como admin y queda un error en el log) y largas; la de admin, aleatoria y conocida solo por la directiva. Activar Turnstile (`TURNSTILE_SITE_KEY` y `TURNSTILE_SECRET_KEY`) protege además el login de intentos automáticos.
- **Sesiones**: "Salir" invalida esa sesión en el servidor (una copia de la cookie deja de servir). Tras actualizar a esta versión, todos deben entrar de nuevo una vez.
- **Después del evento**: cambiar `STAFF_PASSWORD` y usar **Cerrar todas las sesiones** en `/admin`. La clave de staff la conocen muchos voluntarios y permite registrar ventas en efectivo: cuadrar la caja contra las ventas presenciales del panel.
- **Alerta "correo_no_autorizado"**: alguien intentó comprar con un RUT que ya tiene compras pagadas con otro correo. Puede ser la familia con otro correo, o un tercero que pagó primero con ese RUT. Al autorizar un correo nuevo, revisa los que siguen autorizados y quita los que no sean de la familia (eso invalida su QR).
- **Datos personales**: la lista CSV y el respaldo JSON contienen RUT de alumnos (menores de edad), correos y códigos QR. Guárdalos solo en equipos de la directiva y bórralos cuando ya no se necesiten.
- **CSP**: en Cloudflare, `worker-cloudflare.ts` pone en cada respuesta una política con un nonce nuevo; solo corren los scripts de la app (y Turnstile). En `next dev` rige la política de respaldo de `next.config.ts`.

## Licencia

[MIT](LICENSE) © 2026 Centro de Padres y Madres de Salesianos Alameda.
