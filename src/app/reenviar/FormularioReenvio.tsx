"use client";

import Link from "next/link";
import { useState } from "react";
import Captcha, { reiniciarCaptcha } from "../Captcha";
import CampoRut from "../CampoRut";
import Icono from "../Icono";

export default function FormularioReenvio({ captchaSiteKey }: { captchaSiteKey: string }) {
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setMsg(""); setError(""); setEnviando(true);
    const f = new FormData(e.currentTarget);
    try {
      const res = await fetch("/api/reenviar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rut: f.get("rut"), email: f.get("email"), captcha: f.get("cf-turnstile-response") || undefined }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Error");
      setMsg(data.mensaje);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error");
    } finally {
      setEnviando(false);
      reiniciarCaptcha(); // el token del CAPTCHA es de un solo uso
    }
  }

  return (
    <main className="angosta">
      <div className="titulo-pagina">
        <span className="icono-tile amarillo" aria-hidden="true"><Icono nombre="correo" /></span>
        <h1>Reenviar mi QR</h1>
        <p className="muted mb-0">Ingresa el RUT del alumno y el correo que usaste al pagar.</p>
      </div>
      <form className="card" onSubmit={enviar}>
        <label htmlFor="rut" className="mt-0">RUT del alumno</label>
        <CampoRut id="rut" name="rut" required />
        <label htmlFor="email">Correo usado en la compra</label>
        <input id="email" name="email" type="email" required autoComplete="email" placeholder="nombre@correo.cl" />
        <Captcha siteKey={captchaSiteKey} />
        <div aria-live="polite">
          {error && <div className="error"><Icono nombre="xCirculo" />{error}</div>}
          {msg && <div className="exito"><Icono nombre="checkCirculo" />{msg}</div>}
        </div>
        <button className="btn" disabled={enviando} aria-busy={enviando}>{enviando ? "Enviando…" : "Reenviar QR"}</button>
        <Link className="btn sec mt-12" href="/">Volver</Link>
      </form>
    </main>
  );
}
