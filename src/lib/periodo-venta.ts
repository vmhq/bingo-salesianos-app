// Módulo puro (sin server-only ni BD) para poder probarlo con node:test.
// Las fechas se guardan en UTC (ISO 8601); en /admin se escriben y se muestran en la zona horaria del evento.

export const ZONA_POR_DEFECTO = "America/Santiago";

export type PeriodoVenta = { inicio: string | null; termino: string | null };
export type EstadoVenta = "abierta" | "cerrada" | "antes" | "despues";

export const PERIODO_VACIO: PeriodoVenta = { inicio: null, termino: null };

/** Zona de la variable ZONA_HORARIA; si falta o no existe, se usa la del evento por defecto. */
export function resolverZona(valor: string | undefined): string {
  const zona = valor?.trim();
  if (!zona) return ZONA_POR_DEFECTO;
  try {
    new Intl.DateTimeFormat("en", { timeZone: zona });
    return zona;
  } catch {
    return ZONA_POR_DEFECTO;
  }
}

function partesEnZona(ms: number, zona: string) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: zona, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]),
  );
  return { anio: +p.year, mes: +p.month, dia: +p.day, hora: +p.hour, minuto: +p.minute, segundo: +p.second };
}

/** Diferencia entre la hora de la zona y UTC en ese instante (cambia con el horario de verano). */
function desfaseMs(ms: number, zona: string): number {
  const p = partesEnZona(ms, zona);
  return Date.UTC(p.anio, p.mes - 1, p.dia, p.hora, p.minuto, p.segundo) - Math.floor(ms / 1000) * 1000;
}

/**
 * "2026-11-10T09:00" (hora de la zona, formato de <input type="datetime-local">) -> ISO en UTC.
 * Devuelve null si el texto no es una fecha real. Una hora que no existe por el cambio de horario se corre
 * al desfase vigente, y una que ocurre dos veces toma una de las dos.
 */
export function localAUtc(local: string, zona: string): string | null {
  const m = local.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  if (!m) return null;
  const [anio, mes, dia, hora, minuto] = m.slice(1).map(Number);
  const base = Date.UTC(anio, mes - 1, dia, hora, minuto);
  const f = new Date(base);
  if (f.getUTCMonth() !== mes - 1 || f.getUTCDate() !== dia || hora > 23 || minuto > 59) return null;
  // Probar los desfases a ambos lados del cambio. Si se salta la medianoche,
  // avanzar por el hueco (00:00 → 01:00), sin retroceder a las 23:00 de ayer.
  const antes = base - desfaseMs(base - 86_400_000, zona);
  const despues = base - desfaseMs(base + 86_400_000, zona);
  const valido = [antes, despues].find((ms) => ms + desfaseMs(ms, zona) === base);
  return new Date(valido ?? Math.max(antes, despues)).toISOString();
}

/** ISO en UTC -> "2026-11-10T09:00" en la zona, para rellenar el formulario de /admin. */
export function utcALocal(iso: string, zona: string): string {
  const p = partesEnZona(Date.parse(iso), zona);
  const dos = (n: number) => String(n).padStart(2, "0");
  return `${String(p.anio).padStart(4, "0")}-${dos(p.mes)}-${dos(p.dia)}T${dos(p.hora)}:${dos(p.minuto)}`;
}

/** Rango UTC [inicio, fin) del día calendario actual en `zona` (respeta horario de verano/invierno). */
export function rangoDiaUtc(zona: string, ahora = Date.now()): { inicio: string; fin: string } {
  const p = partesEnZona(ahora, zona);
  const dos = (n: number) => String(n).padStart(2, "0");
  const inicio = localAUtc(`${String(p.anio).padStart(4, "0")}-${dos(p.mes)}-${dos(p.dia)}T00:00`, zona)!;
  const manana = new Date(Date.UTC(p.anio, p.mes - 1, p.dia + 1));
  const fin = localAUtc(
    `${String(manana.getUTCFullYear()).padStart(4, "0")}-${dos(manana.getUTCMonth() + 1)}-${dos(manana.getUTCDate())}T00:00`,
    zona,
  )!;
  return { inicio, fin };
}

/** Normaliza lo guardado en la BD: un valor que no sea una fecha válida se trata como no definido. */
export function leerPeriodo(valor: unknown): PeriodoVenta {
  const v = (valor ?? {}) as { inicio?: unknown; termino?: unknown };
  const fecha = (x: unknown) => (typeof x === "string" && Number.isFinite(Date.parse(x)) ? x : null);
  return { inicio: fecha(v.inicio), termino: fecha(v.termino) };
}

/** Motivo por el que el periodo no sirve, o null si está bien. */
export function errorPeriodo(p: PeriodoVenta): string | null {
  if (p.inicio && p.termino && Date.parse(p.termino) <= Date.parse(p.inicio)) {
    return "El término debe ser posterior al inicio.";
  }
  return null;
}

/** `habilitada` = VENTAS_ABIERTAS: es el cierre manual y manda sobre las fechas. */
export function estadoVenta(habilitada: boolean, p: PeriodoVenta, ahora = Date.now()): EstadoVenta {
  if (!habilitada) return "cerrada";
  if (p.inicio && ahora < Date.parse(p.inicio)) return "antes";
  if (p.termino && ahora >= Date.parse(p.termino)) return "despues";
  return "abierta";
}

export function formatearFecha(iso: string, zona: string): string {
  return new Intl.DateTimeFormat("es-CL", { timeZone: zona, dateStyle: "long", timeStyle: "short", hourCycle: "h23" }).format(new Date(iso));
}

/** "01-02-2028, 22:21": versión corta para que el aviso de la portada quepa en una línea, también en celular. */
export function formatearFechaCorta(iso: string, zona: string): string {
  const p = partesEnZona(Date.parse(iso), zona);
  const dos = (n: number) => String(n).padStart(2, "0");
  return `${dos(p.dia)}-${dos(p.mes)}-${p.anio}, ${dos(p.hora)}:${dos(p.minuto)}`;
}

/** Mensaje para quien quiere comprar cuando la venta no está abierta (null si está abierta). */
export function mensajeVenta(estado: EstadoVenta, p: PeriodoVenta, zona: string): string | null {
  if (estado === "antes" && p.inicio) return `La venta de entradas abre el ${formatearFecha(p.inicio, zona)}.`;
  if (estado === "despues" && p.termino) return `La venta online de entradas terminó el ${formatearFecha(p.termino, zona)}.`;
  return estado === "abierta" ? null : "La venta de entradas está cerrada.";
}
