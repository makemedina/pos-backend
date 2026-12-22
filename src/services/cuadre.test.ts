import { describe, it, expect } from 'vitest';
import {
  efectivoEsperadoPorMovimientos,
  efectivoPorMovimientos,
  efectivoEsperado,
  bancoEsperado,
  bancoPendiente,
  balanzaSinConteo,
  balanzaTotal,
  balanzaEsperada,
  type MovimientosEfectivo,
} from './cuadre';

const sinMovimientos: MovimientosEfectivo = { ventas: 0, pagosClientes: 0, compras: 0, gastos: 0, pagosProveedores: 0, depositosBanco: 0 };

describe('efectivo que debía haber por movimientos', () => {
  it('empezó con $1,000, vendió $500, gastó $200, depositó $300 → $1,000', () => {
    const m = { ...sinMovimientos, ventas: 500, gastos: 200, depositosBanco: 300 };
    expect(efectivoPorMovimientos(1000, m)).toBe(1000);
  });

  it('suma abonos de clientes y resta compras y pagos a proveedores', () => {
    const m = { ...sinMovimientos, pagosClientes: 400, compras: 150, pagosProveedores: 50 };
    expect(efectivoPorMovimientos(1000, m)).toBe(1200);
  });

  it('sin corte anterior no se puede saber', () => {
    expect(efectivoPorMovimientos(null, sinMovimientos)).toBeNull();
  });
});

describe('efectivo que debía haber en un corte', () => {
  const base = { saldoEfectivoSistema: 5000, efectivoAyer: 1000, movimientos: { ...sinMovimientos, ventas: 300 } };
  const guardado = { efectivoEsperado: 4800, bancoEsperado: 900, saldoBancoContado: 900, completado: true };

  it('corte sin guardar: el saldo en vivo del sistema', () => {
    expect(efectivoEsperado({ ...base, corte: null })).toBe(5000);
  });

  it('corte guardado sin completar: lo que se guardó al contarlo, no el saldo en vivo', () => {
    expect(efectivoEsperado({ ...base, corte: { ...guardado, completado: false } })).toBe(4800);
  });

  it('corte cerrado: lo que se guardó, aunque después cambien las cosas', () => {
    expect(efectivoEsperado({ ...base, corte: guardado })).toBe(4800);
  });

  it('corte viejo sin lo esperado guardado: corte anterior + movimientos (como antes)', () => {
    const viejo = { ...guardado, efectivoEsperado: null };
    expect(efectivoEsperado({ ...base, corte: viejo })).toBe(1300);
    expect(efectivoEsperadoPorMovimientos(viejo)).toBe(true);
    expect(efectivoEsperadoPorMovimientos(guardado)).toBe(false);
    expect(efectivoEsperadoPorMovimientos(null)).toBe(false);
  });
});

describe('banco que debía haber', () => {
  it('sin guardar o con banco pendiente: en vivo', () => {
    expect(bancoEsperado({ corte: null, saldoBancoSistema: 700 })).toBe(700);
    const pendiente = { efectivoEsperado: 1, bancoEsperado: null, saldoBancoContado: null, completado: false };
    expect(bancoEsperado({ corte: pendiente, saldoBancoSistema: 700 })).toBe(700);
  });

  it('ya capturado: lo guardado; null en cortes viejos', () => {
    const c = { efectivoEsperado: 1, bancoEsperado: 650, saldoBancoContado: 650, completado: true };
    expect(bancoEsperado({ corte: c, saldoBancoSistema: 700 })).toBe(650);
    expect(bancoEsperado({ corte: { ...c, bancoEsperado: null }, saldoBancoSistema: 700 })).toBeNull();
  });
});

describe('balanza', () => {
  it('efectivo + banco + cartera + inventario − por pagar', () => {
    const sin = balanzaSinConteo({ cartera: 10000, valorInventario: 20000, cuentasPorPagar: 5000 });
    expect(sin).toBe(25000);
    expect(balanzaTotal(1000, 2000, sin)).toBe(28000);
    expect(balanzaTotal(1000, null, sin)).toBe(26000);
  });

  it('lo que se debe a la tarjeta de crédito se resta; sin deuda da lo mismo que antes', () => {
    const base = { cartera: 10000, valorInventario: 20000, cuentasPorPagar: 5000 };
    expect(balanzaSinConteo({ ...base, deudaTarjetaCredito: 0 })).toBe(balanzaSinConteo(base));
    expect(balanzaSinConteo({ ...base, deudaTarjetaCredito: 3000 })).toBe(22000);
    // saldo a favor en la tarjeta (deuda negativa) suma
    expect(balanzaSinConteo({ ...base, deudaTarjetaCredito: -200 })).toBe(25200);
  });

  it('esperada: la anterior + ganancia − gastos; sin anterior no hay', () => {
    expect(balanzaEsperada(28000, 1500, 300)).toBe(29200);
    expect(balanzaEsperada(null, 1500, 300)).toBeNull();
  });
});

describe('bancoPendiente', () => {
  it('solo cuando no se ha capturado; un banco en 0 si cuenta como capturado', () => {
    expect(bancoPendiente({ saldoBancoContado: null })).toBe(true);
    expect(bancoPendiente({ saldoBancoContado: 0 })).toBe(false);
    expect(bancoPendiente({ saldoBancoContado: 900 })).toBe(false);
  });
});
