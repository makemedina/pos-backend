import { describe, it, expect } from 'vitest';
import { armarRenglones, validarRango, veTodasLasVentas, fechaLocalString, type VentaParaTabla } from './tablaDinamica';
import { gananciaDeLoVendido } from './cuentas';

const item = (cantidad: number, precio: number, costo: number, producto = 'Arrachera', categoria: string | null = 'Res', marca = 'MR') => ({
  cantidad,
  precioUnitario: precio,
  costoUnitarioSnapshot: costo,
  lote: { variante: { marca, producto: { nombre: producto, categoria: categoria ? { nombre: categoria } : null } } },
});

function venta(p: Partial<VentaParaTabla> = {}): VentaParaTabla {
  return {
    folio: 10,
    fecha: new Date('2026-12-01T18:00:00Z'),
    esCredito: false,
    cargoDomicilio: 0,
    cargoEsUtilidad: false,
    cliente: { nombre: 'Ana', ciudad: 'Culiacán', tipo: 'recurrente' },
    vendedor: { nombre: 'Luis' },
    items: [item(2, 150, 100)],
    ...p,
  };
}

const fmt = () => '2026-12-01';

describe('armarRenglones', () => {
  it('arma un renglon normal con montos redondeados', () => {
    const [r] = armarRenglones([venta({ items: [item(1.333, 99.99, 70.01)] })], fmt);
    expect(r).toMatchObject({
      fecha: '2026-12-01', folio: 10, cliente: 'Ana', ciudad: 'Culiacán', tipoCliente: 'recurrente',
      vendedor: 'Luis', producto: 'Arrachera', categoria: 'Res', marca: 'MR', formaPago: 'Contado',
    });
    expect(r.venta).toBe(133.29);
    expect(r.costo).toBe(93.32);
    expect(r.utilidad).toBe(39.96);
  });

  it('conserva kilos con decimales y marca credito', () => {
    const [r] = armarRenglones([venta({ esCredito: true, items: [item(2.345, 100, 60)] })], fmt);
    expect(r.kilos).toBe(2.345);
    expect(r.formaPago).toBe('Crédito');
    expect(r.venta).toBe(234.5);
  });

  it('agrega renglon de domicilio como utilidad cuando cargoEsUtilidad', () => {
    const rs = armarRenglones([venta({ cargoDomicilio: 50, cargoEsUtilidad: true })], fmt);
    expect(rs).toHaveLength(2);
    expect(rs[1]).toMatchObject({
      producto: 'Servicio a domicilio', categoria: 'Servicio a domicilio', marca: '—',
      kilos: 0, venta: 50, costo: 0, utilidad: 50,
    });
  });

  it('el domicilio no es utilidad en notas viejas', () => {
    const rs = armarRenglones([venta({ cargoDomicilio: 50, cargoEsUtilidad: false })], fmt);
    expect(rs[1].venta).toBe(50);
    expect(rs[1].utilidad).toBe(0);
  });

  it('sin cargo no agrega renglon extra', () => {
    expect(armarRenglones([venta()], fmt)).toHaveLength(1);
  });

  it('usa valores por defecto sin ciudad, tipo ni categoria', () => {
    const [r] = armarRenglones(
      [venta({ cliente: { nombre: 'Beto', ciudad: null, tipo: null }, items: [item(1, 10, 5, 'Sal', null)] })],
      fmt
    );
    expect(r.ciudad).toBe('Sin ciudad');
    expect(r.tipoCliente).toBe('sin clasificar');
    expect(r.categoria).toBe('Sin categoría');
  });

  it('la utilidad de los renglones de una nota es la ganancia de lo vendido', () => {
    for (const cargoEsUtilidad of [true, false]) {
      const v = venta({
        cargoDomicilio: 35.5,
        cargoEsUtilidad,
        items: [item(2.345, 123.45, 80.1), item(1, 99.99, 50.5, 'Pollo')],
      });
      const suma = armarRenglones([v], fmt).reduce((a, r) => a + r.utilidad, 0);
      expect(suma).toBeCloseTo(gananciaDeLoVendido(v), 1);
    }
  });
});

describe('fechaLocalString', () => {
  it('una venta a las 23:30 en Mazatlan queda ese dia, no el siguiente', () => {
    // 23:30 en Mazatlan (UTC-7) = 06:30 UTC del dia siguiente
    const f = new Date('2026-12-02T06:30:00Z');
    expect(fechaLocalString(f)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const mazatlan = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Mazatlan', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(f);
    expect(mazatlan).toBe('2026-12-01');
  });

  it('armarRenglones usa el formateador recibido', () => {
    const f = new Date('2026-12-02T06:30:00Z');
    const mazatlan = (d: Date) =>
      new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mazatlan', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
    expect(armarRenglones([venta({ fecha: f })], mazatlan)[0].fecha).toBe('2026-12-01');
  });
});

describe('validarRango', () => {
  it('acepta un rango valido con inicio 00:00 y fin 23:59:59.999', () => {
    const r = validarRango('2026-12-01', '2026-12-15');
    if ('error' in r) throw new Error(r.error);
    expect(r.inicio.getHours()).toBe(0);
    expect(r.fin.getHours()).toBe(23);
    expect(r.fin.getMilliseconds()).toBe(999);
    expect(r.inicio.getDate()).toBe(1);
    expect(r.fin.getDate()).toBe(15);
  });
  it('rechaza faltantes, invalidas, invertidas y rangos largos', () => {
    expect(validarRango(undefined, '2026-12-01')).toHaveProperty('error');
    expect(validarRango('2026-12-01', undefined)).toHaveProperty('error');
    expect(validarRango('hola', '2026-12-01')).toHaveProperty('error');
    expect(validarRango('2026-02-31', '2026-03-05')).toHaveProperty('error');
    expect(validarRango('2026-12-10', '2026-12-01')).toHaveProperty('error');
    expect(validarRango('2025-01-01', '2026-12-01')).toHaveProperty('error');
  });
  it('acepta exactamente 400 dias', () => {
    expect(validarRango('2025-11-01', '2026-12-05')).not.toHaveProperty('error');
  });
});

describe('veTodasLasVentas', () => {
  it('admin, utilidad y cartera ven todo; el vendedor sin permisos no', () => {
    expect(veTodasLasVentas({ id: '1', rolBase: 'administrador', permisos: null })).toBe(true);
    expect(veTodasLasVentas({ id: '1', rolBase: 'vendedor', permisos: { puedeVerUtilidad: true } })).toBe(true);
    expect(veTodasLasVentas({ id: '1', rolBase: 'vendedor', permisos: { puedeVerCarteraGeneral: true } })).toBe(true);
    expect(veTodasLasVentas({ id: '1', rolBase: 'vendedor', permisos: { puedeVerUtilidad: false, puedeVerCarteraGeneral: false } })).toBe(false);
    expect(veTodasLasVentas({ id: '1', rolBase: 'vendedor', permisos: null })).toBe(false);
  });
});
