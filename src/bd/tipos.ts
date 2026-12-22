// Tipos compartidos del motor SQLite (sin server-only ni dependencias de Cloudflare/Node).

export type ParamSql = string | number | null | Uint8Array;

/** Interfaz mínima que implementan Durable Objects SQLite, node:sqlite (dev) y bun:sqlite (pruebas). */
export interface SqliteSincrono {
  exec<T = Record<string, unknown>>(sql: string, ...params: ParamSql[]): T[];
  transactionSync<T>(fn: () => T): T;
}

export type TipoEntrada = "carton" | "ingreso";
export type MedioPago = "mercadopago" | "efectivo" | "pos";
export type EstadoCompra = "pendiente" | "pagado" | "rechazado" | "expirado" | "reembolsado";

export const NOMBRE_MEDIO: Record<MedioPago, string> = {
  mercadopago: "Mercado Pago",
  efectivo: "Efectivo",
  pos: "POS",
};

export type Alumno = {
  id: string;
  rut: string;
  nombre: string;
  curso: string;
  qr_token: string;
};

export type ResumenAlumno = Alumno & {
  pagadas: number;
  entregadas: number;
  ingresados: number;
  /** entradas presenciales (solo ingreso, 1 persona c/u) */
  presenciales: number;
  emails: string | null;
  created_at: string;
};

export type Compra = {
  id: string;
  alumno_id: string | null;
  tipo_entrada: TipoEntrada;
  cantidad: number;
  precio_unitario: number;
  monto: number;
  comprador_nombre: string;
  comprador_email: string | null;
  comprador_telefono: string | null;
  estado: EstadoCompra;
  mp_preference_id: string | null;
  mp_payment_id: string | null;
  mp_status: string | null;
  pagado_at: string | null;
  email_enviado_at: string | null;
  email_error: string | null;
  origen_id: string | null;
  medio_pago: MedioPago;
  referencia: string | null;
  registrado_por: string | null;
  mp_order_id: string | null;
  es_point: boolean;
  entregar_al_pagar: boolean;
  /** pago registrado, pero el correo no está autorizado para el RUT: no se muestra ni envía el QR */
  qr_retenido: boolean;
  alumno_nombre: string | null;
  alumno_curso: string | null;
  created_at: string;
  updated_at: string;
};

export type CompraConAlumno = Compra & {
  alumnos: { rut: string; nombre: string; curso: string } | null;
};

export type EventoPago = {
  id: number;
  recibido_at: string;
  origen: string;
  payment_id: string | null;
  resultado: string | null;
  detalle: unknown;
};

export type Estadisticas = {
  vendidas: number;
  presenciales: number;
  reservadas: number;
  recaudado: number;
  compras: number;
  alumnos: number;
  entregadas: number;
  ingresados: number;
  correos_fallidos: number;
  retenidas: number;
  pendientes: number;
  reembolsadas: number;
  por_medio: Partial<Record<MedioPago, { entradas: number; monto: number }>>;
  hoy_por_medio: Partial<Record<MedioPago, { entradas: number; monto: number; ventas: number }>>;
};

export type DatosCrearCompra = {
  rut: string;
  alumnoNombre: string;
  curso: string;
  cantidad: number;
  precio: number;
  compradorNombre: string;
  email: string;
  telefono: string;
  max: number;
  reservaMin: number;
};

export type DatosCrearCompraPos = {
  terminalId: string;
  compraId: string;
  rut: string;
  alumnoNombre: string;
  curso: string;
  cantidad: number;
  precio: number;
  compradorNombre: string;
  email: string;
  telefono: string;
  staff: string;
  ingresar: boolean;
};

export type DatosVentaPresencial = {
  compraId: string;
  rut: string;
  alumnoNombre: string;
  curso: string;
  cantidad: number;
  precio: number;
  compradorNombre: string;
  email: string;
  telefono: string;
  medio: string;
  referencia: string;
  staff: string;
  ingresar: boolean;
};

export type ResultadoPagoAprobado = {
  resultado: "nuevo" | "duplicado" | "extra" | "no_existe";
  compra_id: string | null;
};

export type ResultadoCompraPos = {
  resultado: "nuevo" | "existente";
  compra_id: string;
  estado: string;
  mp_order_id: string | null;
};

export type ResultadoVentaPresencial = {
  resultado: "nuevo" | "duplicado";
  compra_id: string;
  alumno_id: string | null;
};

export type ResultadoPuerta = {
  pagadas: number;
  entregadas: number;
  ingresados: number;
  presenciales: number;
};

export type ResultadoReembolso = {
  resultado: "reembolsado" | "ya_registrado" | "no_existe";
  alumno_afectado: string | null;
  qr_cambiado: boolean;
};

export type ResultadoIntentoLogin = "ok" | "bloqueado_ip" | "bloqueado_global";
export type ResultadoReservaCorreo = "reservado" | "enviado" | "en_curso";

/** Filtros de la lista de compras del panel, a los que llevan los indicadores del resumen. */
export type FiltroCompras = "pendientes" | "sin_correo";

export type DatosPanelAdmin = {
  /** últimas 100 como máximo; `totalCompras` cuenta todas las que calzan */
  compras: CompraConAlumno[];
  totalCompras: number;
  loginFallidos: number;
  retenidas: CompraConAlumno[];
  eventos: EventoPago[];
};

export type CompraFicha = Pick<
  Compra,
  | "id"
  | "created_at"
  | "comprador_nombre"
  | "comprador_email"
  | "cantidad"
  | "monto"
  | "estado"
  | "medio_pago"
  | "tipo_entrada"
  | "qr_retenido"
  | "email_enviado_at"
  | "mp_payment_id"
>;

export type FichaAlumno = {
  alumno: {
    id: string;
    rut: string;
    nombre: string;
    curso: string;
    qr: string;
    pagadas: number;
    presenciales: number;
    entregadas: number;
    ingresados: number;
  };
  correos: string[];
  compras: CompraFicha[];
};

export type RespaldoBD = {
  generado_at: string;
  version_esquema: number;
  configuracion: Record<string, unknown>[];
  alumnos: Record<string, unknown>[];
  compras: Record<string, unknown>[];
  operaciones_puerta: Record<string, unknown>[];
  entregas: Record<string, unknown>[];
  ingresos: Record<string, unknown>[];
  correos_autorizados: Record<string, unknown>[];
  correos_enviados: Record<string, unknown>[];
  eventos_pago: Record<string, unknown>[];
};
