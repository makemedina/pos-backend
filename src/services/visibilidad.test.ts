import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import express from 'express';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import { paraLector, datosOcultos, soloLoVisible, type Lector } from './visibilidad';
import { ZONA_HORARIA } from '../utils/fecha';
import { consumoBajoCosto } from './ventas.service';

// Las rutas de verdad, con los servicios fingidos (sin base de datos).
vi.mock('./inventario.service', async (original) => ({
  ...(await original<object>()),
  lotesDeVariante: async () => [
    { id: 'l1', costoUnitario: 210, cantidadInicial: 50, cantidadDisponible: 20, fechaIngreso: '2026-12-01' },
  ],
}));
vi.mock('./catalogo.service', async (original) => ({
  ...(await original<object>()),
  buscarVariantes: async () => [
    { id: 'v1', producto: 'Arrachera', marca: 'MR', precioVenta: 300, stockDisponible: 20, costoLoteMasViejo: 210, pocoStock: false },
  ],
}));
vi.mock('./corte.service', async (original) => ({
  ...(await original<object>()),
  corteDelDia: async () => ({
    ventasEfectivo: 5000,
    efectivoEsperado: 4200,
    saldoBancoSistema: 90000,
    bancoEsperado: 91000,
    deudaTarjetaCredito: 1200,
    pagosTarjetaCredito: { total: 500, cantidad: 1, detalle: [{ id: 'p1', monto: 500, notas: null, tieneFoto: true, registradoPor: 'Admin' }] },
    utilidadDia: 1500,
    gastosDia: 300,
    valorInventario: 250000,
    balanzaTotal: 400000,
    diferenciaCuadre: 0,
    corteExistente: { efectivoContado: 4200, saldoBancoContado: 91000, bancoEsperado: 91000, utilidadDia: 1500 },
  }),
}));

const vendedorSinPermisos: Lector = { rolBase: 'vendedor', permisos: { puedeVerCostos: false, puedeVerUtilidad: false } };
const vendedorConCostos: Lector = { rolBase: 'vendedor', permisos: { puedeVerCostos: true, puedeVerUtilidad: false } };
const vendedorSoloUtilidad: Lector = { rolBase: 'vendedor', permisos: { puedeVerCostos: false, puedeVerUtilidad: true } };
const vendedorConTodo: Lector = { rolBase: 'vendedor', permisos: { puedeVerCostos: true, puedeVerUtilidad: true } };
const admin: Lector = { rolBase: 'administrador', permisos: null };

/** Respuesta en texto, para buscar cualquier rastro de un campo. */
async function pedirComo(lector: Lector, ruta: string) {
  const { router: inventario } = await import('../routes/inventario');
  const { router: catalogo } = await import('../routes/catalogo');
  const { router: corte } = await import('../routes/corte');
  const { router: reportes } = await import('../routes/reportes');
  const app = express();
  app.use((req, _res, next) => {
    (req as any).usuario = { id: 'u1', nombre: 'Prueba', telefono: '0', ...lector };
    next();
  });
  app.use(soloLoVisible);
  app.use(inventario, catalogo, corte, reportes);
  const server: Server = await new Promise((ok) => {
    const s = app.listen(0, () => ok(s));
  });
  try {
    const { port } = server.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}${ruta}`);
    return { status: res.status, texto: await res.text() };
  } finally {
    server.close();
  }
}

describe('Visibilidad: un vendedor sin permisos pide las rutas', () => {
  it('lotes de un producto: sin costo', async () => {
    const { status, texto } = await pedirComo(vendedorSinPermisos, '/inventario/lotes/v1');
    expect(status).toBe(200);
    expect(texto).toContain('cantidadDisponible');
    expect(texto).not.toMatch(/"costo/i);
  });

  it('buscar producto para vender: sin costo', async () => {
    const { texto } = await pedirComo(vendedorSinPermisos, '/catalogo/buscar?q=arr');
    expect(texto).toContain('Arrachera');
    expect(texto).not.toMatch(/"costo/i);
  });

  it('corte del dia: sin banco ni utilidad, tampoco dentro del corte guardado', async () => {
    const { texto } = await pedirComo(vendedorSinPermisos, '/corte');
    const corte = JSON.parse(texto);
    expect(corte.ventasEfectivo).toBe(5000);
    expect(corte.efectivoEsperado).toBe(4200);
    expect(corte.corteExistente.efectivoContado).toBe(4200);
    expect(texto).not.toMatch(/banco|utilidad|balanza|valorInventario|gastosDia|diferenciaCuadre/i);
  });

  it('corte del dia: la deuda y los pagos de la tarjeta de crédito solo los ve el administrador', async () => {
    const vendedor = JSON.parse((await pedirComo(vendedorConTodo, '/corte')).texto);
    expect(vendedor).not.toHaveProperty('deudaTarjetaCredito');
    expect(vendedor).not.toHaveProperty('pagosTarjetaCredito');
    const dueno = JSON.parse((await pedirComo(admin, '/corte')).texto);
    expect(dueno.deudaTarjetaCredito).toBe(1200);
    expect(dueno.pagosTarjetaCredito.total).toBe(500);
  });

  it('utilidad por cliente: 403 sin permiso de ver utilidad', async () => {
    const { status, texto } = await pedirComo(vendedorSinPermisos, '/dashboard/clientes/c1/utilidad');
    expect(status).toBe(403);
    expect(texto).not.toMatch(/"costo|utilidad/i);
    const dash = await pedirComo(vendedorConCostos, '/dashboard');
    expect(dash.status).toBe(403);
  });

  it('con permiso de ver costos si ve el costo', async () => {
    const { texto } = await pedirComo(vendedorConCostos, '/inventario/lotes/v1');
    expect(texto).toContain('"costoUnitario":210');
  });

  it('el corte sigue siendo solo del admin aunque el vendedor tenga ver utilidad', async () => {
    const { texto } = await pedirComo(vendedorConTodo, '/corte');
    expect(texto).not.toMatch(/banco|utilidadDia|balanza|valorInventario/i);
  });

  it('el administrador ve todo', async () => {
    const { texto } = await pedirComo(admin, '/corte');
    const corte = JSON.parse(texto);
    expect(corte.saldoBancoSistema).toBe(90000);
    expect(corte.corteExistente.bancoEsperado).toBe(91000);
    expect(corte.utilidadDia).toBe(1500);
  });
});

describe('paraLector', () => {
  it('utilidadPorCliente: sin costos conserva utilidad; sin nada pierde ambos', () => {
    const dato = {
      utilidadPorCliente: [{ clienteId: 'c1', nombre: 'Ana', ventas: 1, vendido: 300, costo: 200, utilidad: 100 }],
      ventas: [{ id: 'v1', total: 300, costo: 200, utilidad: 100, items: [{ costoUnitario: 200, costo: 200, utilidad: 100 }] }],
    };
    const soloUtilidad: any = paraLector(vendedorSoloUtilidad, dato);
    expect(soloUtilidad.utilidadPorCliente[0]).toEqual({ clienteId: 'c1', nombre: 'Ana', ventas: 1, vendido: 300, utilidad: 100 });
    expect(soloUtilidad.ventas[0].items[0]).toEqual({ utilidad: 100 });
    const nada: any = paraLector(vendedorSinPermisos, dato);
    // la llave misma empieza con "utilidad": sin permiso desaparece la lista entera
    expect(nada.utilidadPorCliente).toBeUndefined();
    expect(nada.ventas[0]).toEqual({ id: 'v1', total: 300, items: [{}] });
  });

  it('quita en cualquier nivel y en listas', () => {
    const dato = { ventas: [{ items: [{ precioUnitario: 300, costoUnitario: 210, utilidad: 90 }] }] };
    expect(paraLector(vendedorSinPermisos, dato)).toEqual({ ventas: [{ items: [{ precioUnitario: 300 }] }] });
  });

  it('no toca los permisos del usuario (puedeVerCostos no es un costo)', () => {
    const me = { usuario: { permisos: { puedeVerCostos: false, puedeVerUtilidad: false } } };
    expect(paraLector(vendedorSinPermisos, me)).toEqual(me);
  });

  it('deja pasar zonaHoraria (login y /auth/me la mandan al frontend) y es una zona valida', () => {
    const me = { usuario: { id: 'u1' }, zonaHoraria: ZONA_HORARIA };
    expect(paraLector(vendedorSinPermisos, me)).toEqual(me);
    expect(() => new Intl.DateTimeFormat('es-MX', { timeZone: ZONA_HORARIA })).not.toThrow();
  });

  it('deja fechas y valores que no son objetos simples', () => {
    const fecha = new Date('2026-12-15T00:00:00Z');
    expect(paraLector(vendedorSinPermisos, { fecha, total: 10, nada: null })).toEqual({ fecha, total: 10, nada: null });
  });

  it('el valor de un ajuste (cantidad x costo) cuenta como costo', () => {
    expect(paraLector(vendedorSinPermisos, { cantidad: 2, impactoUtilidad: -420 })).toEqual({ cantidad: 2 });
  });

  it('dice que esconde a quien', () => {
    expect(datosOcultos(admin)).toEqual([]);
    expect(datosOcultos(vendedorSinPermisos)).toEqual(['costos', 'utilidad', 'banco', 'resultado del negocio']);
  });
});

describe('consumoBajoCosto (misma regla que crearVenta)', () => {
  const lotes = [
    { costoUnitario: 200, cantidadDisponible: 10 },
    { costoUnitario: 250, cantidadDisponible: 10 },
  ];
  it('precio arriba del costo de los lotes que se gastan: no necesita PIN', () => {
    expect(consumoBajoCosto(lotes, 10, 220)).toBe(false);
  });
  it('si la cantidad alcanza el lote mas caro, si necesita PIN', () => {
    expect(consumoBajoCosto(lotes, 12, 220)).toBe(true);
  });
  it('debajo del lote mas viejo: necesita PIN', () => {
    expect(consumoBajoCosto(lotes, 1, 150)).toBe(true);
  });
});
