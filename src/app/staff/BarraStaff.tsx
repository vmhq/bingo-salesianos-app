import Link from "next/link";
import type { Rol } from "@/lib/sesion";
import Icono from "../Icono";
import BotonSalir from "./BotonSalir";

/**
 * Barra de las pantallas con sesión: secciones, rol (Staff o Directiva) y salir.
 * `seccion` marca la pestaña actual; en el panel no se pasa.
 */
export default function BarraStaff({ rol, seccion }: { rol: Rol; seccion?: "escaner" | "presencial" | "panel" }) {
  return (
    <div className="barra-staff">
      <nav className="segmentado" aria-label="Secciones">
        <Link href="/staff" aria-current={seccion === "escaner" ? "page" : undefined}><Icono nombre="escanear" />Escáner</Link>
        <Link href="/staff?tab=presencial" aria-current={seccion === "presencial" ? "page" : undefined}><Icono nombre="recibo" />Venta presencial</Link>
        {rol === "admin" && (
          <Link href="/admin" aria-current={seccion === "panel" ? "page" : undefined}><Icono nombre="grafico" />Panel</Link>
        )}
      </nav>
      <div className="barra-staff-fin">
        <span className={rol === "admin" ? "chip-rol directiva" : "chip-rol"}>{rol === "admin" ? "Directiva" : "Staff"}</span>
        <BotonSalir />
      </div>
    </div>
  );
}
