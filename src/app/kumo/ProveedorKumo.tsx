"use client";

import { Toasty } from "@cloudflare/kumo/components/toast";
import { TooltipProvider } from "@cloudflare/kumo/components/tooltip";
import { gestorToasts } from "../Notificaciones";

/** Proveedor de toasts y tooltips de Kumo para los paneles internos (/admin y /staff). */
export default function ProveedorKumo({ children }: { children: React.ReactNode }) {
  return (
    <Toasty toastManager={gestorToasts}>
      <TooltipProvider delay={250}>
        <div className="kumo-raiz">{children}</div>
      </TooltipProvider>
    </Toasty>
  );
}
