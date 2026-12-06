import "server-only";
import { config } from "./config";

const API = "https://api.mercadopago.com";

export type PagoMP = {
  id: number;
  status: string; // approved | pending | in_process | rejected | cancelled | refunded | charged_back | ...
  status_detail?: string;
  external_reference?: string | null;
  transaction_amount: number;
  transaction_amount_refunded?: number;
  currency_id: string;
  date_approved?: string | null;
};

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
  if (!res.ok) {
    const texto = await res.text().catch(() => "");
    throw new Error(`Mercado Pago ${res.status} en ${ruta}: ${texto.slice(0, 300)}`);
  }
  return (await res.json()) as T;
}

export async function crearPreferencia(opts: {
  compraId: string;
  cantidad: number;
  precio: number;
  compradorNombre: string;
  compradorEmail: string;
  rut: string;
}): Promise<{ id: string; init_point: string }> {
  const base = config.baseUrl;
  const ahora = new Date();
  const expira = new Date(ahora.getTime() + config.reservaMin * 60_000);
  const retorno = `${base}/compra/${opts.compraId}`;
  const esHttps = base.startsWith("https://");

  const body = {
    items: [
      {
        id: "entrada-bingo",
        title: `Entrada ${config.evento.nombre} (1 cartón, 2 personas)`,
        description: `RUT alumno ${opts.rut}`,
        quantity: opts.cantidad,
        unit_price: opts.precio,
        currency_id: "CLP",
      },
    ],
    payer: { name: opts.compradorNombre, email: opts.compradorEmail },
    external_reference: opts.compraId,
    metadata: { compra_id: opts.compraId, rut: opts.rut },
    back_urls: { success: retorno, failure: retorno, pending: retorno },
    // Los avisos llegan por el webhook configurado en el panel de Mercado Pago (firmado).
    // No se usa notification_url aquí para evitar avisos duplicados sin firma válida.
    ...(esHttps ? { auto_return: "approved" } : {}),
    payment_methods: {
      excluded_payment_types: [{ id: "ticket" }, { id: "atm" }],
      installments: 1,
    },
    expires: true,
    expiration_date_from: ahora.toISOString(),
    expiration_date_to: expira.toISOString(),
    statement_descriptor: "BINGO",
  };

  return mp("/checkout/preferences", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "X-Idempotency-Key": `pref-${opts.compraId}` },
  });
}

export async function obtenerPago(paymentId: string): Promise<PagoMP> {
  return mp<PagoMP>(`/v1/payments/${encodeURIComponent(paymentId)}`);
}

/** Reembolso total del pago (sin "amount"). La clave evita repetirlo si se envía dos veces. */
export async function reembolsarPago(paymentId: string, idempotencia: string): Promise<{ id: number; status: string }> {
  return mp(`/v1/payments/${encodeURIComponent(paymentId)}/refunds`, {
    method: "POST",
    body: "{}",
    headers: { "X-Idempotency-Key": idempotencia },
  });
}

export async function buscarPagosPorReferencia(compraId: string): Promise<PagoMP[]> {
  const r = await mp<{ results: PagoMP[] }>(
    `/v1/payments/search?external_reference=${encodeURIComponent(compraId)}&sort=date_created&criteria=desc&limit=20`,
  );
  return r.results || [];
}

/** Busca pagos reembolsados o con contracargo actualizados desde `desdeIso` (respaldo si falló el webhook). */
export async function buscarPagosPorEstado(estado: "refunded" | "charged_back", desdeIso: string): Promise<PagoMP[]> {
  const qs = new URLSearchParams({
    status: estado,
    range: "date_last_updated",
    begin_date: desdeIso,
    end_date: "NOW",
    sort: "date_last_updated",
    criteria: "desc",
    limit: "100",
  });
  const r = await mp<{ results: PagoMP[] }>(`/v1/payments/search?${qs.toString()}`);
  return r.results || [];
}
