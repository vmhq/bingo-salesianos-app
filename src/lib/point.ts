import "server-only";
import { config } from "./config";
import { db, registrarEvento, type Compra } from "./db";
import { aplicarReembolso, enviarCorreoCompra } from "./pagos";

/**
 * Integración con Mercado Pago Point (Smart 2) usando la API Orders.
 * El terminal debe estar en modo "PDV" (integrado) y en la misma cuenta de Mercado Pago.
 */

const API = "https://api.mercadopago.com";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function mp<T>(ruta: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API}${ruta}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${config.mpAccessToken()}`,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  const texto = await res.text();
  if (!res.ok) throw new ErrorMP(res.status, `Mercado Pago ${res.status} en ${ruta}: ${texto.slice(0, 400)}`);
  return (texto ? JSON.parse(texto) : {}) as T;
}

export class ErrorMP extends Error {
  constructor(public status: number, mensaje: string) {
    super(mensaje);
  }
}

export type Terminal = { id: string; operating_mode?: string; pos_id?: number | string; store_id?: number | string; external_pos_id?: string };

export async function listarTerminales(): Promise<Terminal[]> {
  const r = await mp<{ data?: { terminals?: Terminal[] }; terminals?: Terminal[] }>("/terminals/v1/list?limit=50");
  return r.data?.terminals || r.terminals || [];
}

export async function cambiarModoTerminal(id: string, modo: "PDV" | "STANDALONE") {
  return mp("/terminals/v1/setup", {
    method: "PATCH",
    body: JSON.stringify({ terminals: [{ id, operating_mode: modo }] }),
  });
}

export type OrdenMP = {
  id: string;
  status?: string; // created | at_terminal | processed | canceled | failed | expired | refunded ...
  status_detail?: string;
  external_reference?: string;
  total_amount?: string;
  transactions?: {
    payments?: { id?: string; status?: string; status_detail?: string; amount?: string; paid_amount?: string; tip_amount?: string }[];
  };
};

export async function crearOrdenPoint(opts: { compra: Compra; terminalId: string; descripcion: string }): Promise<OrdenMP> {
  const { compra } = opts;
  return mp<OrdenMP>("/v1/orders", {
    method: "POST",
    headers: { "X-Idempotency-Key": `pos-${compra.id}` },
    body: JSON.stringify({
      type: "point",
      external_reference: compra.id,
      expiration_time: "PT5M", // el cobro queda 5 minutos disponible en el POS
      transactions: { payments: [{ amount: String(compra.monto) }] },
      config: {
        point: { terminal_id: opts.terminalId, print_on_terminal: "no_ticket" },
      },
      description: opts.descripcion.slice(0, 150),
    }),
  });
}

export async function obtenerOrden(id: string): Promise<OrdenMP> {
  return mp<OrdenMP>(`/v1/orders/${encodeURIComponent(id)}`);
}

/**
 * Cancela una orden. En estado "created" es inmediato (HTTP 200).
 * En "at_terminal" MP solo acepta la solicitud (HTTP 202) y la confirma después por webhook.
 */
export async function cancelarOrden(id: string): Promise<OrdenMP> {
  return mp<OrdenMP>(`/v1/orders/${encodeURIComponent(id)}/cancel`, {
    method: "POST",
    headers: {
      "X-Idempotency-Key": crypto.randomUUID(), // MP rechaza claves reutilizadas en cancelaciones
      "x-allow-cancelable-status": "at_terminal",
    },
  });
}

export type EstadoCobro =
  | "esperando" | "en_terminal" | "accion_requerida" | "cancelacion_solicitada"
  | "pagado" | "rechazado" | "cancelado" | "expirado" | "error_monto";

const FINALES_FALLIDOS: Record<string, EstadoCobro> = {
  canceled: "cancelado", cancelled: "cancelado", failed: "rechazado", expired: "expirado", refunded: "cancelado",
};

/**
 * Diagnóstico: guarda la respuesta de MP cada vez que cambia el estado de la orden
 * (incluidos los intentos fallidos en el terminal), para ver el motivo exacto en `eventos_pago`.
 */
async function registrarCambioOrden(compra: Compra, orden: OrdenMP, origen: string) {
  const pago = orden.transactions?.payments?.[0];
  const firma = [orden.status, orden.status_detail, pago?.status, pago?.status_detail].filter(Boolean).join(":").slice(0, 200);
  if (!firma || firma === compra.mp_status) return;
  await db().from("compras").update({ mp_status: firma }).eq("id", compra.id).eq("estado", "pendiente");
  await registrarEvento(origen, `ord:${orden.id}`, `estado:${orden.status}`, { compra: compra.id, orden });
}

/**
 * Procesa el estado de una orden Point (desde sondeo, webhook o conciliación).
 * Idempotente: si ya se registró, no hace nada más.
 */
export async function procesarOrden(orden: OrdenMP, origen: string): Promise<EstadoCobro> {
  const compraId = orden.external_reference || "";
  const { data: compra } = UUID.test(compraId)
    ? await db().from("compras").select("*").eq("id", compraId).maybeSingle<Compra>()
    : { data: null };
  if (!compra) {
    await registrarEvento(origen, `ord:${orden.id}`, "sin_compra", { status: orden.status });
    return "rechazado";
  }
  const st = (orden.status || "").toLowerCase();

  if (compra.estado === "pagado") {
    // Reembolso hecho después (desde el POS o el panel de MP): la compra deja de contar
    if (st === "refunded" && compra.mp_order_id === orden.id) {
      const resultado = await aplicarReembolso(`ord:${orden.id}`, st);
      await registrarEvento(origen, `ord:${orden.id}`, resultado === "reembolsado" ? "reembolsado" : `reembolso_${resultado}`, { compra: compra.id, medio: "pos" });
      return "cancelado";
    }
    return "pagado";
  }
  if (compra.estado === "pendiente") await registrarCambioOrden(compra, orden, origen);

  if (st === "processed") {
    // "amount" es lo que pedimos cobrar; "paid_amount" puede incluir propina (tip_amount), por eso solo se exige que no sea menor.
    const pago = orden.transactions?.payments?.[0];
    const pedido = Math.round(Number(pago?.amount ?? orden.total_amount ?? NaN));
    const pagado = pago?.paid_amount != null ? Math.round(Number(pago.paid_amount)) : pedido;
    if (pedido !== compra.monto || !(pagado >= compra.monto)) {
      await registrarEvento(origen, `ord:${orden.id}`, "monto_invalido", { compra: compra.id, esperado: compra.monto, pedido, pagado });
      return "error_monto";
    }
    const { data, error } = await db().rpc("registrar_pago_aprobado", {
      p_compra_id: compra.id, p_payment_id: `ord:${orden.id}`, p_mp_status: orden.status_detail || st,
    });
    if (error) throw error;
    const fila = (data as { resultado: string; compra_id: string }[])[0];
    await registrarEvento(origen, `ord:${orden.id}`, fila.resultado, { compra: fila.compra_id, medio: "pos" });
    if (fila.resultado === "nuevo") await enviarCorreoCompra(fila.compra_id);
    return "pagado";
  }

  if (FINALES_FALLIDOS[st]) {
    await db().from("compras")
      .update({ estado: "expirado", mp_status: `${st}${orden.status_detail ? `:${orden.status_detail}` : ""}`, updated_at: new Date().toISOString() })
      .eq("id", compra.id).eq("estado", "pendiente");
    return FINALES_FALLIDOS[st];
  }
  if (st === "action_required") return "accion_requerida";
  if (st === "at_terminal") {
    const detalle = orden.transactions?.payments?.[0]?.status_detail;
    return detalle === "cancellation_requested" ? "cancelacion_solicitada" : "en_terminal";
  }
  return "esperando";
}
