import { describe, it, expect } from 'vitest';
import { Prisma } from '@prisma/client';
import { sumarKilos, kilosPorProducto, redondearKg } from './kilos';

describe('sumarKilos', () => {
  it('lista vacia da 0', () => {
    expect(sumarKilos([])).toBe(0);
  });

  it('decimales exactos: 90.12 + 255.54 = 345.66', () => {
    expect(sumarKilos([90.12, 255.54])).toBe(345.66);
  });

  it('acepta Decimal y string de Prisma', () => {
    expect(sumarKilos([new Prisma.Decimal('90.12'), '255.54', 1.5])).toBe(347.16);
  });
});

describe('kilosPorProducto', () => {
  it('lista vacia da lista vacia', () => {
    expect(kilosPorProducto([])).toEqual([]);
  });

  it('agrupa por producto, ordena de mas a menos y suma sin errores de decimales', () => {
    const r = kilosPorProducto([
      { productoId: 'a', nombre: 'Pierna', cantidad: 90.12 },
      { productoId: 'b', nombre: 'Pechuga', cantidad: new Prisma.Decimal('300.5') },
      { productoId: 'a', nombre: 'Pierna', cantidad: '255.54' },
    ]);
    expect(r).toEqual([
      { productoId: 'a', nombre: 'Pierna', kilos: 345.66 },
      { productoId: 'b', nombre: 'Pechuga', kilos: 300.5 },
    ]);
  });

  it('la suma por producto coincide con sumarKilos del total', () => {
    const items = [
      { productoId: 'a', nombre: 'A', cantidad: 0.1 },
      { productoId: 'b', nombre: 'B', cantidad: 0.2 },
      { productoId: 'a', nombre: 'A', cantidad: 0.7 },
    ];
    const total = sumarKilos(items.map((i) => i.cantidad));
    expect(sumarKilos(kilosPorProducto(items).map((k) => k.kilos))).toBe(total);
  });
});

describe('redondearKg', () => {
  it('limpia la basura de punto flotante', () => {
    expect(0.1 + 0.2).not.toBe(0.3);
    expect(redondearKg(0.1 + 0.2)).toBe(0.3);
    expect(redondearKg(50.15 + 56.3)).toBe(106.45);
  });

  it('conserva 3 decimales', () => {
    expect(redondearKg(1.2346)).toBe(1.235);
  });
});
