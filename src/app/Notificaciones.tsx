"use client";

import { createKumoToastManager } from "@cloudflare/kumo/components/toast";

/** Avisos flotantes ("toasts") de Kumo compartidos entre /admin y /staff. */
export type ClaseNotificacion = "exito" | "error" | "aviso";

export const gestorToasts = createKumoToastManager();

const VARIANTE = {
  exito: "success",
  error: "error",
  aviso: "warning",
} as const;

const TITULO = {
  exito: "Listo",
  error: "No se pudo completar",
  aviso: "Aviso",
} as const;

export function notificar(texto: string, clase: ClaseNotificacion = "exito") {
  gestorToasts.add({
    title: TITULO[clase],
    description: texto,
    variant: VARIANTE[clase],
    // Los errores quedan más tiempo en pantalla para alcanzar a leerlos
    timeout: clase === "error" ? 9000 : 5000,
  });
}

/** El viewport de toasts se monta en ProveedorKumo (layouts de /admin y /staff). */
export default function Notificaciones() {
  return null;
}
