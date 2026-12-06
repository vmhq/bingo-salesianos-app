import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "No encontrado" };

export default function NoEncontrado() {
  return (
    <main>
      <div className="card centro">
        <h1>No encontrado</h1>
        <p className="muted">El enlace no es válido o expiró.</p>
        <Link className="btn" href="/">Ir al inicio</Link>
      </div>
    </main>
  );
}
