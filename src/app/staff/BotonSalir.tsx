"use client";

export default function BotonSalir() {
  async function salir() {
    await fetch("/api/staff/logout", { method: "POST" });
    window.location.href = "/staff";
  }
  return <button className="btn sec pequeno" onClick={salir}>Salir</button>;
}
