"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { Badge } from "@cloudflare/kumo/components/badge";
import { Tabs } from "@cloudflare/kumo/components/tabs";
import type { Rol } from "@/lib/sesion";
import Icono from "../Icono";
import BotonSalir from "./BotonSalir";

/**
 * Barra de las pantallas con sesión: secciones con Kumo Tabs, badge de rol (Staff o Directiva) y salir.
 */
export default function BarraStaff({ rol, seccion = "escaner" }: { rol: Rol; seccion?: "escaner" | "presencial" | "panel" }) {
  const [cabecera, setCabecera] = useState<HTMLElement | null>(null);

  useEffect(() => {
    setCabecera(document.getElementById("sesion-staff"));
  }, []);

  const tabs = [
    {
      value: "escaner",
      label: (
        <span className="con-icono">
          <Icono nombre="escanear" />
          Escáner
        </span>
      ),
      render: <Link href="/staff" />,
      nativeButton: false as const,
    },
    {
      value: "presencial",
      label: (
        <span className="con-icono">
          <Icono nombre="recibo" />
          Venta presencial
        </span>
      ),
      render: <Link href="/staff?tab=presencial" />,
      nativeButton: false as const,
    },
    ...(rol === "admin"
      ? [
          {
            value: "panel",
            label: (
              <span className="con-icono">
                <Icono nombre="grafico" />
                Panel
              </span>
            ),
            render: <Link href="/admin" />,
            nativeButton: false as const,
          },
        ]
      : []),
  ];

  return (
    <div className="barra-staff">
      <Tabs
        variant="segmented"
        value={seccion}
        tabs={tabs}
        labels={{ scrollStart: "Desplazar secciones a la izquierda", scrollEnd: "Desplazar secciones a la derecha" }}
      />
      {cabecera && createPortal(
        <>
          <Badge variant={rol === "admin" ? "error" : "warning"}>
            {rol === "admin" ? "Directiva" : "Staff"}
          </Badge>
          <BotonSalir />
        </>,
        cabecera,
      )}
    </div>
  );
}
