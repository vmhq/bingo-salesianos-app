import { qrPng } from "@/lib/email";
import { resumenPorToken } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const alumno = await resumenPorToken(token);
  if (!alumno) return new Response("No encontrado", { status: 404 });
  const png = await qrPng(token);
  return new Response(new Uint8Array(png), {
    headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=3600" },
  });
}
