import { describe, it, expect } from 'vitest';
import {
  notaCuentaParaSaldo,
  saldoTotalDeNotas,
  estadoPagoNota,
  cobradoDeNota,
  margenDeItem,
  gananciaDeLoVendido,
  gananciaCobradaDeNota,
  gananciaDeUnPago,
  repartirPago,
  restanteDeItem,
  cargoPendiente,
  calificaComoVencida,
  esNotaVencida,
} from './cuentas';

const hace = (dias: number) => new Date(Date.now() - dias * 24 * 60 * 60 * 1000);

describe('saldo del cliente', () => {
  it('debe 500, paga 200: queda 300', () => {
    expect(saldoTotalDeNotas([{ esCredito: true, saldoPendiente: 300 }])).toBe(300);
  });

  it('cuenta notas a credito y el saldo a favor de una de contado (resta)', () => {
    const notas = [
      { esCredito: true, saldoPendiente: 1000 },
      { esCredito: false, saldoPendiente: -150 }, // pago de mas
      { esCredito: false, saldoPendiente: 0 }, // contado pagada: no cuenta
    ];
    expect(saldoTotalDeNotas(notas)).toBe(850);
  });

  it('suma el saldo inicial viejo', () => {
    expect(saldoTotalDeNotas([{ esCredito: true, saldoPendiente: 100 }], 250)).toBe(350);
  });

  it('no cuenta notas canceladas', () => {
    expect(notaCuentaParaSaldo({ esCredito: true, saldoPendiente: 500, cancelada: true })).toBe(false);
  });

  it('redondea a centavos (sin residuos de punto flotante)', () => {
    const notas = [0.1, 0.2].map((s) => ({ esCredito: true, saldoPendiente: s }));
    expect(saldoTotalDeNotas(notas)).toBe(0.3);
  });
});

describe('cartera vencida', () => {
  const base = { esCredito: true, saldoPendiente: 100, cantidadItems: 2 };
  it('nota de mas de 1 año con saldo es vencida', () => {
    expect(calificaComoVencida({ ...base, fecha: hace(400) })).toBe(true);
  });
  it('nota reciente no es vencida', () => {
    expect(calificaComoVencida({ ...base, fecha: hace(30) })).toBe(false);
  });
  it('saldo heredado (sin productos) es vencida aunque sea reciente', () => {
    expect(calificaComoVencida({ ...base, cantidadItems: 0, fecha: hace(1) })).toBe(true);
  });
  it('sacada a mano deja de ser vencida', () => {
    expect(esNotaVencida({ ...base, fecha: hace(400), fueraDeVencida: true })).toBe(false);
  });
});

describe('estado de pago', () => {
  it('sin pagar nada: pendiente', () => expect(estadoPagoNota(500, 500)).toBe('pendiente'));
  it('pago una parte: parcial', () => expect(estadoPagoNota(300, 500)).toBe('parcial'));
  it('ya no debe: pagada', () => expect(estadoPagoNota(0, 500)).toBe('pagada'));
  it('pago de mas: pagada', () => expect(estadoPagoNota(-50, 500)).toBe('pagada'));
  it('cobrado = total - saldo', () => expect(cobradoDeNota({ total: 500, saldoPendiente: 300 })).toBe(200));
});

describe('ganancia de lo vendido', () => {
  const items = [{ cantidad: 10, precioUnitario: 100, costoUnitarioSnapshot: 70 }]; // vende 1000, cuesta 700

  it('la taquería: vende $1,000 que costaron $700 → gana $300', () => {
    expect(margenDeItem(items[0])).toBe(300);
    expect(gananciaDeLoVendido({ items })).toBe(300);
  });

  it('el cargo a domicilio cuenta completo como ganancia en notas nuevas', () => {
    expect(gananciaDeLoVendido({ items, cargoDomicilio: 50, cargoEsUtilidad: true })).toBe(350);
  });

  it('en notas anteriores al cambio el cargo no cuenta (no cambian los dias pasados)', () => {
    expect(gananciaDeLoVendido({ items, cargoDomicilio: 50, cargoEsUtilidad: false })).toBe(300);
  });
});

describe('ganancia de lo cobrado', () => {
  it('la taquería paga todo el viernes: ese pago trae los $300', () => {
    const pago = {
      asignaciones: [{ montoAsignado: 1000, ventaItem: { precioUnitario: 100, costoUnitarioSnapshot: 70 } }],
    };
    expect(gananciaDeUnPago(pago)).toBeCloseTo(300);
  });

  it('un abono a la mitad trae la mitad de la ganancia, mas su parte del cargo', () => {
    const pago = {
      montoCargoDomicilio: 25,
      asignaciones: [{ montoAsignado: 500, ventaItem: { precioUnitario: 100, costoUnitarioSnapshot: 70 } }],
    };
    expect(gananciaDeUnPago(pago)).toBeCloseTo(175);
  });

  it('ganancia cobrada de una nota: proporcional a lo pagado de cada producto, mas el cargo pagado', () => {
    const nota = {
      cargoDomicilio: 50,
      cargoEsUtilidad: true,
      items: [{ cantidad: 10, precioUnitario: 100, costoUnitarioSnapshot: 70, pagoAsignaciones: [{ montoAsignado: 500 }] }],
      pagos: [{ montoCargoDomicilio: 25 }, { montoCargoDomicilio: 10, cancelado: true }],
    };
    expect(gananciaCobradaDeNota(nota)).toBeCloseTo(175);
  });

  it('pagada por completo: la ganancia cobrada es igual a la de lo vendido (no se duplica)', () => {
    const items = [{ cantidad: 10, precioUnitario: 100, costoUnitarioSnapshot: 70, pagoAsignaciones: [{ montoAsignado: 1000 }] }];
    const nota = { cargoDomicilio: 50, cargoEsUtilidad: true, items, pagos: [{ montoCargoDomicilio: 50 }] };
    expect(gananciaCobradaDeNota(nota)).toBeCloseTo(gananciaDeLoVendido(nota));
  });
});

describe('reparto de un pago', () => {
  it('sin cargo: se reparte entre productos segun lo que le falta a cada uno', () => {
    const r = repartirPago(300, [{ itemId: 'a', restante: 400 }, { itemId: 'b', restante: 200 }], 0);
    expect(r.montoCargo).toBe(0);
    expect(r.asignaciones).toEqual([{ itemId: 'a', monto: 200 }, { itemId: 'b', monto: 100 }]);
  });

  it('con cargo: el cargo recibe su parte proporcional (5% de la nota → 5% del abono)', () => {
    const r = repartirPago(210, [{ itemId: 'a', restante: 1000 }], 50);
    expect(r.montoCargo).toBe(10);
    expect(r.asignaciones[0].monto).toBe(200);
  });

  it('si paga de mas, solo se reparte lo que faltaba', () => {
    const r = repartirPago(2000, [{ itemId: 'a', restante: 1000 }], 50);
    expect(r.montoCargo).toBe(50);
    expect(r.asignaciones[0].monto).toBe(1000);
  });

  it('renglones ya cubiertos no reciben nada', () => {
    const r = repartirPago(100, [{ itemId: 'a', restante: 0 }, { itemId: 'b', restante: 100 }], 0);
    expect(r.asignaciones).toEqual([{ itemId: 'b', monto: 100 }]);
  });

  it('lo que le falta a un renglon descuenta pagos anteriores', () => {
    expect(restanteDeItem({ cantidad: 2, precioUnitario: 100, pagoAsignaciones: [{ montoAsignado: 50 }] })).toBe(150);
  });

  it('cargo pendiente descuenta pagos anteriores no cancelados; 0 en notas viejas', () => {
    const pagos = [{ montoCargoDomicilio: 20 }, { montoCargoDomicilio: 20, cancelado: true }];
    expect(cargoPendiente({ cargoDomicilio: 50, cargoEsUtilidad: true }, pagos)).toBe(30);
    expect(cargoPendiente({ cargoDomicilio: 50, cargoEsUtilidad: false }, pagos)).toBe(0);
  });
});

describe('proveedores', () => {
  it('saldo a favor = excedentes - lo usado, sin cancelados', async () => {
    const { saldoAFavorDePagosProveedor } = await import('./cuentas');
    expect(
      saldoAFavorDePagosProveedor([
        { monto: 1200, metodoPago: 'efectivo', excedenteAFavor: 200, cancelado: false },
        { monto: 150, metodoPago: 'saldo_favor', excedenteAFavor: 0, cancelado: false },
        { monto: 500, metodoPago: 'transferencia', excedenteAFavor: 100, cancelado: true },
        { monto: 30, metodoPago: 'saldo_favor', excedenteAFavor: 0, cancelado: true },
      ])
    ).toBe(50);
  });
  it('reparte el saldo a favor en orden y el resto va en dinero', async () => {
    const { repartirSaldoAFavor } = await import('./cuentas');
    expect(repartirSaldoAFavor(150, [{ compraId: 'a', monto: 100 }, { compraId: 'b', monto: 80 }, { compraId: 'c', monto: 20 }])).toEqual([
      { compraId: 'a', deFavor: 100, enDinero: 0 },
      { compraId: 'b', deFavor: 50, enDinero: 30 },
      { compraId: 'c', deFavor: 0, enDinero: 20 },
    ]);
  });
  it('una factura nueva con pago parcial queda parcial; pagada de mas queda pagada', async () => {
    const { estadoPagoNota } = await import('./cuentas');
    expect(estadoPagoNota(600, 1000)).toBe('parcial');
    expect(estadoPagoNota(0, 1000)).toBe('pagada');
    expect(estadoPagoNota(1000, 1000)).toBe('pendiente');
  });
});

describe('tarjeta de crédito', () => {
  it('la deuda es cargos menos pagos, redondeada a centavos', async () => {
    const { deudaTarjetaCredito } = await import('./cuentas');
    expect(deudaTarjetaCredito([100, 250.5], [])).toBe(350.5);
    expect(deudaTarjetaCredito([100, 250.5], [150])).toBe(200.5);
    expect(deudaTarjetaCredito([0.1, 0.2], [])).toBe(0.3);
    expect(deudaTarjetaCredito([], [])).toBe(0);
    // valores tipo Decimal (texto) también cuentan
    expect(deudaTarjetaCredito(['100.00'], ['40.25'])).toBe(59.75);
  });
  it('puede quedar negativa (saldo a favor en la tarjeta)', async () => {
    const { deudaTarjetaCredito } = await import('./cuentas');
    expect(deudaTarjetaCredito([100], [150])).toBe(-50);
  });
  it('un pago debe ser mayor a cero y no pasar de la deuda', async () => {
    const { validarPagoTarjeta } = await import('./cuentas');
    expect(validarPagoTarjeta(0, 500)).toBe('MONTO_INVALIDO');
    expect(validarPagoTarjeta(-5, 500)).toBe('MONTO_INVALIDO');
    expect(validarPagoTarjeta(NaN, 500)).toBe('MONTO_INVALIDO');
    expect(validarPagoTarjeta(500.01, 500)).toBe('PAGO_MAYOR_QUE_DEUDA');
    expect(validarPagoTarjeta(500, 500)).toBeNull();
    expect(validarPagoTarjeta(500.004, 500)).toBeNull();
    expect(validarPagoTarjeta(100, 500)).toBeNull();
    expect(validarPagoTarjeta(1, 0)).toBe('PAGO_MAYOR_QUE_DEUDA');
    expect(validarPagoTarjeta(1, -50)).toBe('PAGO_MAYOR_QUE_DEUDA');
  });
});
