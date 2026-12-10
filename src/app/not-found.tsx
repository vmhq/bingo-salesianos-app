import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "No encontrado" };

export default function NoEncontrado() {
  return (
    <main className="angosta no-encontrado">
      <div className="bola-404" aria-hidden="true"><span>404</span></div>
      <h1>No encontrado</h1>
      <p className="muted">El enlace no es válido o expiró.</p>
      <Link className="btn ajustado" href="/">Ir al inicio</Link>
    </main>
  );
}
