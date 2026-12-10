"use client";

import Icono from "../Icono";

export default function BotonSalir() {
  async function salir() {
    await fetch("/api/staff/logout", { method: "POST" });
    window.location.href = "/staff";
  }
  return <button type="button" className="enlace-pildora" onClick={salir}><Icono nombre="salir" />Salir</button>;
}
