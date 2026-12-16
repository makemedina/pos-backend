import { describe, it, expect } from 'vitest';
import { Prisma } from '@prisma/client';
import { sumarKilos } from './kilos';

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
