import { describe, it, expect, vi } from 'vitest';

// Lotes en el orden "de la base": primero uno agotado (caro), y los que
// tienen existencia sin orden de fecha.
const LOTES = [
  { costoUnitario: 50, cantidadDisponible: 0, fechaIngreso: new Date('2026-08-29') },
  { costoUnitario: 45, cantidadDisponible: 10, fechaIngreso: new Date('2026-12-21') },
  { costoUnitario: 43, cantidadDisponible: 5, fechaIngreso: new Date('2026-12-19') },
];

// Base fingida que respeta el filtro y el orden que pide la consulta.
vi.mock('../prisma', () => ({
  prisma: {
    variante: {
      findMany: async ({ include }: any) => {
        let lotes = [...LOTES];
        const pedido = include.lotes;
        if (pedido?.where?.cantidadDisponible?.gt !== undefined) {
          lotes = lotes.filter((l) => l.cantidadDisponible > pedido.where.cantidadDisponible.gt);
        }
        if (pedido?.orderBy?.fechaIngreso === 'asc') {
          lotes.sort((a, b) => a.fechaIngreso.getTime() - b.fechaIngreso.getTime());
        }
        return [
          { id: 'v1', marca: 'Bachoco', precioVenta: 52, stockMinimo: 0, producto: { nombre: 'Espaldilla', categoria: null }, lotes },
        ];
      },
    },
  },
}));

import { listarCatalogo } from './catalogo.service';

describe('listarCatalogo', () => {
  it('el costo es el del lote mas viejo CON existencia, no el de uno agotado', async () => {
    const [v] = await listarCatalogo();
    expect(v.costoLoteMasViejo).toBe(43);
    expect(v.stockDisponible).toBe(15);
  });
});
