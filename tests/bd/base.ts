// Base SQLite en memoria para probar el motor de BD (src/bd/motor.ts) sin servicios externos.
// Usa node:sqlite (nativo en Node 26 y Bun 1.4+) con PRAGMA foreign_keys = ON y transacciones síncronas.

import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { MotorBingo } from "../../src/bd/motor.ts";
import type { ParamSql, SqliteSincrono } from "../../src/bd/tipos.ts";

export type BasePrueba = {
  db: DatabaseSync;
  sql: SqliteSincrono;
  motor: MotorBingo;
  cerrar: () => void;
};

export function crearBase(preparar?: (sql: SqliteSincrono) => void): BasePrueba {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON;");

  let enTransaccion = false;
  const sql: SqliteSincrono = {
    exec<T = Record<string, unknown>>(consulta: string, ...params: ParamSql[]): T[] {
      return db.prepare(consulta).all(...params).map((r) => ({ ...r })) as T[];
    },
    transactionSync<T>(fn: () => T): T {
      if (enTransaccion) return fn();
      enTransaccion = true;
      db.exec("BEGIN IMMEDIATE");
      try {
        const res = fn();
        db.exec("COMMIT");
        return res;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      } finally {
        enTransaccion = false;
      }
    },
  };

  preparar?.(sql);
  const motor = new MotorBingo(sql);
  return {
    db,
    sql,
    motor,
    cerrar() {
      db.close();
    },
  };
}

// ---------- Atajos para armar escenarios ----------

let correlativo = 0;
/** RUT de prueba único dentro de la base (el motor no valida el dígito verificador). */
export function rutNuevo(): string {
  correlativo++;
  return `${10_000_000 + correlativo}-${correlativo % 10}`;
}

export function idPago(): string {
  return String(Math.floor(Math.random() * 1e12));
}

export function compraOnline(
  motor: MotorBingo,
  {
    rut,
    email = "familia@ejemplo.cl",
    cantidad = 1,
    precio = 1000,
    alumnoNombre = "Alumno Prueba",
    curso = "1º Medio A HC",
    max = 0,
  }: {
    rut: string;
    email?: string;
    cantidad?: number;
    precio?: number;
    alumnoNombre?: string;
    curso?: string;
    max?: number;
  },
): string {
  return motor.crearCompra({
    rut,
    alumnoNombre,
    curso,
    cantidad,
    precio,
    compradorNombre: "Apoderado",
    email,
    telefono: "",
    max,
    reservaMin: 30,
  });
}

export function pagar(motor: MotorBingo, compraId: string, paymentId = idPago()) {
  return motor.registrarPagoAprobado(compraId, paymentId, "accredited");
}

export function compraPagada(
  motor: MotorBingo,
  datos: { rut: string; email?: string; cantidad?: number; precio?: number },
) {
  const compraId = compraOnline(motor, datos);
  const paymentId = idPago();
  pagar(motor, compraId, paymentId);
  const alumno = motor.resumenPorRut(datos.rut)!;
  return { compraId, paymentId, alumnoId: alumno.id };
}

export function puerta(motor: MotorBingo, alumnoId: string, cartones: number, personas: number) {
  return motor.registrarPuerta(alumnoId, cartones, personas, "Puerta prueba", randomUUID());
}

export { randomUUID };
