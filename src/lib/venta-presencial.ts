import { z } from "zod";
import { esCursoValido } from "./cursos";
import { MAX_CANTIDAD_COMPRA } from "./limites-point";
import { nombreOperador } from "./operador";
import { normalizarRut } from "./rut";

const TextoOpcional = (max: number) =>
  z.string().transform((s) => s.replace(/[\r\n\t]+/g, " ").trim()).pipe(z.string().max(max)).optional().default("");

const Base = z.object({
  id: z.uuid(),
  rut: z.string().trim().max(20).optional().default(""),
  alumnoNombre: TextoOpcional(100),
  curso: z.string().trim().refine((c) => c === "" || esCursoValido(c), "Curso no válido").optional().default(""),
  compradorNombre: TextoOpcional(100),
  email: z.union([z.literal(""), z.string().trim().toLowerCase().pipe(z.email())]).optional().default(""),
  telefono: z.string().trim().max(20).optional().default(""),
  cantidad: z.coerce.number().int().min(1).max(MAX_CANTIDAD_COMPRA),
  ingresar: z.boolean(),
  puesto: z.string().transform(nombreOperador).refine(Boolean, "Escribe al menos 3 letras de tu nombre para registrar la venta."),
});

function validarRut(d: z.infer<typeof Base>, ctx: z.RefinementCtx) {
  if (d.rut && !normalizarRut(d.rut)) {
    ctx.addIssue({ code: "custom", message: "El RUT del alumno no es válido." });
  } else if (!d.ingresar && !d.rut) {
    ctx.addIssue({ code: "custom", message: "Para registrar el ingreso más tarde se necesita el RUT del alumno." });
  }
}

export const VentaManual = Base.extend({
  medio: z.enum(["efectivo", "pos"]),
  referencia: TextoOpcional(60),
}).superRefine(validarRut);

export const VentaPoint = Base.extend({
  terminalId: z.string().trim().min(5).max(100),
}).superRefine(validarRut);

export function datosVenta(d: z.infer<typeof Base>, precio: number, rol: string) {
  const rut = normalizarRut(d.rut) ?? "";
  return {
    compraId: d.id, rut, precio, cantidad: d.cantidad, ingresar: d.ingresar,
    alumnoNombre: d.alumnoNombre, curso: d.curso, compradorNombre: d.compradorNombre,
    email: rut ? d.email : "", telefono: d.telefono,
    staff: `${rol}:${d.puesto}`,
  };
}
