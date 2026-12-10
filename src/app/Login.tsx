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
    const res = await fetch("/api/staff/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: f.get("password"), captcha: f.get("cf-turnstile-response") || undefined }),
    });
    if (res.ok) window.location.reload();
    else {
      setError((await res.json().catch(() => ({}))).error || "Error");
      setEnviando(false);
      reiniciarCaptcha(); // el token del CAPTCHA es de un solo uso
    }
  }

  return (
    <main>
      <h1 className="con-icono"><Icono nombre="candado" />{titulo}</h1>
      <form className="card" onSubmit={enviar}>
        <label htmlFor="password">Contraseña</label>
        <input id="password" name="password" type="password" required autoComplete="current-password" />
        <Captcha siteKey={captchaSiteKey} />
        {error && <div className="error"><Icono nombre="xCirculo" />{error}</div>}
        <button className="btn" disabled={enviando} aria-busy={enviando}>{enviando ? "Entrando…" : "Entrar"}</button>
      </form>
    </main>
  );
}
