"use client";

import Link from "next/link";
import { useState } from "react";
import Captcha, { reiniciarCaptcha } from "../Captcha";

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
    <main>
      <h1>Reenviar mi QR 📩</h1>
      <form className="card" onSubmit={enviar}>
        <p className="muted">Ingresa el RUT del alumno y el correo que usaste al pagar.</p>
        <label htmlFor="rut">RUT del alumno</label>
        <input id="rut" name="rut" required placeholder="12.345.678-9" />
        <label htmlFor="email">Correo usado en la compra</label>
        <input id="email" name="email" type="email" required />
        <Captcha siteKey={captchaSiteKey} />
        {error && <div className="error">{error}</div>}
        {msg && <div className="exito">{msg}</div>}
        <button className="btn" disabled={enviando}>{enviando ? "Enviando…" : "Reenviar QR"}</button>
        <Link className="btn sec" href="/">Volver</Link>
      </form>
    </main>
  );
}
