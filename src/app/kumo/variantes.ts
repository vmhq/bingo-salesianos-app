import type { BadgeVariant } from "@cloudflare/kumo/components/badge";

/** Variante semántica de Badge de Kumo para el estado de una compra. */
export function varianteEstadoCompra(estado: string): BadgeVariant {
  if (estado === "pagado") return "success";
  if (estado === "pendiente") return "warning";
  if (estado === "rechazado" || estado === "expirado" || estado === "reembolsado") return "error";
  return "secondary";
}

/** Variante semántica de Badge de Kumo para el medio de pago. */
export function varianteMedioPago(medio: string): BadgeVariant {
  if (medio === "efectivo") return "success";
  if (medio === "pos") return "warning";
  if (medio === "mercadopago") return "info";
  return "secondary";
}
