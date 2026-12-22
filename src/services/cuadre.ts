/**
 * CUADRE DEL CORTE: cuanto efectivo y banco debia haber, y la balanza del
 * negocio. El servidor hace estas cuentas; la pantalla del corte solo
 * resta lo que se va contando. Las palabras estan en GLOSSARY.md.
 *
 * Funciones puras (sin base de datos), con pruebas en cuadre.test.ts.
 */

/** Movimientos en efectivo del periodo del corte. */
export interface MovimientosEfectivo {
  ventas: number;
  pagosClientes: number;
  compras: number;
  gastos: number;
  pagosProveedores: number;
  depositosBanco: number;
}

/**
 * Efectivo que debia haber sumando los movimientos al efectivo contado en
 * el corte anterior. null si no hay corte anterior.
 */
export function efectivoPorMovimientos(efectivoAyer: number | null, m: MovimientosEfectivo): number | null {
  if (efectivoAyer === null) return null;
  return efectivoAyer + m.ventas + m.pagosClientes - m.compras - m.gastos - m.pagosProveedores - m.depositosBanco;
}

export interface CorteGuardadoParaCuadre {
  efectivoEsperado: number | null;
  bancoEsperado: number | null;
  saldoBancoContado: number | null;
  completado: boolean;
}

/**
 * Efectivo que debia haber en un corte:
 *  - Sin guardar: el saldo en vivo del sistema.
 *  - Ya guardado: lo que se guardo al contarlo (al guardar o al volver a
 *    contar), para que no se mueva con lo que pase despues del conteo.
 *  - Guardado antes del 2026-12-15 (no lo tiene guardado): el efectivo del
 *    corte anterior mas los movimientos, como antes.
 */
export function efectivoEsperado(p: {
  corte: CorteGuardadoParaCuadre | null;
  saldoEfectivoSistema: number;
  efectivoAyer: number | null;
  movimientos: MovimientosEfectivo;
}): number | null {
  if (!p.corte) return p.saldoEfectivoSistema;
  if (p.corte.efectivoEsperado !== null) return p.corte.efectivoEsperado;
  return efectivoPorMovimientos(p.efectivoAyer, p.movimientos);
}

/** true si el efectivo esperado sale de "corte anterior + movimientos" (cortes guardados antes del 2026-12-15). */
export function efectivoEsperadoPorMovimientos(corte: CorteGuardadoParaCuadre | null): boolean {
  return !!corte && corte.efectivoEsperado === null;
}

/**
 * Banco que debia haber:
 *  - Sin guardar, o con el banco todavia pendiente: el saldo en vivo.
 *  - Ya capturado: lo que se guardo al capturarlo (null en cortes
 *    anteriores al 2026-12-15, que no lo guardaban).
 */
export function bancoEsperado(p: { corte: CorteGuardadoParaCuadre | null; saldoBancoSistema: number }): number | null {
  if (!p.corte || p.corte.saldoBancoContado === null) return p.saldoBancoSistema;
  return p.corte.bancoEsperado;
}

/**
 * Lo que vale el negocio sin contar efectivo ni banco: cartera + inventario
 * − lo que se debe a proveedores − lo que se debe a la tarjeta de credito
 * (0 si no hay; ver deudaTarjetaCredito en cuentas.ts).
 */
export function balanzaSinConteo(p: {
  cartera: number;
  valorInventario: number;
  cuentasPorPagar: number;
  deudaTarjetaCredito?: number;
}) {
  return p.cartera + p.valorInventario - p.cuentasPorPagar - (p.deudaTarjetaCredito ?? 0);
}

/** Balanza: todo lo que tiene el negocio menos lo que debe. */
export function balanzaTotal(efectivo: number, banco: number | null, sinConteo: number) {
  return efectivo + (banco ?? 0) + sinConteo;
}

/** true si al corte le falta capturar el banco: su balanza guardada lo cuenta en 0. */
export function bancoPendiente(corte: { saldoBancoContado: unknown }): boolean {
  return corte.saldoBancoContado == null;
}

/** Balanza que deberia salir: la del corte anterior mas la ganancia de lo vendido menos los gastos. */
export function balanzaEsperada(balanzaAnterior: number | null, ganancia: number, gastos: number): number | null {
  return balanzaAnterior === null ? null : balanzaAnterior + ganancia - gastos;
}
