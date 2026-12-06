# Bingo Salesianos 🎱

Venta de entradas (1 cartón = 2 personas) con Mercado Pago, QR por correo y escáner en la puerta.

- **/** formulario de compra · **/reenviar** reenvío del QR
- **/staff** escáner de la entrada (contraseña staff o admin)
- **/staff?tab=presencial** venta presencial en efectivo o POS: registra el pago, marca el ingreso, envía el QR si hay correo y muestra la caja del día (contraseña staff o admin)
- **/admin** (solo admin) panel, precio, conciliación y lista de respaldo CSV
- **/admin → Acciones → Cerrar todas las sesiones**: obliga a todos (staff y directiva) a volver a entrar
- **/admin → Alumnos, correos y QR**: corrección manual por RUT (autorizar/quitar correos, liberar QR retenidos, regenerar el QR, corregir nombre y curso)

Ver [PLAN.md](PLAN.md) para la arquitectura y las medidas contra fallos.

## Puesta en marcha

1. **Supabase**: aplicar en orden las migraciones de `supabase/migrations/` (0001 a 0011).
2. **Hosting**: Cloudflare Workers (recomendado, ver abajo) o Vercel. Variables de entorno según `.env.example`.
3. **Mercado Pago** → *Tus integraciones* → tu app → **Webhooks**:
   - URL: `https://bingo.tudominio.cl/api/webhooks/mercadopago` (obligatorio: es la única vía de avisos)
   - Eventos: **Pagos** y **Order (Mercado Pago)** (este último para el POS Point)
   - Copia la *clave secreta* en `MP_WEBHOOK_SECRET`.
4. **Correo**: en Cloudflare se envía con **Cloudflare Email Service** y **Resend** queda de respaldo
   (si Cloudflare falla o llega a su tope diario, el correo sale por Resend). En Vercel se usa solo Resend.
   - Resend: verifica tu dominio y usa un remitente de ese dominio en `EMAIL_FROM`
     (sin dominio verificado, Resend solo envía a tu propio correo).
5. **Anti-bots**: CAPTCHA Cloudflare Turnstile en compra, reenvío de QR y login de admin/staff.
   Clave pública `NEXT_PUBLIC_TURNSTILE_SITE_KEY` al compilar (secreto de CI o `.env.production.local`) y secreta
   `TURNSTILE_SECRET_KEY` en el worker. Sin alguna de las dos queda solo el límite de compras por IP.

### Cloudflare Workers

Requiere el plan **Workers Paid (US$5/mes)**: el gratis da 10 ms de CPU por petición y las páginas usan más.
El plan incluye 3.000 correos al mes de Email Service.

1. Dominio en Cloudflare: **Compute → Email Service → Email Sending → Onboard Domain** con el dominio de `EMAIL_FROM`
   (recomendado: un subdominio dedicado como `mail.tudominio.cl`, el mismo verificado en Resend; así no se tocan el MX/SPF/DMARC de la raíz).
   Las cuentas nuevas parten con un **tope diario de envíos bajo** (no publicado) que sube con el uso: hazlo semanas antes
   de abrir la venta y, si hace falta, pide un aumento en la página de límites de Email Service.
   Revisa que el registro DMARC que agrega no choque con uno existente.
2. Configura `BASE_URL` en el panel de Cloudflare (Workers → salesianos-bingo → Settings → Variables); `keep_vars: true` en `wrangler.jsonc` la conserva en cada despliegue.
3. Secretos (uno por uno, o en el panel → Workers → salesianos-bingo → Settings → Variables):
   ```bash
   npx wrangler secret put SUPABASE_SECRET_KEY
   ```
   Carga así todas las variables de `.env.example` que tengan valor (también las no secretas, o agrégalas a `vars`).
   Lo que se fija al compilar (`EVENTO_NOMBRE`, título de las páginas estáticas) está en `.env.production`;
   `NEXT_PUBLIC_TURNSTILE_SITE_KEY` se entrega al compilar vía secreto de CI o en `.env.production.local` (ignorado por git).
4. Desplegar: `npx wrangler login` y luego `npm run deploy`. Probar antes en local con `npm run preview` (usa `.dev.vars`).
5. Asignar el dominio: panel → Workers → salesianos-bingo → Settings → Domains & Routes.
   **Ojo con el firewall de la zona**: al pasar por Cloudflare se aplican sus reglas (WAF). Un bloqueo por país
   deja fuera los webhooks de Mercado Pago (llegan desde fuera de Chile), el proxy de imágenes de Gmail y las vistas
   previas de WhatsApp. Si tienes una regla de bloqueo por país en Cloudflare, excluye el host del bingo.
6. Los crons de conciliación están en `wrangler.jsonc` (`triggers`) y llaman a `/api/cron/conciliar` con `CRON_SECRET`: cada 10 minutos el **rápido** (compras de las últimas 2 horas) y a diario, 09:05 UTC, el **completo** (últimos 3 días). Ver `src/lib/conciliacion.ts`. En Vercel queda solo el diario completo.
7. Enviar un correo de prueba real (compra de prueba o `/reenviar`) y revisar que el QR se vea dentro del correo.

## Desarrollo

```bash
npm install
cp .env.example .env.local   # completar
npm run dev
npm test
```

### Pruebas de la base

`npm run test:sql` prueba las funciones SQL (pagos, puerta, reembolsos, límites y permisos) contra un Postgres real. Cada archivo crea una base vacía, le aplica todas las migraciones en orden y la borra al terminar. Solo acepta un Postgres local (en CI, también el servicio `postgres`): nunca apuntar a Supabase.

```bash
docker run -d --name bingo-pg-pruebas -e POSTGRES_PASSWORD=postgres -p 54329:5432 postgres:17-alpine
DATABASE_URL_PRUEBAS=postgres://postgres:postgres@localhost:54329/postgres npm run test:sql
```

GitLab CI (`.gitlab-ci.yml`) corre tipos, `npm test`, `npm run test:sql` y el build, con un Postgres 17 de servicio, en cada merge request y en cada push a una rama sin MR abierto. La imagen `node:26` debe coincidir con `.node-version`.

## Día del evento ✅

- [ ] Hacer una compra de prueba real y escanearla.
- [ ] En `/admin`: **Conciliar con Mercado Pago** y revisar que “Correos sin enviar” esté en 0.
- [ ] (Cloudflare) Revisar en Email Service → Email Sending que los envíos no estén rebotando ni topando el límite diario.
- [ ] Descargar la **lista CSV** de respaldo (por si falla internet).
- [ ] Revisar en `/admin` las fechas de la venta online (o usar `VENTAS_ABIERTAS=false` para cerrarla a mano).
- [ ] Cada puesto: abrir `/staff`, escribir el nombre del puesto y activar la cámara.

## Licencia

[MIT](LICENSE) © 2026 Centro de Padres y Madres de Salesianos Alameda.
