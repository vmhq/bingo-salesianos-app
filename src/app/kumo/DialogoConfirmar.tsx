"use client";

import { useCallback, useRef, useState } from "react";
import { Banner } from "@cloudflare/kumo/components/banner";
import { Button } from "@cloudflare/kumo/components/button";
import { Dialog } from "@cloudflare/kumo/components/dialog";

export type OpcionesConfirmar = {
  titulo: string;
  descripcion: string;
  aviso?: string;
  etiquetaConfirmar?: string;
  etiquetaCancelar?: string;
  peligroso?: boolean;
};

/**
 * Hook que reemplaza `window.confirm()` por un `Dialog` de Kumo con rol `alertdialog`,
 * evitando cierres accidentales al hacer clic fuera y destacando acciones destructivas.
 */
export function usarConfirmar() {
  const [opciones, setOpciones] = useState<OpcionesConfirmar | null>(null);
  const resolverRef = useRef<((aceptado: boolean) => void) | null>(null);

  const cerrar = useCallback((aceptado: boolean) => {
    const resolver = resolverRef.current;
    resolverRef.current = null;
    setOpciones(null);
    resolver?.(aceptado);
  }, []);

  const confirmar = useCallback((opts: OpcionesConfirmar): Promise<boolean> => {
    return new Promise<boolean>((resolve) => {
      resolverRef.current?.(false);
      resolverRef.current = resolve;
      setOpciones(opts);
    });
  }, []);

  const dialogo = (
    <Dialog.Root
      role="alertdialog"
      open={!!opciones}
      onOpenChange={(abierto) => {
        if (!abierto) cerrar(false);
      }}
    >
      <Dialog size="base" className="p-6">
        <Dialog.Title className="kumo-dialogo-titulo">{opciones?.titulo}</Dialog.Title>
        <Dialog.Description className="kumo-dialogo-desc">{opciones?.descripcion}</Dialog.Description>
        {opciones?.aviso && (
          <div className="mt-12">
            <Banner variant="alert" size="sm" description={opciones.aviso} />
          </div>
        )}
        <div className="kumo-dialogo-pie">
          <Button variant="secondary" onClick={() => cerrar(false)}>
            {opciones?.etiquetaCancelar || "Cancelar"}
          </Button>
          <Button
            variant={opciones?.peligroso ? "destructive" : "primary"}
            onClick={() => cerrar(true)}
          >
            {opciones?.etiquetaConfirmar || "Confirmar"}
          </Button>
        </div>
      </Dialog>
    </Dialog.Root>
  );

  return { confirmar, dialogo };
}
