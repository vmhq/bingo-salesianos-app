"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { EstadoCobro } from "@/lib/point";

type Cobro = {
  compraId: string;
  monto: number;
  cantidad: number;
  estado: EstadoCobro;
  aviso?: string;
  sinOrden?: boolean;
  sondeoDetenido?: boolean;
};

export type ResultadoVenta = {
  duplicado?: boolean; monto: number; cantidad: number; ingresar: boolean; medio: "point" | "efectivo" | "pos";
  correo: "enviado" | "sin_correo" | "error" | "ya_registrada" | "retenido";
  alumno: { nombre: string; curso: string; rut: string } | null;
};

const CLAVE = "bingo_cobro_point";

export function esFallido(estado: EstadoCobro) {
  return ["rechazado", "cancelado", "expirado", "error_monto"].includes(estado);
}

// Solo se conserva la referencia del intento en esta pestaña, sin datos del alumno.
function recordar(cobro: Cobro | null) {
  try {
    if (cobro) {
      const { compraId, monto, cantidad } = cobro;
      sessionStorage.setItem(CLAVE, JSON.stringify({ compraId, monto, cantidad }));
    } else sessionStorage.removeItem(CLAVE);
  } catch { /* El sondeo sigue funcionando sin almacenamiento. */ }
}

export function usarCobroPoint(
  alPagar: (resultado: ResultadoVenta) => void,
  alVolver: (id: string, error: string) => void,
) {
  const [cobro, setCobro] = useState<Cobro | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [revision, setRevision] = useState(0);
  const activo = useRef<string | null>(null);

  function cerrar() {
    activo.current = null;
    recordar(null);
    setCobro(null);
    setOcupado(false);
  }

  useEffect(() => {
    try {
      const guardado = JSON.parse(sessionStorage.getItem(CLAVE) || "null");
      if (guardado && typeof guardado.compraId === "string" && Number.isInteger(guardado.monto)
        && Number.isInteger(guardado.cantidad)) {
        activo.current = guardado.compraId;
        setCobro({ ...guardado, estado: "esperando" });
      }
    } catch { recordar(null); }
    return () => { activo.current = null; };
  }, []);

  const pagado = useEffectEvent(alPagar);
  const volver = useEffectEvent(alVolver);
  const id = cobro?.compraId;
  const consultar = !!cobro && !esFallido(cobro.estado) && !cobro.sondeoDetenido && !ocupado;
  useEffect(() => {
    if (!id || !consultar) return;
    const compraId = id;
    const control = new AbortController();
    const inicio = Date.now();
    let temporizador: ReturnType<typeof setTimeout>;
    async function sondear() {
      try {
        const r = await fetch(`/api/staff/pos/estado?compra=${encodeURIComponent(compraId)}`, { signal: control.signal });
        if (r.status === 401) { window.location.reload(); return; }
        const d = await r.json();
        if (control.signal.aborted || activo.current !== id) return;
        if (r.status === 404) {
          cerrar();
          volver(compraId, "La caja no encontró la orden. Reintenta con los mismos datos.");
          return;
        }
        if (!r.ok || !d.estado) throw new Error();
        if (d.estado === "pagado") {
          cerrar();
          pagado({ ...d, medio: "point" });
          return;
        }
        setCobro((c) => c && {
          ...c, estado: d.estado, monto: d.monto ?? c.monto, cantidad: d.cantidad ?? c.cantidad,
          sinOrden: d.sinOrden, sondeoDetenido: d.recuperable === false,
          aviso: d.recuperable === false ? "La orden ya no se puede reenviar. Verifica el resultado en Mercado Pago."
            : d.sinOrden ? "No se confirmó el envío. Revisa el terminal antes de recuperar este cobro." : d.aviso,
        });
        if (d.recuperable === false) return;
        if (esFallido(d.estado)) { recordar(null); return; }
      } catch {
        if (control.signal.aborted) return;
        setCobro((c) => c && { ...c, aviso: "Sin respuesta. Reintentando…" });
      }
      if (Date.now() - inicio >= 6 * 60_000) {
        setCobro((c) => c && { ...c, sondeoDetenido: true, aviso: "Revisa el POS antes de continuar." });
      } else {
        // No superponer peticiones lentas ni permitir que una respuesta vieja reemplace a otra.
        temporizador = setTimeout(sondear, 3000);
      }
    }
    void sondear();
    return () => { control.abort(); clearTimeout(temporizador); };
  }, [id, consultar, revision]);

  function consultarAhora() {
    setCobro((c) => c && { ...c, sondeoDetenido: false });
    setRevision((n) => n + 1);
  }

  async function enviar(intento: Cobro, datos: object) {
    if (ocupado) return;
    activo.current = intento.compraId;
    recordar(intento);
    setOcupado(true);
    try {
      const r = await fetch("/api/staff/pos/cobrar", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(datos),
      });
      if (r.status === 401) { window.location.reload(); return; }
      const d = await r.json();
      if (activo.current !== intento.compraId) return;
      if ((r.status === 400 && !intento.sinOrden) || d.rechazado) {
        cerrar();
        alVolver(d.rechazado ? crypto.randomUUID() : intento.compraId, d.error);
        return;
      }
      if (!r.ok || d.compraId !== intento.compraId) throw new Error();
      const actual: Cobro = { ...intento, monto: d.monto, cantidad: d.cantidad, sinOrden: false, sondeoDetenido: false };
      recordar(actual);
      setCobro(actual);
    } catch {
      if (activo.current === intento.compraId) {
        setCobro({ ...intento, sondeoDetenido: false, aviso: "Consultando el cobro original. Evita cobrar de nuevo." });
      }
    } finally {
      setOcupado(false);
    }
  }

  async function cancelar() {
    if (!id || ocupado) return;
    setOcupado(true);
    try {
      const r = await fetch("/api/staff/pos/cancelar", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ compra: id }),
      });
      if (r.status === 401) { window.location.reload(); return; }
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      // Volver a consultar la compra, incluso si el POS solo aceptó la solicitud.
      consultarAhora();
    } catch (e) {
      setCobro((c) => c && { ...c, aviso: e instanceof Error && e.message || "Verifica la cancelación en el POS." });
    } finally {
      setOcupado(false);
    }
  }

  return {
    cobro, ocupado, cerrar, consultarAhora, cancelar,
    cobrar: (compraId: string, monto: number, cantidad: number, datos: object) =>
      enviar({ compraId, monto, cantidad, estado: "esperando" }, datos),
    recuperar: () => { if (cobro) void enviar(cobro, { recuperarId: cobro.compraId }); },
  };
}
