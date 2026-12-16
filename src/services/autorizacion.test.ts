import { describe, it, expect, vi, beforeEach } from 'vitest';

// Base de datos en memoria: solo lo que usa services/autorizacion.ts.
const db = vi.hoisted(() => {
  const solicitudes: any[] = [];
  const usuarios = [
    { id: 'admin', nombre: 'Dueño', rolBase: 'administrador', activo: true, permisos: null },
    { id: 'juan', nombre: 'Juan', rolBase: 'vendedor', activo: true, permisos: { puedeAutorizar: false } },
  ];
  const coincide = (fila: any, where: any): boolean =>
    Object.entries(where ?? {}).every(([k, cond]: [string, any]) => {
      if (cond && typeof cond === 'object' && !(cond instanceof Date)) {
        if ('in' in cond) return cond.in.includes(fila[k]);
        if ('gt' in cond) return fila[k] > cond.gt;
        if ('not' in cond) return fila[k] !== cond.not;
      }
      return fila[k] === cond;
    });
  let n = 0;
  return {
    solicitudes,
    usuarios,
    prisma: {
      solicitudAutorizacion: {
        findUnique: async ({ where }: any) => solicitudes.find((s) => s.id === where.id) ?? null,
        findFirst: async ({ where }: any) => solicitudes.filter((s) => coincide(s, where)).at(-1) ?? null,
        findMany: async ({ where }: any) => solicitudes.filter((s) => coincide(s, where)),
        create: async ({ data }: any) => {
          const s = { id: `s${++n}`, creadaEn: new Date(), estado: 'pendiente', codigoHash: null, codigoExpira: null, resueltaPorId: null, resueltaEn: null, ...data };
          solicitudes.push(s);
          return s;
        },
        updateMany: async ({ where, data }: any) => {
          const filas = solicitudes.filter((s) => coincide(s, where));
          filas.forEach((s) => Object.assign(s, data));
          return { count: filas.length };
        },
      },
      usuario: {
        findMany: async ({ where }: any) =>
          usuarios.filter((u) => (where?.id?.in ? where.id.in.includes(u.id) : u.id !== where?.id?.not)),
      },
    },
  };
});
vi.mock('../prisma', () => ({ prisma: db.prisma }));
vi.mock('./push.service', () => ({ enviarPush: vi.fn(async () => {}) }));
vi.mock('./bitacora.service', () => ({ registrarEvento: vi.fn(async () => {}) }));

import {
  exigirAutorizacion,
  solicitar,
  aprobar,
  rechazar,
  generarCodigo,
  estadoParaSolicitante,
  AutorizacionNecesariaError,
  AutorizacionRechazadaError,
  SolicitudNoDisponibleError,
  type Accion,
} from './autorizacion';
import { enviarPush } from './push.service';
import { renglonesBajoCosto } from './ventas.service';

const admin = { id: 'admin', nombre: 'Dueño', rolBase: 'administrador', permisos: null };
const juan = { id: 'juan', nombre: 'Juan', rolBase: 'vendedor', permisos: { puedeAutorizar: false } };
const encargado = { id: 'ana', nombre: 'Ana', rolBase: 'vendedor', permisos: { puedeAutorizar: true } };

const venta: Accion = {
  tipo: 'venta_bajo_costo',
  exacta: { clienteId: 'c1', renglones: [{ varianteId: 'v1', cantidad: 12, precioUnitario: 180 }] },
  descripcion: 'Vender bajo costo a Taquería X',
};
const mismaVentaOtroPrecio: Accion = {
  ...venta,
  exacta: { clienteId: 'c1', renglones: [{ varianteId: 'v1', cantidad: 12, precioUnitario: 170 }] },
};

/** Juan intenta la accion sin permiso: el servidor crea la solicitud (como la ruta). */
async function juanPide(accion = venta, quien = juan) {
  await expect(exigirAutorizacion({ solicitante: quien }, accion)).rejects.toBeInstanceOf(AutorizacionNecesariaError);
  return solicitar(accion, quien);
}

beforeEach(() => {
  db.solicitudes.length = 0;
  vi.useRealTimers();
});

describe('quien puede autorizar no pide permiso', () => {
  it('el administrador y quien tiene puedeAutorizar quedan como autorizadores de lo suyo', async () => {
    expect(await exigirAutorizacion({ solicitante: admin }, venta)).toBe('admin');
    expect(await exigirAutorizacion({ solicitante: encargado }, venta)).toBe('ana');
    expect(db.solicitudes).toHaveLength(0);
  });
});

describe('aprobacion desde el celular', () => {
  it('Juan pide, avisa a quien aprueba, el dueño aprueba y la venta pasa una sola vez', async () => {
    const s = await juanPide();
    expect(enviarPush).toHaveBeenCalledWith('admin', expect.objectContaining({ body: expect.stringContaining('Juan') }));
    expect((await estadoParaSolicitante(s.id, juan))?.estado).toBe('pendiente');

    // Todavia no la aprueban: no pasa.
    await expect(exigirAutorizacion({ solicitante: juan, credencial: { solicitudId: s.id } }, venta)).rejects.toBeInstanceOf(
      AutorizacionNecesariaError
    );

    await aprobar(s.id, admin);
    expect((await estadoParaSolicitante(s.id, juan))?.resueltaPor).toBe('Dueño');
    expect(await exigirAutorizacion({ solicitante: juan, credencial: { solicitudId: s.id } }, venta)).toBe('admin');

    // La misma aprobacion no sirve dos veces.
    await expect(exigirAutorizacion({ solicitante: juan, credencial: { solicitudId: s.id } }, venta)).rejects.toThrow(/ya se usó/);
  });

  it('si cambia el precio, la aprobacion no vale y se pide otra', async () => {
    const s = await juanPide();
    await aprobar(s.id, admin);
    await expect(
      exigirAutorizacion({ solicitante: juan, credencial: { solicitudId: s.id } }, mismaVentaOtroPrecio)
    ).rejects.toThrow(/Cambió lo que se iba a hacer/);
  });

  it('otro vendedor no puede usar la aprobacion de Juan', async () => {
    const s = await juanPide();
    await aprobar(s.id, admin);
    const pedro = { ...juan, id: 'pedro' };
    await expect(exigirAutorizacion({ solicitante: pedro, credencial: { solicitudId: s.id } }, venta)).rejects.toBeInstanceOf(
      AutorizacionNecesariaError
    );
  });

  it('rechazada no pasa', async () => {
    const s = await juanPide();
    await rechazar(s.id, admin);
    await expect(exigirAutorizacion({ solicitante: juan, credencial: { solicitudId: s.id } }, venta)).rejects.toThrow(/Rechazaron/);
  });

  it('un vendedor sin permiso no puede aprobar', async () => {
    const s = await juanPide();
    await expect(aprobar(s.id, juan)).rejects.toBeInstanceOf(AutorizacionRechazadaError);
  });

  it('no se aprueba dos veces ni despues de caducar', async () => {
    const s = await juanPide();
    await aprobar(s.id, admin);
    await expect(aprobar(s.id, admin)).rejects.toBeInstanceOf(SolicitudNoDisponibleError);

    const otra = await juanPide(mismaVentaOtroPrecio);
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 11 * 60 * 1000);
    await expect(aprobar(otra.id, admin)).rejects.toBeInstanceOf(SolicitudNoDisponibleError);
  });

  it('una aprobacion que no se uso en 10 minutos caduca', async () => {
    const s = await juanPide();
    await aprobar(s.id, admin);
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 11 * 60 * 1000);
    await expect(exigirAutorizacion({ solicitante: juan, credencial: { solicitudId: s.id } }, venta)).rejects.toThrow(/caducó/);
  });

  it('si Juan reintenta lo mismo, no se crea otra solicitud', async () => {
    const a = await juanPide();
    const b = await juanPide();
    expect(b.id).toBe(a.id);
    expect(db.solicitudes).toHaveLength(1);
  });
});

describe('codigo de un solo uso', () => {
  it('sirve una vez, solo para esa solicitud', async () => {
    const s = await juanPide();
    const { codigo } = await generarCodigo(s.id, admin);
    expect(codigo).toMatch(/^\d{6}$/);
    expect(await exigirAutorizacion({ solicitante: juan, credencial: { solicitudId: s.id, codigo } }, venta)).toBe('admin');
    await expect(
      exigirAutorizacion({ solicitante: juan, credencial: { solicitudId: s.id, codigo } }, venta)
    ).rejects.toBeInstanceOf(AutorizacionRechazadaError);
  });

  it('no sirve para otra solicitud', async () => {
    const s1 = await juanPide();
    const s2 = await juanPide(mismaVentaOtroPrecio);
    const { codigo } = await generarCodigo(s1.id, admin);
    await expect(
      exigirAutorizacion({ solicitante: juan, credencial: { solicitudId: s2.id, codigo } }, mismaVentaOtroPrecio)
    ).rejects.toThrow(/no es válido/);
  });

  it('5 codigos equivocados bloquean, aunque despues teclee el bueno', async () => {
    // (otro id para no chocar con los demas casos: el bloqueo vive en memoria)
    const s = await juanPide(venta, { ...juan, id: 'juan-bloqueo' });
    const { codigo } = await generarCodigo(s.id, admin);
    const malo = codigo === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) {
      await expect(
        exigirAutorizacion({ solicitante: { ...juan, id: 'juan-bloqueo' }, credencial: { solicitudId: s.id, codigo: malo } }, venta)
      ).rejects.toBeInstanceOf(AutorizacionRechazadaError);
    }
    await expect(
      exigirAutorizacion({ solicitante: { ...juan, id: 'juan-bloqueo' }, credencial: { solicitudId: s.id, codigo } }, venta)
    ).rejects.toThrow(/Demasiados códigos/);
  });

  it('caduca a los 10 minutos', async () => {
    const s = await juanPide();
    const { codigo } = await generarCodigo(s.id, admin);
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 11 * 60 * 1000);
    await expect(
      exigirAutorizacion({ solicitante: juan, credencial: { solicitudId: s.id, codigo } }, venta)
    ).rejects.toThrow(/no es válido o ya caducó/);
  });
});

describe('renglonesBajoCosto', () => {
  const lotes = new Map([['v1', [{ costoUnitario: 200, cantidadDisponible: 10 }, { costoUnitario: 250, cantidadDisponible: 10 }]]]);
  it('el mismo producto en dos renglones gasta los lotes en orden', () => {
    // 10 kg a 220 salen del lote de 200 (bien); los siguientes 5 kg a 220 salen del de 250 (bajo costo).
    expect(
      renglonesBajoCosto(
        [
          { varianteId: 'v1', cantidad: 10, precioUnitario: 220 },
          { varianteId: 'v1', cantidad: 5, precioUnitario: 220 },
        ],
        lotes
      )
    ).toEqual([1]);
  });
  it('sin renglones bajo costo, nada que autorizar', () => {
    expect(renglonesBajoCosto([{ varianteId: 'v1', cantidad: 3, precioUnitario: 300 }], lotes)).toEqual([]);
  });
});
