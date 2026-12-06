/** Une un nombre visible y una dirección en el formato "Nombre <correo>" que acepta Resend. */
export function armarRemitente(nombre: string | undefined, from: string | undefined): string {
  const valor = (from || "onboarding@resend.dev").trim();
  const m = valor.match(/^(.*)<([^>]+)>\s*$/);
  const direccion = (m ? m[2] : valor).trim();
  const nombreFinal = (nombre?.trim() || (m ? m[1].trim().replace(/^"|"$/g, "") : "") || "Bingo Salesianos").replace(/["<>\r\n]/g, "");
  return /[,;:()@.]/.test(nombreFinal) ? `"${nombreFinal}" <${direccion}>` : `${nombreFinal} <${direccion}>`;
}
