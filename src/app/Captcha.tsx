"use client";

import { useEffect, useRef } from "react";
import Script from "next/script";

/** CAPTCHA de Cloudflare Turnstile: solo aparece si el servidor entrega la clave pública en runtime. */

type Turnstile = {
  render: (el: HTMLElement, opciones: Record<string, unknown>) => string;
  reset: (widget?: string) => void;
  remove: (widget: string) => void;
};

declare global {
  interface Window { turnstile?: Turnstile }
}

let widgetActual: string | undefined;

/** Tema efectivo del sitio (selector manual o, si no hay, el del dispositivo). Turnstile no lee nuestro selector. */
function temaSitio(): "light" | "dark" {
  const t = document.documentElement.dataset.tema;
  if (t === "claro") return "light";
  if (t === "oscuro") return "dark";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/** Pide un token nuevo (los tokens son de un solo uso: llamar tras cada envío fallido o exitoso). */
export function reiniciarCaptcha() {
  if (widgetActual) window.turnstile?.reset(widgetActual);
}

/**
 * Widget de Turnstile. Debe ir DENTRO del <form>: agrega el campo oculto "cf-turnstile-response".
 * Se renderiza de forma explícita para que funcione también al navegar entre páginas sin recargar.
 */
export default function Captcha({ siteKey }: { siteKey: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const id = useRef<string | undefined>(undefined);
  const tema = useRef<"light" | "dark" | undefined>(undefined);

  function quitar() {
    if (id.current) window.turnstile?.remove(id.current);
    if (widgetActual === id.current) widgetActual = undefined;
    id.current = undefined;
  }

  function dibujar() {
    if (!siteKey || !ref.current || id.current || !window.turnstile) return;
    tema.current = temaSitio();
    id.current = window.turnstile.render(ref.current, { sitekey: siteKey, language: "es", theme: tema.current });
    widgetActual = id.current;
  }

  useEffect(() => {
    if (!siteKey) return;
    dibujar();
    // Turnstile no permite cambiar el tema de un widget ya dibujado: se vuelve a dibujar si cambia.
    const alCambiarTema = () => {
      if (!id.current || temaSitio() === tema.current) return;
      quitar();
      dibujar();
    };
    const observador = new MutationObserver(alCambiarTema);
    observador.observe(document.documentElement, { attributes: true, attributeFilter: ["data-tema"] });
    const consulta = window.matchMedia("(prefers-color-scheme: dark)");
    consulta.addEventListener("change", alCambiarTema);
    return () => {
      observador.disconnect();
      consulta.removeEventListener("change", alCambiarTema);
      quitar();
    };
  }, [siteKey]);

  if (!siteKey) return null;
  return (
    <>
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        strategy="afterInteractive"
        onReady={dibujar}
      />
      <div ref={ref} style={{ marginTop: 16, display: "flex", justifyContent: "center" }} />
    </>
  );
}
