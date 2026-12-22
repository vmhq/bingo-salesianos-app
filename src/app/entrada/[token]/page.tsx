import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { resumenPorToken } from "@/lib/db";
import { segun } from "@/lib/plural";
import Boleto from "../../Boleto";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Mi entrada" };

export default async function EntradaPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const alumno = await resumenPorToken(token);
  if (!alumno) notFound();
  const pendientes = Math.max(0, alumno.pagadas - alumno.entregadas);

  return (
    <main>
      <Boleto
        qrToken={alumno.qr_token}
        alumno={alumno}
        datos={[
          { valor: alumno.pagadas, texto: segun(alumno.pagadas, "entrada con cartón", "entradas con cartón") },
          { valor: pendientes, texto: segun(pendientes, "cartón por retirar", "cartones por retirar") },
          { valor: `${alumno.ingresados}/${alumno.pagadas * 2 + alumno.presenciales}`, texto: "personas ingresadas" },
        ]}
      >
        <p className="boleto-nota">
          Muestra este QR en la entrada. Cada entrada = 1 cartón para 2 personas.
          Si tu acompañante llega después, puede ingresar mostrando este mismo QR.
        </p>
      </Boleto>
      <p className="muted chico centro mb-0">
        ¿Necesitas el QR en otro dispositivo? <Link className="enlace" href="/reenviar">Reenviar mi QR</Link>
      </p>
    </main>
  );
}
