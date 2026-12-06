# Plan de implementación – Bingo Salesianos 🎱

## Reglas del negocio
- 1 entrada = 1 cartón = 2 personas. **Sin tope** de entradas.
- Las compras se asocian al **RUT del alumno**. Un RUT puede comprar sin tope (máx. `MAX_POR_COMPRA` por transacción, pero puede repetir).
- **Un solo QR por alumno**, que cubre todas sus entradas pagadas. En la puerta se ve “pagadas / entregadas” y se entregan los cartones pendientes.
- **Correos autorizados por RUT**: el correo de la primera compra pagada queda autorizado. Para volver a comprar con ese RUT hay que usar un correo autorizado; si se paga con otro (compras simultáneas o venta presencial), el pago se registra pero el **QR queda retenido** y no se muestra ni se envía hasta que el admin lo autorice. `/reenviar` solo envía a correos autorizados.
- Precio editable desde `/admin` (tabla `configuracion`); `PRECIO_ENTRADA` es solo el valor de respaldo.

## Arquitectura
| Pieza | Uso |
|---|---|
| Next.js 16 en **Cloudflare Workers** (OpenNext; también corre en Vercel) | Formulario, API, webhook, escáner, panel admin |
| **Supabase** (Postgres) | Datos. RLS activo sin políticas: solo el servidor accede |
| **Mercado Pago Checkout Pro** | Cobro. `external_reference = id de la compra` |
| **Cloudflare Email Service** + **Resend** de respaldo | Correo con el QR |

## Flujo
1. `/` → formulario (RUT alumno validado con dígito verificador, nombre, curso, comprador, correo, cantidad).
2. `POST /api/checkout` → función SQL `crear_compra` (bloqueo atómico de cupo; reserva 30 min) → preferencia MP (expira en 30 min) → redirige a MP.
3. MP notifica a `POST /api/webhooks/mercadopago` → se valida la firma `x-signature` → **se consulta el pago a la API de MP** (nunca se confía en el aviso) → se valida monto y moneda → `registrar_pago_aprobado` (idempotente).
4. Si el pago es nuevo → correo con QR (clave de idempotencia reservada en la BD: `reservar_correo`).
5. `/compra/[id]` → página de retorno; si aún está pendiente, busca el pago en MP (respaldo si el webhook falló).
6. Día del bingo: `/staff` → escáner (cámara) o búsqueda por RUT → `registrar_entrega` (atómica, nunca entrega más de lo pagado).

## A prueba de fallos
- **Webhook perdido** → conciliación en la página de retorno, cron cada 10 minutos (lo reciente) y diario (3 días), y botón “Conciliar ahora” en `/admin`.
- **Webhook repetido** → `mp_payment_id` único + función idempotente.
- **Mismo link pagado dos veces** → se registra como compra extra (no se pierde dinero ni entradas).
- **Correo fallido** → si Cloudflare Email falla (o topa su límite diario) sale por Resend; si ambos fallan se guarda el error y se reintenta en la conciliación; `/reenviar` permite pedirlo de nuevo (RUT + correo).
- **Correo repetido** → cada envío se reserva por clave en `correos_enviados` antes de mandarlo.
- **Doble escaneo / dos celulares** → bloqueo por alumno en la base de datos.
- **Sin internet en la puerta** → exportar CSV desde `/admin` antes del evento.
- **Precio** → se guarda en cada compra; el webhook valida el monto contra esa compra, así que cambiar el precio no afecta pagos en curso.
- **Reembolsos/contracargos** → la compra pasa a `reembolsado` y deja de contar.

## Pasos
1. ✅ Esquema SQL (`supabase/migrations/0001_esquema.sql`).
2. ✅ App Next.js (compra, webhook, correo, escáner, admin, reenvío, conciliación).
3. ✅ Pruebas de RUT y firma del webhook + build.
4. Crear proyecto Supabase y aplicar migración.
5. Crear proyecto Vercel conectado a GitHub y cargar variables.
6. **Tú:** pegar las claves secretas en Vercel (ver README), configurar webhook en MP, verificar dominio en Resend.
7. Prueba general con compras reales de $1.000 y escaneo desde 2 celulares.
8. Antes del evento: subir precio real, exportar CSV de respaldo.

## Venta presencial (efectivo y POS)
- Pestaña **Venta presencial** en `/staff` (staff y admin; todos los registros de pago presencial quedan ahí, `/admin` queda solo para la directiva): RUT, alumno, curso, correo opcional, cantidad, medio (efectivo/POS, con N° de comprobante).
- Se registra como compra **pagada** (`medio_pago`), con opción de **marcar los cartones como entregados** en el mismo paso.
- Si hay correo, se envía el mismo QR del alumno (sirve para todas sus entradas), solo si el correo está autorizado para ese RUT.
- El formulario genera un id único: un doble clic o reintento **no duplica** la venta.
- **Caja de hoy**: totales de efectivo, POS y Mercado Pago del día (hora de Chile) para cuadrar al cierre.

## Cobro automático en POS Point Smart 2
- API **Orders** de Mercado Pago (`type: "point"`): la app envía el monto al terminal; `external_reference` = id de la compra.
- El terminal debe estar en **modo PDV** (se puede activar/desactivar desde la pestaña Venta presencial) y en la misma cuenta de MP.
- Confirmación por 3 vías: sondeo cada 2,5 s desde la caja, webhook `order` y conciliación.
- `registrar_pago_aprobado` marca la compra pagada y, si se pidió, **entrega los cartones en la misma transacción**. Una compra POS nunca genera compras duplicadas.
- Si el POS falla: botón **"Registrar POS manualmente"** (o efectivo).
- Webhook: en el panel de MP activar también el evento **Order (Mercado Pago)**.
- Verificado contra la documentación de MP Chile (Orders Point): monto entero sin decimales, `expiration_time` entre PT30S y PT3H,
  cancelación con `x-allow-cancelable-status: at_terminal` (HTTP 202 = solicitada, se confirma por webhook), estado `action_required`,
  firma del webhook con `data.id` tal cual (se acepta también en minúsculas).
- "Simular estado de la order" solo funciona con credenciales de prueba, por eso no se usa en producción.

## Acompañantes que llegan después
- Cada entrada = 1 cartón + 2 personas. Se llevan **dos contadores** por alumno: cartones entregados (tabla `entregas`) y personas ingresadas (tabla `ingresos`).
- El mismo QR puede escanearse otra vez: si los cartones ya se entregaron pero faltan personas, el escáner muestra **"INGRESO ACOMPAÑANTE"** y solo permite marcar ingresos.
- `registrar_puerta` registra cartones y personas en una transacción, con límites: cartones ≤ pagadas, personas ≤ pagadas × 2.

## Online vs. presencial (definición final)
| | Online (web + Mercado Pago) | Presencial (efectivo / POS) |
|---|---|---|
| Incluye | **1 cartón** | **Solo ingreso, sin cartón** |
| Personas por entrada | 2 | 1 |
| Precio | `precio_entrada` (editable en /admin) | `precio_presencial` (editable en /admin) |
| RUT alumno | Obligatorio | Opcional |
| Ingreso | Escaneando el QR | Se marca al pagar (opcional desmarcarlo) |
- `compras.tipo_entrada` = `carton` | `ingreso`. Personas permitidas por alumno = cartones × 2 + entradas presenciales.
