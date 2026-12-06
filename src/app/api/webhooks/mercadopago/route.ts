import { NextResponse } from "next/server";
import { config } from "@/lib/config";
import { db, registrarEvento } from "@/lib/db";
import { validarFirmaMP } from "@/lib/firma";
import { procesarPaymentId } from "@/lib/pagos";
import { obtenerOrden, procesarOrden } from "@/lib/point";
import { ipCliente, permitirPeticion } from "@/lib/proteccion";

export const dynamic = "force-dynamic";

/**
 * Antigüedad máxima de la firma. Es amplia a propósito: si Mercado Pago reintenta un aviso con la firma
 * original, igual se procesa. Lo que se rechace por viejo lo recupera la conciliación (crons y botón en /admin).
 */
const TOLERANCIA_FIRMA_SEG = 24 * 3600;

export async function POST(req: Request) {
  const url = new URL(req.url);
  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    /* algunos avisos vienen solo por query string */
  }

  const tipo = String(body.type || body.topic || url.searchParams.get("type") || url.searchParams.get("topic") || "");
  const dataId =
    url.searchParams.get("data.id") ||
    String((body.data as { id?: unknown } | undefined)?.id ?? "") ||
    (tipo === "payment" ? url.searchParams.get("id") : null) ||
    null;

  if ((tipo !== "payment" && tipo !== "order") || !dataId) {
    // merchant_order u otros: se ignoran, respondemos 200 para que MP no reintente
    return NextResponse.json({ ok: true, ignorado: tipo || "sin_tipo" });
  }

  const secret = config.mpWebhookSecret();
  if (!secret && process.env.NODE_ENV === "production") {
    // Sin secreto no se puede verificar quién envía el aviso: se rechaza (MP reintentará cuando se configure).
    // Mientras tanto, la conciliación automática y la página de retorno siguen confirmando los pagos.
    console.error("MP_WEBHOOK_SECRET no está configurada: aviso rechazado");
    await registrarEvento("webhook", dataId, "error", { mensaje: "MP_WEBHOOK_SECRET no configurada" });
    return NextResponse.json({ error: "webhook no configurado" }, { status: 503 });
  }
  if (secret) {
    const firma = {
      xSignature: req.headers.get("x-signature"),
      xRequestId: req.headers.get("x-request-id"),
      dataId: url.searchParams.get("data.id") || dataId,
      secret,
    };
    // La firma debe ser auténtica y reciente (limita reenvíos de avisos viejos)
    const valida = validarFirmaMP({ ...firma, toleranciaSeg: TOLERANCIA_FIRMA_SEG });
    if (!valida) {
      const vencida = validarFirmaMP(firma); // auténtica pero demasiado antigua
      // Solo ante una firma auténtica pero antigua, si la compra ya llegó a un estado terminal
      // (reembolsado), se responde 200 sin alarma. Jamás se consulta la BD con una firma inválida
      // (evita oráculo de pagos) ni se silencia una compra 'pagado' (podría ser un aviso tardío de reembolso).
      if (vencida) {
        const columna = tipo === "order" ? "mp_order_id" : "mp_payment_id";
        const { data: existente } = await db()
          .from("compras").select("id").eq("estado", "reembolsado").eq(columna, dataId).maybeSingle();
        if (existente) return NextResponse.json({ ok: true, resultado: "ya_registrado" });
      }

      // Diagnóstico (sin datos secretos), limitado por IP para evitar inundar eventos_pago y tapar alertas reales
      const ip = ipCliente(req);
      if (await permitirPeticion(`webhook-invalido:${ip}`, 10, 15)) {
        await registrarEvento("webhook", dataId, vencida ? "firma_vencida" : "firma_invalida", {
          tiene_firma: !!req.headers.get("x-signature"),
          tiene_request_id: !!req.headers.get("x-request-id"),
          query: [...url.searchParams.keys()],
          tipo,
          user_agent: req.headers.get("user-agent")?.slice(0, 80) || null,
        });
      }
      return NextResponse.json({ error: vencida ? "firma vencida" : "firma inválida" }, { status: 401 });
    }
  }

  try {
    const resultado =
      tipo === "order"
        ? await procesarOrden(await obtenerOrden(dataId), "webhook")
        : await procesarPaymentId(dataId, "webhook");
    return NextResponse.json({ ok: true, resultado });
  } catch (e) {
    console.error("webhook", dataId, e);
    await registrarEvento("webhook", dataId, "error", { mensaje: e instanceof Error ? e.message : String(e) });
    // 500 => Mercado Pago reintentará más tarde
    return NextResponse.json({ error: "error temporal" }, { status: 500 });
  }
}
