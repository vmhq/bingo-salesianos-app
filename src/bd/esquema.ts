// Esquema y migraciones incrementales de SQLite para Durable Objects (y SQLite local/pruebas).
// Cada sentencia se ejecuta por separado para ser 100% compatible con ctx.storage.sql.exec(),
// node:sqlite y bun:sqlite. No modificar migraciones ya aplicadas: agregar una nueva versión.

import type { SqliteSincrono } from "./tipos";

export type Migracion = {
  version: number;
  nombre: string;
  sentencias: string[];
};

export const MIGRACIONES: Migracion[] = [
  {
    version: 1,
    nombre: "esquema_inicial",
    sentencias: [
      // Un alumno = un RUT = un código QR (cubre todas sus entradas pagadas)
      `CREATE TABLE IF NOT EXISTS alumnos (
        id         TEXT PRIMARY KEY,
        rut        TEXT NOT NULL UNIQUE,
        nombre     TEXT NOT NULL,
        curso      TEXT NOT NULL,
        qr_token   TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL
      )`,

      // Cada compra (online Checkout Pro, presencial efectivo o POS Point)
      `CREATE TABLE IF NOT EXISTS compras (
        id                 TEXT PRIMARY KEY,
        alumno_id          TEXT REFERENCES alumnos(id),
        tipo_entrada       TEXT NOT NULL DEFAULT 'carton' CHECK (tipo_entrada IN ('carton', 'ingreso')),
        cantidad           INTEGER NOT NULL CHECK (cantidad BETWEEN 1 AND 50),
        precio_unitario    INTEGER NOT NULL CHECK (precio_unitario > 0),
        monto              INTEGER NOT NULL CHECK (monto > 0),
        comprador_nombre   TEXT NOT NULL,
        comprador_email    TEXT,
        comprador_telefono TEXT,
        estado             TEXT NOT NULL DEFAULT 'pendiente'
                           CHECK (estado IN ('pendiente', 'pagado', 'rechazado', 'expirado', 'reembolsado')),
        mp_preference_id   TEXT,
        mp_payment_id      TEXT UNIQUE,
        mp_status          TEXT,
        pagado_at          TEXT,
        email_enviado_at   TEXT,
        email_error        TEXT,
        origen_id          TEXT REFERENCES compras(id),
        medio_pago         TEXT NOT NULL DEFAULT 'mercadopago'
                           CHECK (medio_pago IN ('mercadopago', 'efectivo', 'pos')),
        referencia         TEXT,
        registrado_por     TEXT,
        mp_order_id        TEXT UNIQUE,
        entregar_al_pagar  INTEGER NOT NULL DEFAULT 0 CHECK (entregar_al_pagar IN (0, 1)),
        qr_retenido        INTEGER NOT NULL DEFAULT 0 CHECK (qr_retenido IN (0, 1)),
        alumno_nombre      TEXT,
        alumno_curso       TEXT,
        created_at         TEXT NOT NULL,
        updated_at         TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS compras_alumno_idx ON compras(alumno_id)`,
      `CREATE INDEX IF NOT EXISTS compras_estado_idx ON compras(estado, created_at)`,
      `CREATE INDEX IF NOT EXISTS compras_origen_idx ON compras(origen_id)`,
      `CREATE INDEX IF NOT EXISTS compras_medio_idx ON compras(medio_pago, pagado_at)`,
      `CREATE INDEX IF NOT EXISTS compras_retenidas_idx ON compras(qr_retenido) WHERE qr_retenido = 1`,

      // Registro de cartones entregados en la puerta
      `CREATE TABLE IF NOT EXISTS entregas (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        alumno_id  TEXT NOT NULL REFERENCES alumnos(id),
        cantidad   INTEGER NOT NULL CHECK (cantidad > 0),
        staff      TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS entregas_alumno_idx ON entregas(alumno_id)`,

      // Registro de personas ingresadas (2 por cartón online + 1 por entrada presencial)
      `CREATE TABLE IF NOT EXISTS ingresos (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        alumno_id  TEXT REFERENCES alumnos(id),
        compra_id  TEXT REFERENCES compras(id),
        cantidad   INTEGER NOT NULL CHECK (cantidad > 0),
        staff      TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS ingresos_alumno_idx ON ingresos(alumno_id)`,
      `CREATE INDEX IF NOT EXISTS ingresos_compra_idx ON ingresos(compra_id)`,

      // Correos autorizados por RUT para recibir y visualizar el QR
      `CREATE TABLE IF NOT EXISTS correos_autorizados (
        alumno_id    TEXT NOT NULL REFERENCES alumnos(id) ON DELETE CASCADE,
        email        TEXT NOT NULL CHECK (email = lower(email)),
        origen       TEXT NOT NULL CHECK (origen IN ('primera_compra', 'admin', 'migracion')),
        agregado_por TEXT,
        created_at   TEXT NOT NULL,
        PRIMARY KEY (alumno_id, email)
      )`,

      // Bitácora de eventos de pago, alertas y acciones de administración
      `CREATE TABLE IF NOT EXISTS eventos_pago (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        recibido_at TEXT NOT NULL,
        origen      TEXT NOT NULL,
        payment_id  TEXT,
        resultado   TEXT,
        detalle     TEXT
      )`,
      `CREATE INDEX IF NOT EXISTS eventos_pago_fecha_idx ON eventos_pago(recibido_at)`,

      // Configuración editable desde /admin (precios, periodo de venta, versión de sesión)
      `CREATE TABLE IF NOT EXISTS configuracion (
        clave      TEXT PRIMARY KEY,
        valor      TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        updated_by TEXT
      )`,

      // Intentos de login para bloqueo por IP y ráfaga global
      `CREATE TABLE IF NOT EXISTS intentos_login (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        ip         TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS intentos_login_ip_idx ON intentos_login(ip, created_at)`,
      `CREATE INDEX IF NOT EXISTS intentos_login_fecha_idx ON intentos_login(created_at)`,

      // Límite genérico de peticiones por clave (ej. "checkout:<ip>")
      `CREATE TABLE IF NOT EXISTS limite_peticiones (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        clave      TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS limite_peticiones_clave_idx ON limite_peticiones(clave, created_at)`,
      `CREATE INDEX IF NOT EXISTS limite_peticiones_fecha_idx ON limite_peticiones(created_at)`,

      // Idempotencia propia de correos (reemplaza Idempotency-Key para Cloudflare Email Service)
      `CREATE TABLE IF NOT EXISTS correos_enviados (
        clave        TEXT PRIMARY KEY,
        estado       TEXT NOT NULL DEFAULT 'enviando' CHECK (estado IN ('enviando', 'enviado')),
        proveedor    TEXT,
        reservado_at TEXT NOT NULL,
        enviado_at   TEXT
      )`,

      // Vista de resumen por alumno: excluye compras retenidas del saldo utilizable en puerta y correos vigentes
      `CREATE VIEW IF NOT EXISTS resumen_alumnos AS
      SELECT a.id, a.rut, a.nombre, a.curso, a.qr_token, a.created_at,
             COALESCE((SELECT SUM(c.cantidad) FROM compras c
                        WHERE c.alumno_id = a.id AND c.estado = 'pagado'
                          AND c.tipo_entrada = 'carton' AND c.qr_retenido = 0), 0) AS pagadas,
             COALESCE((SELECT SUM(e.cantidad) FROM entregas e
                        WHERE e.alumno_id = a.id), 0) AS entregadas,
             REPLACE((SELECT group_concat(DISTINCT c.comprador_email) FROM compras c
                       WHERE c.alumno_id = a.id AND c.estado = 'pagado' AND c.qr_retenido = 0), ',', ', ') AS emails,
             COALESCE((SELECT SUM(i.cantidad) FROM ingresos i
                        WHERE i.alumno_id = a.id), 0) AS ingresados,
             COALESCE((SELECT SUM(c.cantidad) FROM compras c
                        WHERE c.alumno_id = a.id AND c.estado = 'pagado'
                          AND c.tipo_entrada = 'ingreso' AND c.qr_retenido = 0), 0) AS presenciales
      FROM alumnos a`,
    ],
  },
  {
    version: 2,
    nombre: "reintentos_y_saldo_de_puerta",
    sentencias: [
      `CREATE TABLE operaciones_puerta (
        id TEXT PRIMARY KEY,
        alumno_id TEXT NOT NULL REFERENCES alumnos(id),
        cartones INTEGER NOT NULL,
        personas INTEGER NOT NULL,
        created_at TEXT NOT NULL
      )`,
      // Distinguir una orden Point aún sin respuesta de un comprobante POS manual.
      `ALTER TABLE compras ADD COLUMN es_point INTEGER NOT NULL DEFAULT 0 CHECK (es_point IN (0, 1))`,
      `UPDATE compras SET es_point = 1 WHERE medio_pago = 'pos'
        AND (mp_order_id IS NOT NULL OR mp_payment_id IS NOT NULL OR estado <> 'pagado')`,
      `UPDATE compras SET entregar_al_pagar = 1 WHERE es_point = 0 AND tipo_entrada = 'ingreso'
        AND EXISTS (SELECT 1 FROM ingresos i WHERE i.compra_id = compras.id)`,
      // Conservar los ingresos físicos en caja. Solo descontar del QR los asociados a
      // compras utilizables y los registrados directamente en la puerta.
      "DROP VIEW resumen_alumnos",
      `CREATE VIEW IF NOT EXISTS resumen_alumnos AS
      SELECT a.id, a.rut, a.nombre, a.curso, a.qr_token, a.created_at,
             COALESCE((SELECT SUM(c.cantidad) FROM compras c
                        WHERE c.alumno_id = a.id AND c.estado = 'pagado'
                          AND c.tipo_entrada = 'carton' AND c.qr_retenido = 0), 0) AS pagadas,
             COALESCE((SELECT SUM(e.cantidad) FROM entregas e
                        WHERE e.alumno_id = a.id), 0) AS entregadas,
             REPLACE((SELECT group_concat(DISTINCT c.comprador_email) FROM compras c
                       WHERE c.alumno_id = a.id AND c.estado = 'pagado' AND c.qr_retenido = 0), ',', ', ') AS emails,
             COALESCE((SELECT SUM(i.cantidad) FROM ingresos i
                        LEFT JOIN compras pago ON pago.id = i.compra_id
                        WHERE i.alumno_id = a.id AND (i.compra_id IS NULL
                          OR (pago.estado = 'pagado' AND pago.qr_retenido = 0))), 0) AS ingresados,
             COALESCE((SELECT SUM(c.cantidad) FROM compras c
                        WHERE c.alumno_id = a.id AND c.estado = 'pagado'
                          AND c.tipo_entrada = 'ingreso' AND c.qr_retenido = 0), 0) AS presenciales
      FROM alumnos a`,
    ],
  },
  {
    version: 3,
    nombre: "sesiones_revocadas",
    sentencias: [
      // Sesiones cerradas con "Salir": su cookie deja de servir aunque alguien la haya copiado.
      // exp_seg = vencimiento original de la cookie; pasado ese momento la fila ya no hace falta.
      `CREATE TABLE sesiones_revocadas (
        id         TEXT PRIMARY KEY,
        exp_seg    INTEGER NOT NULL,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX sesiones_revocadas_exp_idx ON sesiones_revocadas(exp_seg)`,
    ],
  },
];

export const VERSION_ESQUEMA = MIGRACIONES[MIGRACIONES.length - 1].version;

/** Aplica migraciones pendientes y siembra la configuración inicial de forma idempotente. */
export function aplicarMigraciones(sql: SqliteSincrono): void {
  sql.transactionSync(() => {
    sql.exec(`CREATE TABLE IF NOT EXISTS _migraciones (
      version     INTEGER PRIMARY KEY,
      nombre      TEXT NOT NULL,
      aplicada_at TEXT NOT NULL
    )`);

    const aplicadas = new Set(
      sql.exec<{ version: number }>("SELECT version FROM _migraciones").map((r) => r.version),
    );
    const ahora = new Date().toISOString();

    for (const mig of MIGRACIONES) {
      if (aplicadas.has(mig.version)) continue;
      for (const sentencia of mig.sentencias) {
        sql.exec(sentencia);
      }
      sql.exec(
        "INSERT INTO _migraciones (version, nombre, aplicada_at) VALUES (?, ?, ?)",
        mig.version,
        mig.nombre,
        ahora,
      );
    }

    // Valores semilla de configuración (idempotentes)
    sql.exec(
      "INSERT OR IGNORE INTO configuracion (clave, valor, updated_at, updated_by) VALUES (?, ?, ?, ?)",
      "precio_entrada",
      "1000",
      ahora,
      "inicial",
    );
    sql.exec(
      "INSERT OR IGNORE INTO configuracion (clave, valor, updated_at, updated_by) VALUES (?, ?, ?, ?)",
      "precio_presencial",
      "15000",
      ahora,
      "inicial",
    );
    sql.exec(
      "INSERT OR IGNORE INTO configuracion (clave, valor, updated_at, updated_by) VALUES (?, ?, ?, ?)",
      "sesion_version",
      "1",
      ahora,
      "inicial",
    );
  });
}
