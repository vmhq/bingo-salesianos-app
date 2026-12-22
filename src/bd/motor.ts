// Motor de base de datos SQLite síncrono: concentra todas las reglas de negocio atómicas y consultas.
// Corre sin cambios dentro de Durable Objects (producción/preview), node:sqlite (next dev) y bun:sqlite (pruebas).

import { aplicarMigraciones, VERSION_ESQUEMA } from "./esquema";
import type {
  Compra,
  CompraConAlumno,
  CompraFicha,
  DatosCrearCompra,
  DatosCrearCompraPos,
  DatosPanelAdmin,
  DatosVentaPresencial,
  Estadisticas,
  EventoPago,
  FichaAlumno,
  FiltroCompras,
  MedioPago,
  ParamSql,
  RespaldoBD,
  ResultadoCompraPos,
  ResultadoIntentoLogin,
  ResultadoPagoAprobado,
  ResultadoPuerta,
  ResultadoReembolso,
  ResultadoReservaCorreo,
  ResultadoVentaPresencial,
  ResumenAlumno,
  SqliteSincrono,
  TipoEntrada,
} from "./tipos";

const ALERTAS_EVENTOS = [
  "firma_invalida",
  "firma_vencida",
  "monto_invalido",
  "reembolso_parcial",
  "login_rafaga_global",
  "correo_no_autorizado",
  "sin_compra",
  "error",
] as const;

export function generarTokenQr(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function nullSiVacio(s: string | null | undefined): string | null {
  return s && s.length > 0 ? s : null;
}

function normalizarEmail(s: string | null | undefined): string | null {
  return s && s.length > 0 ? s.toLowerCase() : null;
}

function escaparLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

function haceMs(ms: number, ahoraMs = Date.now()): string {
  return new Date(ahoraMs - ms).toISOString();
}

function parsearJson(texto: string | null | undefined): unknown {
  if (texto == null) return null;
  try {
    return JSON.parse(texto);
  } catch {
    return texto;
  }
}

function aCompra(r: Record<string, unknown>): Compra {
  return {
    id: String(r.id),
    alumno_id: (r.alumno_id as string | null) ?? null,
    tipo_entrada: r.tipo_entrada as TipoEntrada,
    cantidad: Number(r.cantidad),
    precio_unitario: Number(r.precio_unitario),
    monto: Number(r.monto),
    comprador_nombre: String(r.comprador_nombre),
    comprador_email: (r.comprador_email as string | null) ?? null,
    comprador_telefono: (r.comprador_telefono as string | null) ?? null,
    estado: r.estado as Compra["estado"],
    mp_preference_id: (r.mp_preference_id as string | null) ?? null,
    mp_payment_id: (r.mp_payment_id as string | null) ?? null,
    mp_status: (r.mp_status as string | null) ?? null,
    pagado_at: (r.pagado_at as string | null) ?? null,
    email_enviado_at: (r.email_enviado_at as string | null) ?? null,
    email_error: (r.email_error as string | null) ?? null,
    origen_id: (r.origen_id as string | null) ?? null,
    medio_pago: r.medio_pago as MedioPago,
    referencia: (r.referencia as string | null) ?? null,
    registrado_por: (r.registrado_por as string | null) ?? null,
    mp_order_id: (r.mp_order_id as string | null) ?? null,
    es_point: Boolean(r.es_point),
    entregar_al_pagar: Boolean(r.entregar_al_pagar),
    qr_retenido: Boolean(r.qr_retenido),
    alumno_nombre: (r.alumno_nombre as string | null) ?? null,
    alumno_curso: (r.alumno_curso as string | null) ?? null,
    created_at: String(r.created_at),
    updated_at: String(r.updated_at),
  };
}

function aCompraConAlumno(r: Record<string, unknown>): CompraConAlumno {
  const compra = aCompra(r);
  const alumnos = r.a_rut != null
    ? { rut: String(r.a_rut), nombre: String(r.a_nombre), curso: String(r.a_curso) }
    : null;
  return { ...compra, alumnos };
}

function aResumen(r: Record<string, unknown>): ResumenAlumno {
  return {
    id: String(r.id),
    rut: String(r.rut),
    nombre: String(r.nombre),
    curso: String(r.curso),
    qr_token: String(r.qr_token),
    pagadas: Number(r.pagadas),
    entregadas: Number(r.entregadas),
    ingresados: Number(r.ingresados),
    presenciales: Number(r.presenciales),
    emails: (r.emails as string | null) ?? null,
    created_at: String(r.created_at),
  };
}

const SELECT_COMPRA_CON_ALUMNO = `
  SELECT c.*, a.rut AS a_rut, a.nombre AS a_nombre, a.curso AS a_curso
  FROM compras c
`;

export class MotorBingo {
  constructor(private readonly sql: SqliteSincrono) {
    aplicarMigraciones(this.sql);
  }

  // ---------- Helpers internos (siempre llamados dentro de una transacción) ----------

  private asegurarAlumno(rut: string, nombre: string, curso: string, ahora: string): string {
    const existente = this.sql.exec<{ id: string }>("SELECT id FROM alumnos WHERE rut = ?", rut)[0];
    if (existente) return existente.id;
    const id = crypto.randomUUID();
    this.sql.exec(
      "INSERT INTO alumnos (id, rut, nombre, curso, qr_token, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      id,
      rut,
      nombre,
      curso,
      generarTokenQr(),
      ahora,
    );
    return id;
  }

  private aplicarReglaCorreoInterno(compraId: string, ahora: string): boolean {
    const fila = this.sql.exec<Record<string, unknown>>("SELECT * FROM compras WHERE id = ?", compraId)[0];
    if (!fila) return false;
    const c = aCompra(fila);
    if (!c.alumno_id || !c.comprador_email) return false;

    const email = c.comprador_email.toLowerCase();
    const yaAutorizado = this.sql.exec<{ ok: number }>(
      "SELECT 1 AS ok FROM correos_autorizados WHERE alumno_id = ? AND email = ? LIMIT 1",
      c.alumno_id,
      email,
    )[0];
    if (yaAutorizado) return false;

    const tieneCorreos = this.sql.exec<{ ok: number }>(
      "SELECT 1 AS ok FROM correos_autorizados WHERE alumno_id = ? LIMIT 1",
      c.alumno_id,
    )[0];
    const tieneOtrasPagadas = this.sql.exec<{ ok: number }>(
      "SELECT 1 AS ok FROM compras WHERE alumno_id = ? AND id <> ? AND estado = 'pagado' LIMIT 1",
      c.alumno_id,
      c.id,
    )[0];

    if (!tieneCorreos && !tieneOtrasPagadas) {
      this.sql.exec(
        "INSERT INTO correos_autorizados (alumno_id, email, origen, agregado_por, created_at) VALUES (?, ?, 'primera_compra', ?, ?)",
        c.alumno_id,
        email,
        c.registrado_por ?? "web",
        ahora,
      );
      return false;
    }

    this.sql.exec(
      "UPDATE compras SET qr_retenido = 1, updated_at = ? WHERE id = ?",
      ahora,
      c.id,
    );
    return true;
  }

  // ---------- Procedimientos atómicos de negocio (equivalentes a los RPCs de Postgres) ----------

  /** Crea una compra online pendiente respetando el cupo máximo (p.max <= 0 = sin tope). */
  crearCompra(p: DatosCrearCompra): string {
    return this.sql.transactionSync(() => {
      const ahora = new Date().toISOString();
      if (p.max > 0) {
        const desdeReserva = haceMs(p.reservaMin * 60_000);
        const ocupadas = Number(
          this.sql.exec<{ n: number }>(
            `SELECT COALESCE(SUM(cantidad), 0) AS n FROM compras
              WHERE estado = 'pagado'
                 OR (estado = 'pendiente' AND created_at > ?)`,
            desdeReserva,
          )[0]?.n ?? 0,
        );
        if (ocupadas + p.cantidad > p.max) {
          throw new Error("AGOTADO");
        }
      }

      const alumnoId = this.asegurarAlumno(p.rut, p.alumnoNombre, p.curso, ahora);
      const compraId = crypto.randomUUID();
      this.sql.exec(
        `INSERT INTO compras (
           id, alumno_id, cantidad, precio_unitario, monto,
           comprador_nombre, comprador_email, comprador_telefono,
           alumno_nombre, alumno_curso, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        compraId,
        alumnoId,
        p.cantidad,
        p.precio,
        p.cantidad * p.precio,
        p.compradorNombre,
        p.email.toLowerCase(),
        nullSiVacio(p.telefono),
        p.alumnoNombre,
        p.curso,
        ahora,
        ahora,
      );
      return compraId;
    });
  }

  /** Un ID de venta identifica el mismo pedido, incluso si después cambia el precio. */
  private ventaExistente(p: DatosCrearCompraPos | DatosVentaPresencial): Compra | null {
    if (!p.ingresar && !p.rut.trim()) throw new Error("INGRESO_SIN_RUT");
    const c = this.obtenerCompra(p.compraId);
    if (!c) return null;
    const point = "terminalId" in p;
    const rut = c.alumno_id
      ? this.sql.exec<{ rut: string }>("SELECT rut FROM alumnos WHERE id = ?", c.alumno_id)[0]?.rut
      : "";
    if (c.es_point !== point || c.medio_pago !== (point ? "pos" : p.medio)
      || c.referencia !== nullSiVacio(point ? p.terminalId : p.referencia)
      || c.cantidad !== p.cantidad || c.entregar_al_pagar !== p.ingresar || rut !== p.rut
      || c.comprador_email !== normalizarEmail(p.email)
      || c.alumno_nombre !== nullSiVacio(p.alumnoNombre) || c.alumno_curso !== nullSiVacio(p.curso)
      || c.comprador_nombre !== (nullSiVacio(p.compradorNombre) ?? "Venta presencial")
      || c.comprador_telefono !== nullSiVacio(p.telefono)) {
      throw new Error("VENTA_DISTINTA");
    }
    return c;
  }

  /** Crea una compra POS pendiente de forma idempotente por compraId. */
  crearCompraPos(p: DatosCrearCompraPos): ResultadoCompraPos {
    return this.sql.transactionSync(() => {
      const c = this.ventaExistente(p);
      if (c) {
        return { resultado: "existente", compra_id: c.id, estado: c.estado, mp_order_id: c.mp_order_id };
      }

      const ahora = new Date().toISOString();
      let alumnoId: string | null = null;
      if (nullSiVacio(p.rut)) {
        alumnoId = this.asegurarAlumno(
          p.rut,
          nullSiVacio(p.alumnoNombre) ?? "Sin nombre",
          nullSiVacio(p.curso) ?? "—",
          ahora,
        );
      }

      this.sql.exec(
        `INSERT INTO compras (
           id, alumno_id, cantidad, precio_unitario, monto, comprador_nombre,
           comprador_email, comprador_telefono, estado, medio_pago,
           registrado_por, entregar_al_pagar, tipo_entrada, es_point, referencia,
           alumno_nombre, alumno_curso, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pendiente', 'pos', ?, ?, 'ingreso', 1, ?, ?, ?, ?, ?)`,
        p.compraId,
        alumnoId,
        p.cantidad,
        p.precio,
        p.cantidad * p.precio,
        nullSiVacio(p.compradorNombre) ?? "Venta presencial",
        normalizarEmail(p.email),
        nullSiVacio(p.telefono),
        nullSiVacio(p.staff),
        p.ingresar ? 1 : 0,
        p.terminalId,
        nullSiVacio(p.alumnoNombre),
        nullSiVacio(p.curso),
        ahora,
        ahora,
      );

      return { resultado: "nuevo", compra_id: p.compraId, estado: "pendiente", mp_order_id: null };
    });
  }

  /** Registra un pago aprobado de forma idempotente (Mercado Pago online o Point). */
  registrarPagoAprobado(compraId: string, paymentId: string, mpStatus: string): ResultadoPagoAprobado {
    return this.sql.transactionSync(() => {
      const dup = this.sql.exec<{ id: string }>("SELECT id FROM compras WHERE mp_payment_id = ?", paymentId)[0];
      if (dup) return { resultado: "duplicado", compra_id: dup.id };

      const fila = this.sql.exec<Record<string, unknown>>("SELECT * FROM compras WHERE id = ?", compraId)[0];
      if (!fila) return { resultado: "no_existe", compra_id: null };
      const c = aCompra(fila);
      const ahora = new Date().toISOString();

      if (c.estado === "pendiente" || c.estado === "expirado" || c.estado === "rechazado") {
        if (c.alumno_id && nullSiVacio(c.alumno_nombre) && nullSiVacio(c.alumno_curso)) {
          const tienePagadas = this.sql.exec<{ ok: number }>(
            "SELECT 1 AS ok FROM compras WHERE alumno_id = ? AND id <> ? AND estado = 'pagado' LIMIT 1",
            c.alumno_id,
            c.id,
          )[0];
          if (!tienePagadas) {
            this.sql.exec(
              "UPDATE alumnos SET nombre = ?, curso = ? WHERE id = ?",
              c.alumno_nombre,
              c.alumno_curso,
              c.alumno_id,
            );
          }
        }

        this.sql.exec(
          `UPDATE compras
              SET estado = 'pagado', mp_payment_id = ?, mp_status = ?, pagado_at = ?, updated_at = ?
            WHERE id = ?`,
          paymentId,
          mpStatus,
          ahora,
          ahora,
          c.id,
        );

        if (c.entregar_al_pagar) {
          if (c.tipo_entrada === "ingreso") {
            this.sql.exec(
              "INSERT INTO ingresos (alumno_id, compra_id, cantidad, staff, created_at) VALUES (?, ?, ?, ?, ?)",
              c.alumno_id,
              c.id,
              c.cantidad,
              c.registrado_por,
              ahora,
            );
          } else if (c.alumno_id) {
            this.sql.exec(
              "INSERT INTO entregas (alumno_id, cantidad, staff, created_at) VALUES (?, ?, ?, ?)",
              c.alumno_id,
              c.cantidad,
              c.registrado_por,
              ahora,
            );
          }
        }

        this.aplicarReglaCorreoInterno(c.id, ahora);
        return { resultado: "nuevo", compra_id: c.id };
      }

      if (c.medio_pago !== "mercadopago") {
        return { resultado: "duplicado", compra_id: c.id };
      }

      // Compra ya pagada o reembolsada: un pago nuevo sobre el mismo link se registra como compra extra
      const nuevaId = crypto.randomUUID();
      this.sql.exec(
        `INSERT INTO compras (
           id, alumno_id, cantidad, precio_unitario, monto, comprador_nombre,
           comprador_email, comprador_telefono, estado, mp_preference_id,
           mp_payment_id, mp_status, pagado_at, origen_id, tipo_entrada,
           alumno_nombre, alumno_curso, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pagado', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        nuevaId,
        c.alumno_id,
        c.cantidad,
        c.precio_unitario,
        c.monto,
        c.comprador_nombre,
        c.comprador_email,
        c.comprador_telefono,
        c.mp_preference_id,
        paymentId,
        mpStatus,
        ahora,
        c.id,
        c.tipo_entrada,
        c.alumno_nombre,
        c.alumno_curso,
        ahora,
        ahora,
      );
      this.aplicarReglaCorreoInterno(nuevaId, ahora);
      return { resultado: "extra", compra_id: nuevaId };
    });
  }

  /** Registra una venta presencial (efectivo o POS manual), idempotente por compraId. */
  registrarVentaPresencial(p: DatosVentaPresencial): ResultadoVentaPresencial {
    return this.sql.transactionSync(() => {
      if (p.medio !== "efectivo" && p.medio !== "pos") {
        throw new Error("MEDIO_INVALIDO");
      }

      const c = this.ventaExistente(p);
      if (c) {
        return { resultado: "duplicado", compra_id: c.id, alumno_id: c.alumno_id };
      }

      const ahora = new Date().toISOString();
      let alumnoId: string | null = null;
      if (nullSiVacio(p.rut)) {
        alumnoId = this.asegurarAlumno(
          p.rut,
          nullSiVacio(p.alumnoNombre) ?? "Sin nombre",
          nullSiVacio(p.curso) ?? "—",
          ahora,
        );
        if (nullSiVacio(p.alumnoNombre) && nullSiVacio(p.curso)) {
          const tienePagadas = this.sql.exec<{ ok: number }>(
            "SELECT 1 AS ok FROM compras WHERE alumno_id = ? AND estado = 'pagado' LIMIT 1",
            alumnoId,
          )[0];
          if (!tienePagadas) {
            this.sql.exec(
              "UPDATE alumnos SET nombre = ?, curso = ? WHERE id = ?",
              p.alumnoNombre,
              p.curso,
              alumnoId,
            );
          }
        }
      }

      this.sql.exec(
        `INSERT INTO compras (
           id, alumno_id, cantidad, precio_unitario, monto, comprador_nombre,
           comprador_email, comprador_telefono, estado, pagado_at,
           medio_pago, referencia, registrado_por, tipo_entrada, entregar_al_pagar,
           alumno_nombre, alumno_curso, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pagado', ?, ?, ?, ?, 'ingreso', ?, ?, ?, ?, ?)`,
        p.compraId,
        alumnoId,
        p.cantidad,
        p.precio,
        p.cantidad * p.precio,
        nullSiVacio(p.compradorNombre) ?? "Venta presencial",
        normalizarEmail(p.email),
        nullSiVacio(p.telefono),
        ahora,
        p.medio,
        nullSiVacio(p.referencia),
        nullSiVacio(p.staff),
        p.ingresar ? 1 : 0,
        nullSiVacio(p.alumnoNombre),
        nullSiVacio(p.curso),
        ahora,
        ahora,
      );

      if (p.ingresar) {
        this.sql.exec(
          "INSERT INTO ingresos (alumno_id, compra_id, cantidad, staff, created_at) VALUES (?, ?, ?, ?, ?)",
          alumnoId,
          p.compraId,
          p.cantidad,
          nullSiVacio(p.staff),
          ahora,
        );
      }

      this.aplicarReglaCorreoInterno(p.compraId, ahora);
      return { resultado: "nuevo", compra_id: p.compraId, alumno_id: alumnoId };
    });
  }

  /** Registra entrega de cartones y/o ingreso de personas en la puerta sin superar lo pagado. */
  registrarPuerta(alumnoId: string, cartones: number, personas: number, staff: string, operacionId: string): ResultadoPuerta {
    return this.sql.transactionSync(() => {
      if (!operacionId || !Number.isInteger(cartones) || !Number.isInteger(personas) || cartones < 0 || personas < 0 || cartones + personas === 0) {
        throw new Error("NADA_QUE_REGISTRAR");
      }
      const alumno = this.resumenPorId(alumnoId);
      if (!alumno) throw new Error("NO_EXISTE");
      const { pagadas, presenciales, entregadas, ingresados } = alumno;
      const previa = this.sql.exec<{ alumno_id: string; cartones: number; personas: number }>(
        "SELECT alumno_id, cartones, personas FROM operaciones_puerta WHERE id = ?", operacionId,
      )[0];
      if (previa) {
        if (previa.alumno_id !== alumnoId || previa.cartones !== cartones || previa.personas !== personas) {
          throw new Error("OPERACION_DISTINTA");
        }
        return { pagadas, presenciales, entregadas, ingresados };
      }

      if (entregadas + cartones > pagadas) throw new Error("EXCEDE_CARTONES");
      if (ingresados + personas > pagadas * 2 + presenciales) throw new Error("EXCEDE_PERSONAS");

      const ahora = new Date().toISOString();
      this.sql.exec(
        "INSERT INTO operaciones_puerta (id, alumno_id, cartones, personas, created_at) VALUES (?, ?, ?, ?, ?)",
        operacionId, alumnoId, cartones, personas, ahora,
      );
      if (cartones > 0) {
        this.sql.exec(
          "INSERT INTO entregas (alumno_id, cantidad, staff, created_at) VALUES (?, ?, ?, ?)",
          alumnoId,
          cartones,
          nullSiVacio(staff),
          ahora,
        );
      }
      if (personas > 0) {
        this.sql.exec(
          "INSERT INTO ingresos (alumno_id, cantidad, staff, created_at) VALUES (?, ?, ?, ?)",
          alumnoId,
          personas,
          nullSiVacio(staff),
          ahora,
        );
      }

      return { pagadas, entregadas: entregadas + cartones, ingresados: ingresados + personas, presenciales };
    });
  }

  /** Registra un reembolso, quita el correo si no tiene otras compras pagadas y revoca el QR si corresponde. */
  registrarReembolso(paymentId: string, mpStatus: string, nuevoToken: string, compraPointId?: string): ResultadoReembolso {
    return this.sql.transactionSync(() => {
      // Point admite un solo cobro por compra. La orden y el pago pueden avisar en
      // cualquier orden. Checkout Pro, en cambio, permite pagos extra en un mismo link.
      const desconocido = { resultado: "no_existe", alumno_afectado: null, qr_cambiado: false } as const;
      const fila = compraPointId
        ? this.sql.exec("SELECT * FROM compras WHERE id = ? AND es_point = 1", compraPointId)[0]
        : this.sql.exec("SELECT * FROM compras WHERE mp_payment_id = ?", paymentId)[0];
      if (!fila) return desconocido;
      const c = aCompra(fila);
      if (compraPointId) {
        const orden = paymentId.startsWith("ord:");
        if (orden && paymentId !== `ord:${c.mp_order_id}`) return desconocido;
        if (!orden && c.mp_payment_id && !c.mp_payment_id.startsWith("ord:") && c.mp_payment_id !== paymentId) {
          return desconocido;
        }
        if (c.estado !== "pagado" && c.estado !== "reembolsado") {
          // El reembolso llegó primero. No generar ingresos ni autorizar el correo.
          this.sql.exec(
            "UPDATE compras SET estado = 'reembolsado', mp_payment_id = ?, mp_status = ?, updated_at = ? WHERE id = ?",
            paymentId, mpStatus, new Date().toISOString(), c.id,
          );
          return { resultado: "reembolsado", alumno_afectado: c.alumno_id, qr_cambiado: false };
        }
      }
      if (c.estado !== "pagado") {
        return { resultado: "ya_registrado", alumno_afectado: c.alumno_id, qr_cambiado: false };
      }

      const ahora = new Date().toISOString();
      this.sql.exec(
        "UPDATE compras SET estado = 'reembolsado', mp_status = ?, updated_at = ? WHERE id = ?",
        mpStatus,
        ahora,
        c.id,
      );

      if (!c.alumno_id) {
        return { resultado: "reembolsado", alumno_afectado: null, qr_cambiado: false };
      }

      if (c.comprador_email) {
        const email = c.comprador_email.toLowerCase();
        const quedanOtras = this.sql.exec<{ ok: number }>(
          `SELECT 1 AS ok FROM compras
            WHERE alumno_id = ? AND id <> ? AND estado = 'pagado' AND comprador_email = ? LIMIT 1`,
          c.alumno_id,
          c.id,
          email,
        )[0];
        if (!quedanOtras) {
          this.sql.exec(
            "DELETE FROM correos_autorizados WHERE alumno_id = ? AND email = ?",
            c.alumno_id,
            email,
          );
        }
      }

      const cambia = !c.qr_retenido || c.email_enviado_at !== null;
      if (cambia) {
        this.sql.exec("UPDATE alumnos SET qr_token = ? WHERE id = ?", nuevoToken, c.alumno_id);
      }

      return { resultado: "reembolsado", alumno_afectado: c.alumno_id, qr_cambiado: cambia };
    });
  }

  /** Registra un intento de login antes de validar la contraseña (límite por IP y global). */
  intentoLogin(ip: string, maxIp = 10, maxGlobal = 100, ventanaMin = 15): ResultadoIntentoLogin {
    return this.sql.transactionSync(() => {
      const ahoraMs = Date.now();
      const ahora = new Date(ahoraMs).toISOString();
      const desde = haceMs(ventanaMin * 60_000, ahoraMs);
      const limpieza = haceMs(2 * 24 * 3600_000, ahoraMs);

      this.sql.exec("DELETE FROM intentos_login WHERE created_at < ?", limpieza);

      const porIp = Number(
        this.sql.exec<{ n: number }>(
          "SELECT COUNT(*) AS n FROM intentos_login WHERE ip = ? AND created_at > ?",
          ip,
          desde,
        )[0]?.n ?? 0,
      );
      if (porIp >= maxIp) return "bloqueado_ip";

      const global = Number(
        this.sql.exec<{ n: number }>(
          "SELECT COUNT(*) AS n FROM intentos_login WHERE created_at > ?",
          desde,
        )[0]?.n ?? 0,
      );
      if (global >= maxGlobal) return "bloqueado_global";

      this.sql.exec("INSERT INTO intentos_login (ip, created_at) VALUES (?, ?)", ip, ahora);
      return "ok";
    });
  }

  /**
   * Descuenta solo el intento recién registrado (el correcto), no los fallidos anteriores: si un login
   * correcto borrara todos los intentos de la IP, quien conoce la clave de staff podría alternar
   * aciertos con intentos contra la clave de admin y saltarse los límites por IP y global.
   * Siempre se borra exactamente una fila por acierto, así el conteo queda igual aunque haya
   * intentos simultáneos de la misma IP.
   */
  loginExitoso(ip: string): void {
    this.sql.exec(
      `DELETE FROM intentos_login WHERE id = (
         SELECT id FROM intentos_login WHERE ip = ? ORDER BY id DESC LIMIT 1
       )`,
      ip,
    );
  }

  /** Revoca una sola sesión (al cerrar sesión). Idempotente; limpia de paso las ya vencidas. */
  revocarSesion(id: string, expSeg: number): void {
    this.sql.transactionSync(() => {
      const ahoraSeg = Math.floor(Date.now() / 1000);
      this.sql.exec("DELETE FROM sesiones_revocadas WHERE exp_seg < ?", ahoraSeg);
      this.sql.exec(
        "INSERT OR IGNORE INTO sesiones_revocadas (id, exp_seg, created_at) VALUES (?, ?, ?)",
        id,
        expSeg,
        new Date().toISOString(),
      );
    });
  }

  /** Versión vigente de las sesiones y si esta sesión fue revocada, en una sola consulta al Durable Object. */
  estadoSesion(id: string): { version: number; revocada: boolean } {
    const fila = this.sql.exec<{ valor: string }>(
      "SELECT valor FROM configuracion WHERE clave = 'sesion_version'",
    )[0];
    const v = Number(parsearJson(fila?.valor ?? null) ?? 1);
    const revocada = !!this.sql.exec<{ ok: number }>(
      "SELECT 1 AS ok FROM sesiones_revocadas WHERE id = ? LIMIT 1",
      id,
    )[0];
    return { version: Number.isInteger(v) ? v : 1, revocada };
  }

  cerrarTodasLasSesiones(quien: string): number {
    return this.sql.transactionSync(() => {
      const ahora = new Date().toISOString();
      const fila = this.sql.exec<{ valor: string }>(
        "SELECT valor FROM configuracion WHERE clave = 'sesion_version'",
      )[0];
      const actual = Number(parsearJson(fila?.valor));
      const nueva = Number.isInteger(actual) && actual >= 1 ? actual + 1 : 2;
      this.sql.exec(
        `INSERT INTO configuracion (clave, valor, updated_at, updated_by)
         VALUES ('sesion_version', ?, ?, ?)
         ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
        JSON.stringify(nueva),
        ahora,
        quien,
      );
      return nueva;
    });
  }

  permitirPeticion(clave: string, max: number, ventanaMin: number): boolean {
    return this.sql.transactionSync(() => {
      const ahoraMs = Date.now();
      const ahora = new Date(ahoraMs).toISOString();
      const desde = haceMs(ventanaMin * 60_000, ahoraMs);

      const n = Number(
        this.sql.exec<{ n: number }>(
          "SELECT COUNT(*) AS n FROM limite_peticiones WHERE clave = ? AND created_at > ?",
          clave,
          desde,
        )[0]?.n ?? 0,
      );
      if (n >= max) return false;

      this.sql.exec("INSERT INTO limite_peticiones (clave, created_at) VALUES (?, ?)", clave, ahora);
      if (Math.random() < 0.02) {
        this.sql.exec("DELETE FROM limite_peticiones WHERE created_at < ?", haceMs(2 * 24 * 3600_000, ahoraMs));
      }
      return true;
    });
  }

  reservarCorreo(clave: string, minutos = 2): ResultadoReservaCorreo {
    return this.sql.transactionSync(() => {
      const ahoraMs = Date.now();
      const ahora = new Date(ahoraMs).toISOString();
      const limite = haceMs(minutos * 60_000, ahoraMs);

      const fila = this.sql.exec<{ estado: string; reservado_at: string }>(
        "SELECT estado, reservado_at FROM correos_enviados WHERE clave = ?",
        clave,
      )[0];

      if (!fila) {
        this.sql.exec(
          "INSERT INTO correos_enviados (clave, estado, reservado_at) VALUES (?, 'enviando', ?)",
          clave,
          ahora,
        );
        return "reservado";
      }

      if (fila.estado === "enviado") return "enviado";
      if (fila.reservado_at < limite) {
        this.sql.exec(
          "UPDATE correos_enviados SET reservado_at = ? WHERE clave = ? AND estado = 'enviando'",
          ahora,
          clave,
        );
        return "reservado";
      }
      return "en_curso";
    });
  }

  terminarCorreo(clave: string, ok: boolean, proveedor: string | null = null): void {
    if (ok) {
      this.sql.exec(
        "UPDATE correos_enviados SET estado = 'enviado', enviado_at = ?, proveedor = ? WHERE clave = ?",
        new Date().toISOString(),
        proveedor,
        clave,
      );
    } else {
      this.sql.exec("DELETE FROM correos_enviados WHERE clave = ? AND estado = 'enviando'", clave);
    }
  }

  /** Estadísticas globales y caja del día [inicioDiaUtc, finDiaUtc). */
  estadisticas(reservaMin: number, inicioDiaUtc: string, finDiaUtc: string): Estadisticas {
    const desdeReserva = haceMs(reservaMin * 60_000);
    const num = (sql: string, ...params: (string | number | null)[]): number =>
      Number(this.sql.exec<{ n: number }>(sql, ...params)[0]?.n ?? 0);

    const porMedioFilas = this.sql.exec<{ medio_pago: MedioPago; e: number; m: number }>(
      `SELECT medio_pago, COALESCE(SUM(cantidad), 0) AS e, COALESCE(SUM(monto), 0) AS m
         FROM compras WHERE estado = 'pagado' GROUP BY medio_pago`,
    );
    const por_medio: Estadisticas["por_medio"] = {};
    for (const f of porMedioFilas) {
      por_medio[f.medio_pago] = { entradas: Number(f.e), monto: Number(f.m) };
    }

    const hoyFilas = this.sql.exec<{ medio_pago: MedioPago; e: number; m: number; n: number }>(
      `SELECT medio_pago, COALESCE(SUM(cantidad), 0) AS e, COALESCE(SUM(monto), 0) AS m, COUNT(*) AS n
         FROM compras
        WHERE estado = 'pagado' AND pagado_at >= ? AND pagado_at < ?
        GROUP BY medio_pago`,
      inicioDiaUtc,
      finDiaUtc,
    );
    const hoy_por_medio: Estadisticas["hoy_por_medio"] = {};
    for (const f of hoyFilas) {
      hoy_por_medio[f.medio_pago] = { entradas: Number(f.e), monto: Number(f.m), ventas: Number(f.n) };
    }

    return {
      vendidas: num("SELECT COALESCE(SUM(cantidad), 0) AS n FROM compras WHERE estado = 'pagado' AND tipo_entrada = 'carton'"),
      presenciales: num("SELECT COALESCE(SUM(cantidad), 0) AS n FROM compras WHERE estado = 'pagado' AND tipo_entrada = 'ingreso'"),
      reservadas: num(
        "SELECT COALESCE(SUM(cantidad), 0) AS n FROM compras WHERE estado = 'pendiente' AND tipo_entrada = 'carton' AND created_at > ?",
        desdeReserva,
      ),
      recaudado: num("SELECT COALESCE(SUM(monto), 0) AS n FROM compras WHERE estado = 'pagado'"),
      compras: num("SELECT COUNT(*) AS n FROM compras WHERE estado = 'pagado'"),
      alumnos: num("SELECT COUNT(DISTINCT alumno_id) AS n FROM compras WHERE estado = 'pagado' AND alumno_id IS NOT NULL"),
      entregadas: num("SELECT COALESCE(SUM(cantidad), 0) AS n FROM entregas"),
      ingresados: num("SELECT COALESCE(SUM(cantidad), 0) AS n FROM ingresos"),
      correos_fallidos: num(
        `SELECT COUNT(*) AS n FROM compras
          WHERE estado = 'pagado'
            AND comprador_email IS NOT NULL AND email_enviado_at IS NULL AND qr_retenido = 0`,
      ),
      retenidas: num("SELECT COUNT(*) AS n FROM compras WHERE estado = 'pagado' AND qr_retenido = 1"),
      pendientes: num("SELECT COUNT(*) AS n FROM compras WHERE estado = 'pendiente'"),
      reembolsadas: num("SELECT COUNT(*) AS n FROM compras WHERE estado = 'reembolsado'"),
      por_medio,
      hoy_por_medio,
    };
  }

  // ---------- Configuración ----------

  obtenerConfiguracion(clave: string): unknown | null {
    const fila = this.sql.exec<{ valor: string }>("SELECT valor FROM configuracion WHERE clave = ?", clave)[0];
    return fila ? parsearJson(fila.valor) : null;
  }

  guardarConfiguracion(clave: string, valor: unknown, quien: string): void {
    const ahora = new Date().toISOString();
    this.sql.exec(
      `INSERT INTO configuracion (clave, valor, updated_at, updated_by)
       VALUES (?, ?, ?, ?)
       ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
      clave,
      JSON.stringify(valor),
      ahora,
      quien,
    );
  }

  // ---------- Resúmenes, alumnos y correos autorizados ----------

  resumenPorId(alumnoId: string | null): ResumenAlumno | null {
    if (!alumnoId) return null;
    const fila = this.sql.exec<Record<string, unknown>>("SELECT * FROM resumen_alumnos WHERE id = ?", alumnoId)[0];
    return fila ? aResumen(fila) : null;
  }

  resumenPorToken(token: string): ResumenAlumno | null {
    if (!/^[a-f0-9]{32}$/.test(token)) return null;
    const fila = this.sql.exec<Record<string, unknown>>("SELECT * FROM resumen_alumnos WHERE qr_token = ?", token)[0];
    return fila ? aResumen(fila) : null;
  }

  resumenPorRut(rut: string): ResumenAlumno | null {
    const fila = this.sql.exec<Record<string, unknown>>("SELECT * FROM resumen_alumnos WHERE rut = ?", rut)[0];
    return fila ? aResumen(fila) : null;
  }

  correosAutorizados(alumnoId: string): string[] {
    return this.sql
      .exec<{ email: string }>(
        "SELECT email FROM correos_autorizados WHERE alumno_id = ? ORDER BY created_at",
        alumnoId,
      )
      .map((f) => f.email);
  }

  correosAutorizadosPorRut(rut: string): string[] {
    return this.sql
      .exec<{ email: string }>(
        `SELECT ca.email
           FROM correos_autorizados ca
           JOIN alumnos a ON a.id = ca.alumno_id
          WHERE a.rut = ?
          ORDER BY ca.created_at`,
        rut,
      )
      .map((f) => f.email);
  }

  esCorreoAutorizado(alumnoId: string, email: string): boolean {
    return Boolean(
      this.sql.exec<{ ok: number }>(
        "SELECT 1 AS ok FROM correos_autorizados WHERE alumno_id = ? AND email = ? LIMIT 1",
        alumnoId,
        email.toLowerCase(),
      )[0],
    );
  }

  listarPagadosParaExportar(): ResumenAlumno[] {
    return this.sql
      .exec<Record<string, unknown>>(
        "SELECT * FROM resumen_alumnos WHERE pagadas > 0 OR presenciales > 0 ORDER BY nombre",
      )
      .map(aResumen);
  }

  // ---------- Compras y conciliación ----------

  obtenerCompra(id: string): Compra | null {
    const fila = this.sql.exec<Record<string, unknown>>("SELECT * FROM compras WHERE id = ?", id)[0];
    return fila ? aCompra(fila) : null;
  }

  comprasPagadasDeAlumno(alumnoId: string): { id: string; pagado_at: string | null }[] {
    return this.sql.exec<{ id: string; pagado_at: string | null }>(
      "SELECT id, pagado_at FROM compras WHERE alumno_id = ? AND estado = 'pagado'",
      alumnoId,
    );
  }

  ultimaCompraPagadaCorreo(
    alumnoId: string,
    email: string,
    soloNoRetenidas = false,
  ): Pick<Compra, "id" | "comprador_nombre" | "cantidad" | "tipo_entrada"> | null {
    const filtro = soloNoRetenidas ? "AND qr_retenido = 0" : "";
    const fila = this.sql.exec<Record<string, unknown>>(
      `SELECT id, comprador_nombre, cantidad, tipo_entrada
         FROM compras
        WHERE alumno_id = ? AND estado = 'pagado' AND comprador_email = ? ${filtro}
        ORDER BY pagado_at DESC LIMIT 1`,
      alumnoId,
      email.toLowerCase(),
    )[0];
    if (!fila) return null;
    return {
      id: String(fila.id),
      comprador_nombre: String(fila.comprador_nombre),
      cantidad: Number(fila.cantidad),
      tipo_entrada: fila.tipo_entrada as TipoEntrada,
    };
  }

  compraReembolsadaPorExterno(tipo: "order" | "payment", externoId: string): boolean {
    const col = tipo === "order" ? "mp_order_id" : "mp_payment_id";
    return Boolean(
      this.sql.exec<{ ok: number }>(
        `SELECT 1 AS ok FROM compras WHERE estado = 'reembolsado' AND ${col} = ? LIMIT 1`,
        externoId,
      )[0],
    );
  }

  guardarPreferenciaMP(compraId: string, preferenceId: string): void {
    this.sql.exec(
      "UPDATE compras SET mp_preference_id = ?, updated_at = ? WHERE id = ?",
      preferenceId,
      new Date().toISOString(),
      compraId,
    );
  }

  marcarCompraExpirada(compraId: string, mpStatus?: string): void {
    this.sql.exec(
      `UPDATE compras SET estado = 'expirado', mp_status = COALESCE(?, mp_status), updated_at = ?
        WHERE id = ? AND estado = 'pendiente' AND (? <> 'error_creando_orden' OR mp_order_id IS NULL)`,
      mpStatus ?? null, new Date().toISOString(), compraId, mpStatus ?? "",
    );
  }

  actualizarEstadoPendienteMP(compraId: string, mpStatus: string): void {
    this.sql.exec(
      "UPDATE compras SET mp_status = ?, updated_at = ? WHERE id = ? AND estado = 'pendiente'",
      mpStatus,
      new Date().toISOString(),
      compraId,
    );
  }

  vincularOrdenPoint(compraId: string, orderId: string): void {
    this.sql.transactionSync(() => {
      const compra = this.obtenerCompra(compraId);
      if (!orderId || !compra?.es_point || (compra.mp_order_id && compra.mp_order_id !== orderId)) {
        throw new Error("ORDEN_DISTINTA");
      }
      if (!compra.mp_order_id) {
        this.sql.exec(
          "UPDATE compras SET mp_order_id = ?, updated_at = ? WHERE id = ?",
          orderId, new Date().toISOString(), compraId,
        );
      }
    });
  }

  marcarCorreoEnviado(compraId: string, token?: string): void {
    this.sql.exec(
      `UPDATE compras SET email_enviado_at = ?, email_error = NULL WHERE id = ?
        AND (? IS NULL OR (qr_retenido = 0 AND alumno_id IN (SELECT id FROM alumnos WHERE qr_token = ?)))`,
      new Date().toISOString(), compraId, token ?? null, token ?? null,
    );
  }

  registrarErrorCorreo(compraId: string, error: string): void {
    this.sql.exec("UPDATE compras SET email_error = ? WHERE id = ?", error.slice(0, 500), compraId);
  }

  comprasPendientesConciliacion(
    desdeIso: string,
    ascendente: boolean,
    limite: number,
  ): Pick<Compra, "id" | "estado" | "mp_order_id">[] {
    const dir = ascendente ? "ASC" : "DESC";
    return this.sql
      .exec<Record<string, unknown>>(
        `SELECT id, estado, mp_order_id
           FROM compras
          WHERE ((estado IN ('pendiente', 'expirado') AND mp_preference_id IS NOT NULL)
              OR (estado = 'pendiente' AND es_point = 1))
            AND created_at >= ?
          ORDER BY created_at ${dir}
          LIMIT ?`,
        desdeIso,
        limite,
      )
      .map((r) => ({
        id: String(r.id),
        estado: r.estado as Compra["estado"],
        mp_order_id: (r.mp_order_id as string | null) ?? null,
      }));
  }

  comprasSinCorreo(desdeIso: string | null, limite: number): { id: string }[] {
    if (desdeIso) {
      return this.sql.exec<{ id: string }>(
        `SELECT id FROM compras
          WHERE estado = 'pagado' AND qr_retenido = 0 AND email_enviado_at IS NULL
            AND comprador_email IS NOT NULL AND pagado_at >= ?
          LIMIT ?`,
        desdeIso,
        limite,
      );
    }
    return this.sql.exec<{ id: string }>(
      `SELECT id FROM compras
        WHERE estado = 'pagado' AND qr_retenido = 0 AND email_enviado_at IS NULL
          AND comprador_email IS NOT NULL
        LIMIT ?`,
      limite,
    );
  }

  expirarComprasAntiguas(limiteIso: string): number {
    return this.sql.transactionSync(() => {
      const filas = this.sql.exec<{ id: string }>(
        "SELECT id FROM compras WHERE estado = 'pendiente' AND created_at < ?",
        limiteIso,
      );
      if (filas.length === 0) return 0;
      this.sql.exec(
        "UPDATE compras SET estado = 'expirado', updated_at = ? WHERE estado = 'pendiente' AND created_at < ?",
        new Date().toISOString(),
        limiteIso,
      );
      return filas.length;
    });
  }

  ventasPresencialesDesde(desdeIso: string, limite = 200): CompraConAlumno[] {
    return this.sql
      .exec<Record<string, unknown>>(
        `${SELECT_COMPRA_CON_ALUMNO}
         LEFT JOIN alumnos a ON a.id = c.alumno_id
         WHERE c.estado = 'pagado'
           AND c.medio_pago IN ('efectivo', 'pos')
           AND c.pagado_at >= ?
         ORDER BY c.pagado_at DESC
         LIMIT ?`,
        desdeIso,
        limite,
      )
      .map(aCompraConAlumno);
  }

  // ---------- Panel /admin y gestión atómica de alumnos ----------

  datosPanelAdmin(
    busquedaRaw: string,
    desdeLoginIso: string,
    desdeEventosIso: string,
    filtro?: FiltroCompras,
  ): DatosPanelAdmin {
    const busqueda = busquedaRaw.trim();
    const condiciones: string[] = [];
    const params: ParamSql[] = [];

    if (busqueda) {
      const limpio = busqueda.replace(/[^0-9kK]/g, "").toUpperCase();
      if (/^\d{6,9}[0-9K]?$/.test(limpio)) {
        condiciones.push("UPPER(a.rut) LIKE ? ESCAPE '\\'");
        params.push(`${escaparLike(limpio.slice(0, -1))}%`);
      } else {
        condiciones.push("LOWER(COALESCE(c.comprador_email, '')) LIKE ? ESCAPE '\\'");
        params.push(`%${escaparLike(busqueda.replace(/[%_,()\\]/g, "")).toLowerCase()}%`);
      }
    }
    // Mismas condiciones que los indicadores "pendientes" y "correos_fallidos" de estadisticas()
    if (filtro === "pendientes") condiciones.push("c.estado = 'pendiente'");
    if (filtro === "sin_correo") {
      condiciones.push("c.estado = 'pagado' AND c.comprador_email IS NOT NULL AND c.email_enviado_at IS NULL AND c.qr_retenido = 0");
    }
    const desde = `LEFT JOIN alumnos a ON a.id = c.alumno_id
         ${condiciones.length ? `WHERE ${condiciones.join(" AND ")}` : ""}`;

    const comprasFilas = this.sql.exec<Record<string, unknown>>(
      `${SELECT_COMPRA_CON_ALUMNO}
         ${desde}
         ORDER BY c.created_at DESC
         LIMIT 100`,
      ...params,
    );
    const totalCompras = Number(
      this.sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM compras c ${desde}`, ...params)[0]?.n ?? 0,
    );

    const loginFallidos = Number(
      this.sql.exec<{ n: number }>(
        "SELECT COUNT(*) AS n FROM intentos_login WHERE created_at >= ?",
        desdeLoginIso,
      )[0]?.n ?? 0,
    );

    const retenidas = this.sql
      .exec<Record<string, unknown>>(
        `${SELECT_COMPRA_CON_ALUMNO}
         LEFT JOIN alumnos a ON a.id = c.alumno_id
         WHERE c.estado = 'pagado' AND c.qr_retenido = 1
         ORDER BY c.pagado_at DESC
         LIMIT 50`,
      )
      .map(aCompraConAlumno);

    const placeholders = ALERTAS_EVENTOS.map(() => "?").join(", ");
    const eventos = this.sql
      .exec<Record<string, unknown>>(
        `SELECT id, recibido_at, origen, payment_id, resultado, detalle
           FROM eventos_pago
          WHERE resultado IN (${placeholders}) AND recibido_at >= ?
          ORDER BY recibido_at DESC
          LIMIT 10`,
        ...ALERTAS_EVENTOS,
        desdeEventosIso,
      )
      .map(
        (r): EventoPago => ({
          id: Number(r.id),
          recibido_at: String(r.recibido_at),
          origen: String(r.origen),
          payment_id: (r.payment_id as string | null) ?? null,
          resultado: (r.resultado as string | null) ?? null,
          detalle: parsearJson(r.detalle as string | null),
        }),
      );

    return {
      compras: comprasFilas.map(aCompraConAlumno),
      totalCompras,
      loginFallidos,
      retenidas,
      eventos,
    };
  }

  fichaAlumno(rut: string): FichaAlumno | null {
    const alumno = this.resumenPorRut(rut);
    if (!alumno) return null;
    const correos = this.correosAutorizados(alumno.id);
    const compras = this.sql
      .exec<Record<string, unknown>>(
        `SELECT id, created_at, comprador_nombre, comprador_email, cantidad, monto, estado,
                medio_pago, tipo_entrada, qr_retenido, email_enviado_at, mp_payment_id
           FROM compras
          WHERE alumno_id = ?
          ORDER BY created_at DESC
          LIMIT 100`,
        alumno.id,
      )
      .map(
        (r): CompraFicha => ({
          id: String(r.id),
          created_at: String(r.created_at),
          comprador_nombre: String(r.comprador_nombre),
          comprador_email: (r.comprador_email as string | null) ?? null,
          cantidad: Number(r.cantidad),
          monto: Number(r.monto),
          estado: r.estado as Compra["estado"],
          medio_pago: r.medio_pago as MedioPago,
          tipo_entrada: r.tipo_entrada as TipoEntrada,
          qr_retenido: Boolean(r.qr_retenido),
          email_enviado_at: (r.email_enviado_at as string | null) ?? null,
          mp_payment_id: (r.mp_payment_id as string | null) ?? null,
        }),
      );

    return {
      alumno: {
        id: alumno.id,
        rut: alumno.rut,
        nombre: alumno.nombre,
        curso: alumno.curso,
        qr: alumno.qr_token.slice(-6),
        pagadas: alumno.pagadas,
        presenciales: alumno.presenciales,
        entregadas: alumno.entregadas,
        ingresados: alumno.ingresados,
      },
      correos,
      compras,
    };
  }

  /** Autoriza un correo y libera sus compras retenidas en una sola transacción. */
  agregarCorreoAutorizado(alumnoId: string, emailRaw: string, quien = "admin"): { liberadas: string[] } {
    return this.sql.transactionSync(() => {
      const email = emailRaw.toLowerCase();
      const ahora = new Date().toISOString();
      this.sql.exec(
        `INSERT OR IGNORE INTO correos_autorizados (alumno_id, email, origen, agregado_por, created_at)
         VALUES (?, ?, 'admin', ?, ?)`,
        alumnoId,
        email,
        quien,
        ahora,
      );
      const retenidas = this.sql.exec<{ id: string }>(
        "SELECT id FROM compras WHERE alumno_id = ? AND comprador_email = ? AND estado = 'pagado' AND qr_retenido = 1",
        alumnoId,
        email,
      );
      if (retenidas.length > 0) {
        this.sql.exec(
          "UPDATE compras SET qr_retenido = 0, email_enviado_at = NULL, email_error = NULL, updated_at = ? WHERE alumno_id = ? AND comprador_email = ? AND estado = 'pagado' AND qr_retenido = 1",
          ahora,
          alumnoId,
          email,
        );
      }
      return { liberadas: retenidas.map((r) => r.id) };
    });
  }

  /** Quita un correo autorizado, retiene sus compras pagadas y rota el QR del alumno atómicamente. */
  quitarCorreoAutorizado(alumnoId: string, emailRaw: string, nuevoToken: string): { alumno: ResumenAlumno | null } {
    return this.sql.transactionSync(() => {
      const email = emailRaw.toLowerCase();
      const ahora = new Date().toISOString();
      this.sql.exec("DELETE FROM correos_autorizados WHERE alumno_id = ? AND email = ?", alumnoId, email);
      this.sql.exec(
        "UPDATE compras SET qr_retenido = 1, updated_at = ? WHERE alumno_id = ? AND comprador_email = ? AND estado = 'pagado'",
        ahora,
        alumnoId,
        email,
      );
      this.sql.exec("UPDATE alumnos SET qr_token = ? WHERE id = ?", nuevoToken, alumnoId);
      return { alumno: this.resumenPorId(alumnoId) };
    });
  }

  regenerarQrAlumno(alumnoId: string, nuevoToken: string): void {
    this.sql.exec("UPDATE alumnos SET qr_token = ? WHERE id = ?", nuevoToken, alumnoId);
  }

  editarAlumno(alumnoId: string, nombre: string, curso: string): void {
    this.sql.exec("UPDATE alumnos SET nombre = ?, curso = ? WHERE id = ?", nombre, curso, alumnoId);
  }

  // ---------- Auditoría y respaldo ----------

  registrarEvento(origen: string, paymentId: string | null, resultado: string, detalle?: unknown): void {
    this.sql.exec(
      "INSERT INTO eventos_pago (recibido_at, origen, payment_id, resultado, detalle) VALUES (?, ?, ?, ?, ?)",
      new Date().toISOString(),
      origen,
      paymentId,
      resultado,
      detalle === undefined ? null : JSON.stringify(detalle),
    );
  }

  exportarRespaldo(): RespaldoBD {
    return {
      generado_at: new Date().toISOString(),
      version_esquema: VERSION_ESQUEMA,
      configuracion: this.sql.exec("SELECT * FROM configuracion ORDER BY clave"),
      alumnos: this.sql.exec("SELECT * FROM alumnos ORDER BY created_at"),
      compras: this.sql.exec("SELECT * FROM compras ORDER BY created_at"),
      operaciones_puerta: this.sql.exec("SELECT * FROM operaciones_puerta ORDER BY created_at"),
      entregas: this.sql.exec("SELECT * FROM entregas ORDER BY id"),
      ingresos: this.sql.exec("SELECT * FROM ingresos ORDER BY id"),
      correos_autorizados: this.sql.exec("SELECT * FROM correos_autorizados ORDER BY created_at"),
      correos_enviados: this.sql.exec("SELECT * FROM correos_enviados ORDER BY reservado_at"),
      eventos_pago: this.sql.exec("SELECT * FROM eventos_pago ORDER BY id"),
    };
  }
}
