"use client";

import { useState } from "react";
import { Button } from "@cloudflare/kumo/components/button";
import Icono from "../Icono";

export default function BotonSalir() {
  const [saliendo, setSaliendo] = useState(false);

  async function salir() {
    setSaliendo(true);
    await fetch("/api/staff/logout", { method: "POST" });
    window.location.href = "/staff";
  }

  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      loading={saliendo}
      icon={<Icono nombre="salir" />}
      onClick={salir}
    >
      Salir
    </Button>
  );
}
