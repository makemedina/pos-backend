import { describe, it, expect, vi } from 'vitest';

vi.mock('../prisma', () => ({ prisma: {} }));

import { esCritico, ordenarCriticos, type InventarioCriticoItem } from './inventario.service';

const item = (producto: string, stockDisponible: number, stockMinimo: number): InventarioCriticoItem => ({
  varianteId: producto,
  producto,
  marca: 'X',
  stockDisponible,
  stockMinimo,
  agotado: stockDisponible <= 0.0005,
  motivo: 'bajo_minimo',
});

describe('esCritico', () => {
  it('bajo o igual al minimo es critico', () => {
    expect(esCritico({ stockDisponible: 10, stockMinimo: 10, vendidoUltimos30: false })).toBe('bajo_minimo');
    expect(esCritico({ stockDisponible: 5, stockMinimo: 10, vendidoUltimos30: false })).toBe('bajo_minimo');
  });
  it('sobre el minimo no es critico', () => {
    expect(esCritico({ stockDisponible: 10.1, stockMinimo: 10, vendidoUltimos30: true })).toBeNull();
  });
  it('sin minimo y con stock no es critico', () => {
    expect(esCritico({ stockDisponible: 3, stockMinimo: 0, vendidoUltimos30: true })).toBeNull();
  });
  it('agotado sin minimo: critico solo si vendio en 30 dias', () => {
    expect(esCritico({ stockDisponible: 0, stockMinimo: 0, vendidoUltimos30: true })).toBe('agotado_con_ventas');
    expect(esCritico({ stockDisponible: 0, stockMinimo: 0, vendidoUltimos30: false })).toBeNull();
  });
  it('agotado con minimo es bajo_minimo', () => {
    expect(esCritico({ stockDisponible: 0, stockMinimo: 5, vendidoUltimos30: true })).toBe('bajo_minimo');
  });
});

describe('ordenarCriticos', () => {
  it('agotados primero, luego por razon y nombre', () => {
    const r = ordenarCriticos([item('C', 5, 10), item('B', 2, 10), item('Z', 0, 0), item('A', 5, 10), item('Y', 0, 4)]);
    expect(r.map((i) => i.producto)).toEqual(['Y', 'Z', 'B', 'A', 'C']);
  });
});
