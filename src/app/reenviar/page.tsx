import type { Metadata } from "next";
import { siteKeyCaptcha } from "@/lib/proteccion";
import FormularioReenvio from "./FormularioReenvio";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Reenviar QR" };

export default function ReenviarPage() {
  return <FormularioReenvio captchaSiteKey={siteKeyCaptcha()} />;
}
