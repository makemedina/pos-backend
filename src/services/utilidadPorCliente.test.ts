import { describe, it, expect } from 'vitest';
import { agruparUtilidadPorCliente, detalleUtilidadCliente, type NotaParaUtilidad } from './utilidadPorCliente';

const item = (cantidad: number, precio: number, costo: number, producto = 'Arrachera', marca = 'MR') => ({
  cantidad,
  precioUnitario: precio,
  costoUnitarioSnapshot: costo,
  lote: { variante: { marca, producto: { nombre: producto } } },
});

function nota(p: Partial<NotaParaUtilidad> & { id: string; clienteId: string }): NotaParaUtilidad {
  return { folio: 1, fecha: new Date('2026-12-01T12:00:00Z'), total: 0, items: [], cliente: { nombre: 'X' }, ...p };
}

describe('agruparUtilidadPorCliente', () => {
  it('agrupa varias notas por cliente y ordena por utilidad', () => {
    const r = agruparUtilidadPorCliente([
      nota({ id: 'a', clienteId: 'c1', cliente: { nombre: 'Ana' }, total: 300, items: [item(1, 300, 200)] }),
      nota({ id: 'b', clienteId: 'c2', cliente: { nombre: 'Beto' }, total: 1000, items: [item(5, 200, 100)] }),
      nota({ id: 'c', clienteId: 'c1', cliente: { nombre: 'Ana' }, total: 200, items: [item(2, 100, 50)] }),
    ]);
    expect(r).toEqual([
      { clienteId: 'c2', nombre: 'Beto', ventas: 1, vendido: 1000, costo: 500, utilidad: 500 },
      { clienteId: 'c1', nombre: 'Ana', ventas: 2, vendido: 500, costo: 300, utilidad: 200 },
    ]);
  });

  it('mismo nombre en dos clientes distintos queda separado', () => {
    const r = agruparUtilidadPorCliente([
      nota({ id: 'a', clienteId: 'c1', cliente: { nombre: 'Juan' }, total: 100, items: [item(1, 100, 50)] }),
      nota({ id: 'b', clienteId: 'c2', cliente: { nombre: 'Juan' }, total: 100, items: [item(1, 100, 50)] }),
    ]);
    expect(r).toHaveLength(2);
    expect(r.map((x) => x.clienteId).sort()).toEqual(['c1', 'c2']);
  });

  it('empate de utilidad: gana el que vendio mas', () => {
    const r = agruparUtilidadPorCliente([
      nota({ id: 'a', clienteId: 'c1', total: 100, items: [item(1, 100, 50)] }),
      nota({ id: 'b', clienteId: 'c2', total: 200, items: [item(1, 200, 150)] }),
    ]);
    expect(r.map((x) => x.clienteId)).toEqual(['c2', 'c1']);
  });

  it('cargo a domicilio solo suma a la utilidad si cargoEsUtilidad', () => {
    const base = { clienteId: 'c1', total: 150, cargoDomicilio: 50, items: [item(1, 100, 60)] };
    const con = agruparUtilidadPorCliente([nota({ id: 'a', ...base, cargoEsUtilidad: true })]);
    const sin = agruparUtilidadPorCliente([nota({ id: 'b', ...base, cargoEsUtilidad: false })]);
    expect(con[0].utilidad).toBe(90);
    expect(sin[0].utilidad).toBe(40);
    expect(con[0].costo).toBe(60);
  });

  it('redondea a centavos', () => {
    const r = agruparUtilidadPorCliente([
      nota({ id: 'a', clienteId: 'c1', total: 0.1, items: [item(1, 0.1, 0.0333)] }),
      nota({ id: 'b', clienteId: 'c1', total: 0.2, items: [item(1, 0.2, 0.0333)] }),
    ]);
    expect(r[0].vendido).toBe(0.3);
    expect(r[0].costo).toBe(0.06);
    expect(r[0].utilidad).toBe(0.24);
  });
});

describe('detalleUtilidadCliente', () => {
  it('arma notas con items, mas reciente primero, y totales', () => {
    const r = detalleUtilidadCliente({ id: 'c1', nombre: 'Ana' }, [
      nota({ id: 'vieja', folio: 1, fecha: new Date('2026-12-01T10:00:00Z'), clienteId: 'c1', total: 300, items: [item(3, 100, 60)] }),
      nota({
        id: 'nueva', folio: 2, fecha: new Date('2026-12-05T10:00:00Z'), clienteId: 'c1', total: 250, cargoDomicilio: 50, cargoEsUtilidad: true,
        items: [item(2, 100, 70, 'Costilla', 'Kowi')],
      }),
    ]);
    expect(r.cliente).toEqual({ id: 'c1', nombre: 'Ana' });
    expect(r.ventas.map((v) => v.id)).toEqual(['nueva', 'vieja']);
    expect(r.ventas[0].items[0]).toEqual({
      producto: 'Costilla', marca: 'Kowi', cantidad: 2, precioUnitario: 100, importe: 200,
      costoUnitario: 70, costo: 140, utilidad: 60,
    });
    expect(r.ventas[0].utilidad).toBe(110);
    expect(r.ventas[0].fecha).toBe('2026-12-05T10:00:00.000Z');
    expect(r.vendido).toBe(550);
    expect(r.costo).toBe(320);
    expect(r.utilidad).toBe(230);
  });

  it('sin ventas: totales en cero', () => {
    expect(detalleUtilidadCliente({ id: 'c1', nombre: 'Ana' }, [])).toEqual({
      cliente: { id: 'c1', nombre: 'Ana' }, vendido: 0, costo: 0, utilidad: 0, ventas: [],
    });
  });
});
