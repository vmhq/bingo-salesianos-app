import "server-only";
import { randomBytes } from "node:crypto";
import { correosAutorizados, db, registrarEvento, resumenPorId, type Compra } from "./db";
import { buscarPagosPorEstado, buscarPagosPorReferencia, obtenerPago, type PagoMP } from "./mercadopago";
import { EnvioEnCurso, enviarCorreoEntrada } from "./email";
import { correoVigente } from "./correo";
import { OPCIONES, type ModoConciliacion } from "./conciliacion";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function obtenerCompra(id: string): Promise<Compra | null> {
  if (!UUID.test(id)) return null;
  const { data, error } = await db().from("compras").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  return data as Compra | null;
}

/** Envía (o reintenta) el correo de una compra pagada. Nunca lanza error. */
export async function enviarCorreoCompra(compraId: string): Promise<boolean> {
  try {
    const compra = await obtenerCompra(compraId);
    if (!compra || compra.estado !== "pagado" || !compra.comprador_email || compra.qr_retenido) return false;
    const alumno = await resumenPorId(compra.alumno_id);
    if (!alumno) return false;
    if (!correoVigente(compra.comprador_email, await correosAutorizados(alumno.id))) return false;
    await enviarCorreoEntrada({
      para: compra.comprador_email,
      compradorNombre: compra.comprador_nombre,
      alumno,
      cantidadCompra: compra.cantidad,
      tipo: compra.tipo_entrada,
      idempotencia: `entrada-${compra.id}`,
    });
    await db().from("compras").update({ email_enviado_at: new Date().toISOString(), email_error: null }).eq("id", compra.id);
    return true;
  } catch (e) {
    if (e instanceof EnvioEnCurso) return false; // otro proceso lo está enviando: no es un error
    const msg = e instanceof Error ? e.message : String(e);
    console.error("Error enviando correo", compraId, msg);
    await db().from("compras").update({ email_error: msg.slice(0, 500) }).eq("id", compraId);
    return false;
  }
}

/**
 * Registra un reembolso y deja sin efecto el QR entregado (idempotente, ver registrar_reembolso).
 * Como el QR es uno por alumno, si al RUT le quedan entradas se envía el nuevo a sus correos autorizados.
 */
export async function aplicarReembolso(paymentId: string, mpStatus: string): Promise<string> {
  const { data, error } = await db().rpc("registrar_reembolso", {
    p_payment_id: paymentId, p_mp_status: mpStatus, p_nuevo_token: randomBytes(16).toString("hex"),
  });
  if (error) throw error;
  const fila = (data as { resultado: string; alumno_afectado: string | null; qr_cambiado: boolean }[])[0];
  if (fila.qr_cambiado && fila.alumno_afectado) {
    try {
      const alumno = await resumenPorId(fila.alumno_afectado);
      if (alumno && alumno.pagadas + alumno.presenciales > 0) await enviarQrAutorizados(alumno.id, "qr-reembolso");
    } catch (e) {
      console.error("aplicarReembolso: envío del QR nuevo", fila.alumno_afectado, e);
    }
  }
  return fila.resultado;
}

/**
 * Procesa un pago YA obtenido desde la API de Mercado Pago (fuente de verdad).
 * Idempotente: se puede llamar muchas veces con el mismo pago.
 */
export async function procesarPago(pago: PagoMP, origen: string): Promise<string> {
  const paymentId = String(pago.id);
  const compraId = pago.external_reference || "";
  const compra = await obtenerCompra(compraId);

  if (!compra) {
    await registrarEvento(origen, paymentId, "sin_compra", { external_reference: compraId, status: pago.status });
    return "sin_compra";
  }

  if (pago.status === "approved") {
    if (pago.currency_id !== "CLP" || Math.round(pago.transaction_amount) !== compra.monto) {
      await registrarEvento(origen, paymentId, "monto_invalido", {
        compra: compra.id, esperado: compra.monto, recibido: pago.transaction_amount, moneda: pago.currency_id,
      });
      return "monto_invalido";
    }
    const reembolsadoParcial = pago.status_detail === "partially_refunded" || (pago.transaction_amount_refunded ?? 0) > 0;
    if (reembolsadoParcial) {
      await registrarEvento(origen, paymentId, "reembolso_parcial", {
        compra: compra.id, monto: compra.monto, reembolsado: pago.transaction_amount_refunded ?? null, detalle: pago.status_detail ?? null,
      });
    }
    const { data, error } = await db().rpc("registrar_pago_aprobado", {
      p_compra_id: compra.id, p_payment_id: paymentId, p_mp_status: pago.status_detail || pago.status,
    });
    if (error) throw error;
    const fila = (data as { resultado: string; compra_id: string }[])[0];
    await registrarEvento(origen, paymentId, fila.resultado, { compra: fila.compra_id });

    if (fila.resultado === "nuevo" || fila.resultado === "extra") {
      await enviarCorreoCompra(fila.compra_id);
    }
    return fila.resultado;
  }

  if (pago.status === "refunded" || pago.status === "charged_back") {
    const resultado = await aplicarReembolso(paymentId, pago.status);
    await registrarEvento(origen, paymentId, resultado === "reembolsado" ? "reembolsado" : `reembolso_${resultado}`, { compra: compra.id });
    return "reembolsado";
  }

  if ((pago.status === "rejected" || pago.status === "cancelled") && compra.estado === "pendiente") {
    // Se guarda el estado, pero la compra puede volver a intentarse con el mismo link.
    await db().from("compras").update({ mp_status: pago.status, updated_at: new Date().toISOString() })
      .eq("id", compra.id).eq("estado", "pendiente");
  }
  await registrarEvento(origen, paymentId, `estado_${pago.status}`, { compra: compra.id });
  return pago.status;
}

export async function procesarPaymentId(paymentId: string, origen: string): Promise<string> {
  const pago = await obtenerPago(paymentId);
  return procesarPago(pago, origen);
}

/**
 * Variante segura para la página de retorno /compra/[id]: solo procesa el pago si realmente
 * pertenece a esa compra (evita sondear o procesar payment_id ajenos desde la URL pública).
 */
export async function procesarPaymentDeCompra(paymentId: string, compraId: string, origen: string): Promise<string> {
  const pago = await obtenerPago(paymentId);
  if ((pago.external_reference || "") !== compraId) return "compra_distinta";
  return procesarPago(pago, origen);
}

/** Busca en MP los pagos de una compra (respaldo si el webhook no llegó). */
export async function conciliarCompra(compraId: string, origen = "conciliacion"): Promise<void> {
  const pagos = await buscarPagosPorReferencia(compraId);
  for (const p of pagos) {
    if (["approved", "refunded", "charged_back"].includes(p.status)) {
      await procesarPago(p, origen);
    }
  }
}

/**
 * Revisa compras pendientes o expiradas recientes y correos no enviados. El modo define cuánto
 * hacia atrás mira (ver conciliacion.ts): "rapido" cada 10 minutos, "completo" una vez al día y en /admin.
 */
export async function conciliarTodo(
  modo: ModoConciliacion = "completo",
): Promise<{ modo: ModoConciliacion; revisadas: number; correos: number; expiradas: number }> {
  const op = OPCIONES[modo];
  const hace = (horas: number) => new Date(Date.now() - horas * 3600_000).toISOString();
  const { data: pendientes, error } = await db()
    .from("compras").select("id, estado, mp_order_id").in("estado", ["pendiente", "expirado"])
    .or("mp_preference_id.not.is.null,mp_order_id.not.is.null")
    .gte("created_at", hace(op.horasCompras))
    // En el modo rápido se priorizan las más antiguas de la ventana para evitar inanición por ráfagas recientes
    .order("created_at", { ascending: modo === "rapido" })
    .limit(op.maxCompras);
  if (error) throw error;

  let revisadas = 0;
  const point = await import("./point");
  for (const c of pendientes || []) {
    // Las expiradas de Checkout Pro se revisan igual, por si MP aprobó el pago tarde y el
    // webhook no llegó. Las órdenes POS expiradas ya son definitivas: no se consultan.
    if (c.estado === "expirado" && c.mp_order_id) continue;
    if (c.mp_order_id) {
      try {
        await point.procesarOrden(await point.obtenerOrden(c.mp_order_id), "conciliacion");
        revisadas++;
      } catch (e) {
        console.error("Error conciliando orden POS", c.id, e);
      }
      continue;
    }
    try {
      await conciliarCompra(c.id);
      revisadas++;
    } catch (e) {
      console.error("Error conciliando", c.id, e);
    }
  }

  if (modo === "completo") {
    // Respaldo de reembolsos/contracargos hechos en el panel de MP cuyo webhook no llegó o venció
    const desde = hace(op.horasCompras);
    for (const estado of ["refunded", "charged_back"] as const) {
      try {
        for (const p of await buscarPagosPorEstado(estado, desde)) {
          if (p.external_reference && UUID.test(p.external_reference)) {
            await procesarPago(p, "conciliacion_reembolso");
            revisadas++;
          }
        }
      } catch (e) {
        console.error("Error conciliando reembolsos", estado, e);
      }
    }
  }

  // En el modo rápido solo se reintentan correos recientes: uno que falla siempre (p. ej. un correo
  // inexistente) no se reintenta cada 10 minutos para siempre; el completo lo sigue intentando a diario.
  let consultaCorreos = db()
    .from("compras").select("id").eq("estado", "pagado").eq("qr_retenido", false).is("email_enviado_at", null).not("comprador_email", "is", null);
  if (op.horasCorreos !== null) consultaCorreos = consultaCorreos.gte("pagado_at", hace(op.horasCorreos));
  const { data: sinCorreo } = await consultaCorreos.limit(op.maxCorreos);
  let correos = 0;
  for (const c of sinCorreo || []) if (await enviarCorreoCompra(c.id)) correos++;

  const limite = new Date(Date.now() - 24 * 3600_000).toISOString();
  const { data: exp } = await db()
    .from("compras").update({ estado: "expirado", updated_at: new Date().toISOString() })
    .eq("estado", "pendiente").lt("created_at", limite).select("id");

  return { modo, revisadas, correos, expiradas: exp?.length || 0 };
}

/** Envía el QR (vigente) a cada correo autorizado del alumno. Devuelve cuántos se enviaron. */
export async function enviarQrAutorizados(alumnoId: string, motivo = "qr-nuevo"): Promise<number> {
  const alumno = await resumenPorId(alumnoId);
  if (!alumno) return 0;
  let enviados = 0;
  for (const email of await correosAutorizados(alumnoId)) {
    const { data } = await db().from("compras").select("comprador_nombre, cantidad, tipo_entrada")
      .eq("alumno_id", alumnoId).eq("estado", "pagado").eq("comprador_email", email)
      .order("pagado_at", { ascending: false }).limit(1);
    const compra = data?.[0];
    try {
      await enviarCorreoEntrada({
        para: email,
        compradorNombre: compra?.comprador_nombre || "",
        alumno,
        cantidadCompra: compra?.cantidad ?? 0,
        tipo: compra?.tipo_entrada,
        actualizado: true,
        idempotencia: `${motivo}-${alumnoId}-${email}-${alumno.qr_token}`,
      });
      enviados++;
    } catch (e) {
      console.error("enviarQrAutorizados", alumnoId, e);
    }
  }
  return enviados;
}
