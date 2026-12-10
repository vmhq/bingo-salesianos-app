import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { resumenPorToken } from "@/lib/db";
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
          { icono: "ticket", valor: alumno.pagadas, texto: alumno.pagadas === 1 ? "entrada con cartón" : "entradas con cartón" },
          { icono: "recibo", valor: pendientes, texto: "cartones por retirar" },
          { icono: "personas", valor: `${alumno.ingresados}/${alumno.pagadas * 2 + alumno.presenciales}`, texto: "personas ingresadas" },
        ]}
      >
        <p className="boleto-nota">
          Muestra este QR en la entrada. Cada entrada = 1 cartón para 2 personas.
          Si tu acompañante llega después, puede ingresar mostrando este mismo QR.
        </p>
      </Boleto>
    </main>
  );
}
