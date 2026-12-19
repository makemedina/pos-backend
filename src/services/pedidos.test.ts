import { describe, it, expect } from 'vitest';
import {
  normalizarRenglones,
  parsearFechaEntrega,
  totalesDePedido,
  PedidoInvalidoError,
} from './pedidos.service';

const base = { varianteId: 'v1', cantidad: 2, unidad: 'caja', precioUnitario: 100 };

describe('normalizarRenglones', () => {
  it('normaliza kg a 3 decimales, precio a centavos y proveedor vacio a null', () => {
    const [r] = normalizarRenglones([{ ...base, precioUnitario: 99.999, pesoReal: 20.12349, proveedorId: '' }]);
    expect(r.precioUnitario).toBe(100);
    expect(r.pesoReal).toBe(20.123);
    expect(r.proveedorId).toBeNull();
  });
  it('conserva el proveedor y deja pesoReal en null si no viene', () => {
    const [r] = normalizarRenglones([{ ...base, proveedorId: 'p1' }]);
    expect(r.proveedorId).toBe('p1');
    expect(r.pesoReal).toBeNull();
  });
  it('guarda la nota recortada, vacia como null y sin nota como null', () => {
    expect(normalizarRenglones([{ ...base, nota: '  bien limpia ' }])[0].nota).toBe('bien limpia');
    expect(normalizarRenglones([{ ...base, nota: '   ' }])[0].nota).toBeNull();
    expect(normalizarRenglones([base])[0].nota).toBeNull();
  });
  it('acepta nota de 200 caracteres y rechaza una mas larga', () => {
    expect(normalizarRenglones([{ ...base, nota: 'a'.repeat(200) }])[0].nota).toHaveLength(200);
    expect(() => normalizarRenglones([{ ...base, nota: 'a'.repeat(201) }])).toThrow(/muy larga/);
  });
  it('rechaza una nota que no es texto', () => {
    expect(() => normalizarRenglones([{ ...base, nota: 5 }])).toThrow(PedidoInvalidoError);
  });
  it('acepta precio cero', () => {
    expect(normalizarRenglones([{ ...base, precioUnitario: 0 }])[0].precioUnitario).toBe(0);
  });
  it.each([
    ['sin renglones', []],
    ['unidad invalida', [{ ...base, unidad: 'litro' }]],
    ['cantidad cero', [{ ...base, cantidad: 0 }]],
    ['cantidad faltante', [{ ...base, cantidad: undefined }]],
    ['precio negativo', [{ ...base, precioUnitario: -1 }]],
    ['peso cero', [{ ...base, pesoReal: 0 }]],
    ['sin producto', [{ ...base, varianteId: '' }]],
  ])('rechaza %s', (_n, items) => {
    expect(() => normalizarRenglones(items)).toThrow(PedidoInvalidoError);
  });
});

describe('parsearFechaEntrega', () => {
  it('devuelve medianoche UTC del dia', () => {
    expect(parsearFechaEntrega('2026-12-19').toISOString()).toBe('2026-12-19T00:00:00.000Z');
  });
  it.each(['19/12/2026', '2026-02-30', '', null, '2026-13-01'])('rechaza %s', (v) => {
    expect(() => parsearFechaEntrega(v)).toThrow(PedidoInvalidoError);
  });
});

describe('totalesDePedido', () => {
  it('suma solo los renglones con peso y marca incompleto', () => {
    const t = totalesDePedido([
      { pesoReal: 10.5, precioUnitario: 120.5 },
      { pesoReal: null, precioUnitario: 80 },
    ]);
    expect(t.totalEstimado).toBe(1265.25);
    expect(t.pesosCompletos).toBe(false);
  });
  it('pesosCompletos cuando todos tienen peso', () => {
    const t = totalesDePedido([
      { pesoReal: 1, precioUnitario: 10 },
      { pesoReal: 2, precioUnitario: 10 },
    ]);
    expect(t).toEqual({ totalEstimado: 30, pesosCompletos: true });
  });
  it('sin renglones no esta completo', () => {
    expect(totalesDePedido([])).toEqual({ totalEstimado: 0, pesosCompletos: false });
  });
});
