// Durable Object con almacenamiento SQLite: ejecuta todas las operaciones de BD de forma serializada
// y transaccional dentro de Cloudflare Workers, sin llamadas HTTP externas.

import { DurableObject, type DurableObjectState } from "cloudflare:workers";
import { MotorBingo } from "./motor";
import type {
  Compra,
  CompraConAlumno,
  DatosCrearCompra,
  DatosCrearCompraPos,
  DatosPanelAdmin,
  FiltroCompras,
  DatosVentaPresencial,
  Estadisticas,
  FichaAlumno,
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
} from "./tipos";

export class BingoDB extends DurableObject {
  private readonly motor: MotorBingo;

  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env);
    const sql: SqliteSincrono = {
      exec: <T = Record<string, unknown>>(consulta: string, ...params: ParamSql[]) =>
        this.ctx.storage.sql.exec<T>(consulta, ...params).toArray(),
      transactionSync: <T>(fn: () => T) => this.ctx.storage.transactionSync(fn),
    };
    this.motor = new MotorBingo(sql);
  }

  crearCompra(p: DatosCrearCompra): string {
    return this.motor.crearCompra(p);
  }

  crearCompraPos(p: DatosCrearCompraPos): ResultadoCompraPos {
    return this.motor.crearCompraPos(p);
  }

  registrarPagoAprobado(compraId: string, paymentId: string, mpStatus: string): ResultadoPagoAprobado {
    return this.motor.registrarPagoAprobado(compraId, paymentId, mpStatus);
  }

  registrarVentaPresencial(p: DatosVentaPresencial): ResultadoVentaPresencial {
    return this.motor.registrarVentaPresencial(p);
  }

  registrarPuerta(alumnoId: string, cartones: number, personas: number, staff: string, operacionId: string): ResultadoPuerta {
    return this.motor.registrarPuerta(alumnoId, cartones, personas, staff, operacionId);
  }

  registrarReembolso(paymentId: string, mpStatus: string, nuevoToken: string, compraPointId?: string): ResultadoReembolso {
    return this.motor.registrarReembolso(paymentId, mpStatus, nuevoToken, compraPointId);
  }

  intentoLogin(ip: string, maxIp?: number, maxGlobal?: number, ventanaMin?: number): ResultadoIntentoLogin {
    return this.motor.intentoLogin(ip, maxIp, maxGlobal, ventanaMin);
  }

  loginExitoso(ip: string): void {
    this.motor.loginExitoso(ip);
  }

  revocarSesion(id: string, expSeg: number): void {
    this.motor.revocarSesion(id, expSeg);
  }

  estadoSesion(id: string): { version: number; revocada: boolean } {
    return this.motor.estadoSesion(id);
  }

  cerrarTodasLasSesiones(quien: string): number {
    return this.motor.cerrarTodasLasSesiones(quien);
  }

  permitirPeticion(clave: string, max: number, ventanaMin: number): boolean {
    return this.motor.permitirPeticion(clave, max, ventanaMin);
  }

  reservarCorreo(clave: string, minutos?: number): ResultadoReservaCorreo {
    return this.motor.reservarCorreo(clave, minutos);
  }

  terminarCorreo(clave: string, ok: boolean, proveedor?: string | null): void {
    this.motor.terminarCorreo(clave, ok, proveedor);
  }

  estadisticas(reservaMin: number, inicioDiaUtc: string, finDiaUtc: string): Estadisticas {
    return this.motor.estadisticas(reservaMin, inicioDiaUtc, finDiaUtc);
  }

  obtenerConfiguracion(clave: string): unknown | null {
    return this.motor.obtenerConfiguracion(clave);
  }

  guardarConfiguracion(clave: string, valor: unknown, quien: string): void {
    this.motor.guardarConfiguracion(clave, valor, quien);
  }

  resumenPorId(alumnoId: string | null): ResumenAlumno | null {
    return this.motor.resumenPorId(alumnoId);
  }

  resumenPorToken(token: string): ResumenAlumno | null {
    return this.motor.resumenPorToken(token);
  }

  resumenPorRut(rut: string): ResumenAlumno | null {
    return this.motor.resumenPorRut(rut);
  }

  correosAutorizados(alumnoId: string): string[] {
    return this.motor.correosAutorizados(alumnoId);
  }

  correosAutorizadosPorRut(rut: string): string[] {
    return this.motor.correosAutorizadosPorRut(rut);
  }

  esCorreoAutorizado(alumnoId: string, email: string): boolean {
    return this.motor.esCorreoAutorizado(alumnoId, email);
  }

  listarPagadosParaExportar(): ResumenAlumno[] {
    return this.motor.listarPagadosParaExportar();
  }

  obtenerCompra(id: string): Compra | null {
    return this.motor.obtenerCompra(id);
  }

  comprasPagadasDeAlumno(alumnoId: string): { id: string; pagado_at: string | null }[] {
    return this.motor.comprasPagadasDeAlumno(alumnoId);
  }

  ultimaCompraPagadaCorreo(
    alumnoId: string,
    email: string,
    soloNoRetenidas?: boolean,
  ): Pick<Compra, "id" | "comprador_nombre" | "cantidad" | "tipo_entrada"> | null {
    return this.motor.ultimaCompraPagadaCorreo(alumnoId, email, soloNoRetenidas);
  }

  compraReembolsadaPorExterno(tipo: "order" | "payment", externoId: string): boolean {
    return this.motor.compraReembolsadaPorExterno(tipo, externoId);
  }

  guardarPreferenciaMP(compraId: string, preferenceId: string): void {
    this.motor.guardarPreferenciaMP(compraId, preferenceId);
  }

  marcarCompraExpirada(compraId: string, mpStatus?: string): void {
    this.motor.marcarCompraExpirada(compraId, mpStatus);
  }

  actualizarEstadoPendienteMP(compraId: string, mpStatus: string): void {
    this.motor.actualizarEstadoPendienteMP(compraId, mpStatus);
  }

  vincularOrdenPoint(compraId: string, orderId: string): void {
    this.motor.vincularOrdenPoint(compraId, orderId);
  }

  marcarCorreoEnviado(compraId: string, token?: string): void {
    this.motor.marcarCorreoEnviado(compraId, token);
  }

  registrarErrorCorreo(compraId: string, error: string): void {
    this.motor.registrarErrorCorreo(compraId, error);
  }

  comprasPendientesConciliacion(
    desdeIso: string,
    ascendente: boolean,
    limite: number,
  ): Pick<Compra, "id" | "estado" | "mp_order_id">[] {
    return this.motor.comprasPendientesConciliacion(desdeIso, ascendente, limite);
  }

  comprasSinCorreo(desdeIso: string | null, limite: number): { id: string }[] {
    return this.motor.comprasSinCorreo(desdeIso, limite);
  }

  expirarComprasAntiguas(limiteIso: string): number {
    return this.motor.expirarComprasAntiguas(limiteIso);
  }

  ventasPresencialesDesde(desdeIso: string, limite?: number): CompraConAlumno[] {
    return this.motor.ventasPresencialesDesde(desdeIso, limite);
  }

  datosPanelAdmin(busqueda: string, desdeLoginIso: string, desdeEventosIso: string, filtro?: FiltroCompras): DatosPanelAdmin {
    return this.motor.datosPanelAdmin(busqueda, desdeLoginIso, desdeEventosIso, filtro);
  }

  fichaAlumno(rut: string): FichaAlumno | null {
    return this.motor.fichaAlumno(rut);
  }

  agregarCorreoAutorizado(alumnoId: string, email: string, quien?: string): { liberadas: string[] } {
    return this.motor.agregarCorreoAutorizado(alumnoId, email, quien);
  }

  quitarCorreoAutorizado(alumnoId: string, email: string, nuevoToken: string): { alumno: ResumenAlumno | null } {
    return this.motor.quitarCorreoAutorizado(alumnoId, email, nuevoToken);
  }

  regenerarQrAlumno(alumnoId: string, nuevoToken: string): void {
    this.motor.regenerarQrAlumno(alumnoId, nuevoToken);
  }

  editarAlumno(alumnoId: string, nombre: string, curso: string): void {
    this.motor.editarAlumno(alumnoId, nombre, curso);
  }

  registrarEvento(origen: string, paymentId: string | null, resultado: string, detalle?: unknown): void {
    this.motor.registrarEvento(origen, paymentId, resultado, detalle);
  }

  exportarRespaldo(): RespaldoBD {
    return this.motor.exportarRespaldo();
  }
}
