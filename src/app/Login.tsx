"use client";

import { useState } from "react";
import Captcha, { reiniciarCaptcha } from "./Captcha";
import Icono from "./Icono";

export default function Login({ titulo, captchaSiteKey }: { titulo: string; captchaSiteKey: string }) {
  const [error, setError] = useState("");
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(""); setEnviando(true);
    const f = new FormData(e.currentTarget);
    let mensaje: string;
    try {
      const res = await fetch("/api/staff/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: f.get("password"), captcha: f.get("cf-turnstile-response") || undefined }),
      });
      if (res.ok) { window.location.reload(); return; }
      mensaje = (await res.json().catch(() => ({}))).error || `Error del servidor (${res.status}). Reintenta.`;
    } catch {
      mensaje = "Sin conexión. Revisa tu internet y reintenta.";
    }
    setError(mensaje);
    setEnviando(false);
    reiniciarCaptcha(); // el token del CAPTCHA es de un solo uso
  }

  return (
    <main className="angosta login">
      <div className="titulo-pagina">
        <span className="icono-tile marino" aria-hidden="true"><Icono nombre="candado" /></span>
        <h1>{titulo}</h1>
        <p className="muted mb-0">Solo para el equipo del Centro de Padres y Madres.</p>
      </div>
      <form className="card" onSubmit={enviar}>
        <label htmlFor="password" className="mt-0">Contraseña</label>
        <input id="password" name="password" type="password" required autoComplete="current-password" />
        <Captcha siteKey={captchaSiteKey} />
        {error && <div className="error" role="alert"><Icono nombre="xCirculo" />{error}</div>}
        <button className="btn" disabled={enviando} aria-busy={enviando}>{enviando ? "Entrando…" : "Entrar"}</button>
      </form>
    </main>
  );
}
