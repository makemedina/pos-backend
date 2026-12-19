import { Prisma } from '@prisma/client';
import { prisma } from '../prisma';
import { redondearCentavos } from '../utils/dinero';
import { ZONA_HORARIA } from '../utils/fecha';
import { redondearKg } from './kilos';
import { crearVentaEnTx } from './ventas.service';

// CrearVentaInput no se exporta de ventas.service; se toma de la firma.
type DatosVenta = Parameters<typeof crearVentaEnTx>[1];

export const UNIDADES_PEDIDO = ['caja', 'pieza', 'kg'] as const;
type UnidadPedido = (typeof UNIDADES_PEDIDO)[number];

export class PedidoInvalidoError extends Error {}

export class PedidoNoEncontradoError extends Error {
  constructor() {
    super('Pedido no encontrado');
  }
}

export class PedidoYaResueltoError extends Error {
  constructor(estado: string) {
    super(`Este pedido ya no esta pendiente (estado actual: ${estado})`);
  }
}

const UN_DIA_MS = 24 * 60 * 60 * 1000;

// ---------- Logica pura (sin base) ----------

/**
 * 'YYYY-MM-DD' -> medianoche UTC de ese dia, igual que Pendiente.fecha, para
 * que no dependa de la zona del servidor. Rechaza fechas que no existen.
 */
export function parsearFechaEntrega(valor: unknown): Date {
  const m = typeof valor === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor) : null;
  if (!m) throw new PedidoInvalidoError('La fecha de entrega debe tener formato AAAA-MM-DD.');
  const [anio, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const fecha = new Date(Date.UTC(anio, mes - 1, dia));
  if (fecha.getUTCFullYear() !== anio || fecha.getUTCMonth() !== mes - 1 || fecha.getUTCDate() !== dia) {
    throw new PedidoInvalidoError('La fecha de entrega no existe.');
  }
  return fecha;
}

/** Hoy como 'YYYY-MM-DD' en la zona de la sucursal (Railway corre en UTC). */
export function hoyEnLaSucursal(ahora: Date = new Date()): string {
  // en-CA da el formato YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', { timeZone: ZONA_HORARIA }).format(ahora);
}

export interface RenglonPedidoNormalizado {
  varianteId: string;
  cantidad: number;
  unidad: UnidadPedido;
  precioUnitario: number;
  pesoReal: number | null;
  proveedorId: string | null;
  nota: string | null;
}

/** Valida y normaliza los renglones recibidos (kg a 3 decimales, precio a centavos). */
export function normalizarRenglones(items: unknown): RenglonPedidoNormalizado[] {
  if (!Array.isArray(items) || items.length === 0) {
    throw new PedidoInvalidoError('El pedido necesita al menos un producto.');
  }
  return items.map((crudo, idx) => {
    const n = idx + 1;
    const i = (crudo ?? {}) as Record<string, unknown>;
    if (typeof i.varianteId !== 'string' || !i.varianteId) {
      throw new PedidoInvalidoError(`Renglon ${n}: falta el producto.`);
    }
    if (!UNIDADES_PEDIDO.includes(i.unidad as UnidadPedido)) {
      throw new PedidoInvalidoError(`Renglon ${n}: la unidad debe ser caja, pieza o kg.`);
    }
    const cantidad = redondearKg(Number(i.cantidad));
    if (i.cantidad == null || i.cantidad === '' || !Number.isFinite(cantidad) || cantidad <= 0) {
      throw new PedidoInvalidoError(`Renglon ${n}: la cantidad debe ser mayor a cero.`);
    }
    const precioCrudo = Number(i.precioUnitario);
    if (i.precioUnitario == null || i.precioUnitario === '' || !Number.isFinite(precioCrudo) || precioCrudo < 0) {
      throw new PedidoInvalidoError(`Renglon ${n}: el precio debe ser cero o mayor.`);
    }
    let pesoReal: number | null = null;
    if (i.pesoReal != null && i.pesoReal !== '') {
      pesoReal = redondearKg(Number(i.pesoReal));
      if (!Number.isFinite(pesoReal) || pesoReal <= 0) {
        throw new PedidoInvalidoError(`Renglon ${n}: el peso real debe ser mayor a cero.`);
      }
    }
    let proveedorId: string | null = null;
    if (i.proveedorId != null && i.proveedorId !== '') {
      if (typeof i.proveedorId !== 'string') {
        throw new PedidoInvalidoError(`Renglon ${n}: proveedor invalido.`);
      }
      proveedorId = i.proveedorId;
    }
    let nota: string | null = null;
    if (i.nota != null) {
      if (typeof i.nota !== 'string') {
        throw new PedidoInvalidoError(`Renglon ${n}: la nota es invalida.`);
      }
      nota = i.nota.trim() || null;
      if (nota && nota.length > 200) {
        throw new PedidoInvalidoError(`Renglon ${n}: la nota es muy larga (maximo 200 caracteres).`);
      }
    }
    return {
      varianteId: i.varianteId,
      cantidad,
      unidad: i.unidad as UnidadPedido,
      precioUnitario: redondearCentavos(precioCrudo),
      pesoReal,
      proveedorId,
      nota,
    };
  });
}

/** Suma de peso real x precio de los renglones ya pesados, y si todos lo estan. */
export function totalesDePedido(items: { pesoReal: number | null; precioUnitario: number }[]) {
  let total = 0;
  for (const i of items) {
    if (i.pesoReal != null && i.pesoReal > 0) {
      total = redondearCentavos(total + redondearCentavos(i.pesoReal * i.precioUnitario));
    }
  }
  return {
    totalEstimado: total,
    pesosCompletos: items.length > 0 && items.every((i) => i.pesoReal != null && i.pesoReal > 0),
  };
}

// ---------- Base de datos ----------

const INCLUIR = {
  cliente: true,
  vendedor: true,
  items: {
    orderBy: { orden: 'asc' },
    include: { variante: { include: { producto: true } }, proveedor: true },
  },
} satisfies Prisma.PedidoInclude;

type PedidoCompleto = Prisma.PedidoGetPayload<{ include: typeof INCLUIR }>;

// Los Decimal se pasan a number (el frontend los espera asi, igual que cotizaciones).
// proveedorId/proveedorNombre son internos: el frontend no los manda a la nota.
function mapearPedido(p: PedidoCompleto) {
  const items = p.items.map((i) => ({
    id: i.id,
    varianteId: i.varianteId,
    producto: i.variante.producto.nombre,
    marca: i.variante.marca,
    cantidad: Number(i.cantidad),
    unidad: i.unidad,
    pesoReal: i.pesoReal == null ? null : Number(i.pesoReal),
    precioUnitario: Number(i.precioUnitario),
    proveedorId: i.proveedorId,
    proveedorNombre: i.proveedor?.nombre ?? null,
    nota: i.nota,
    orden: i.orden,
  }));
  return {
    id: p.id,
    folio: p.folio,
    fechaEntrega: p.fechaEntrega,
    estado: p.estado,
    notas: p.notas,
    ventaId: p.ventaId,
    cliente: { id: p.cliente.id, nombre: p.cliente.nombre, telefono: p.cliente.telefono },
    vendedor: { id: p.vendedor.id, nombre: p.vendedor.nombre },
    items,
    ...totalesDePedido(items),
  };
}

/** Confirma que cliente, productos y proveedores existen (400 si no). */
async function validarReferencias(clienteId: string | undefined, renglones: RenglonPedidoNormalizado[] | undefined) {
  if (clienteId !== undefined) {
    const cliente = await prisma.cliente.findUnique({ where: { id: clienteId }, select: { id: true } });
    if (!cliente) throw new PedidoInvalidoError('El cliente no existe.');
  }
  if (renglones) {
    const varianteIds = [...new Set(renglones.map((r) => r.varianteId))];
    const variantes = await prisma.variante.count({ where: { id: { in: varianteIds } } });
    if (variantes !== varianteIds.length) throw new PedidoInvalidoError('Algun producto del pedido no existe.');
    const proveedorIds = [...new Set(renglones.map((r) => r.proveedorId).filter((x): x is string => !!x))];
    if (proveedorIds.length > 0) {
      const proveedores = await prisma.proveedor.count({ where: { id: { in: proveedorIds } } });
      if (proveedores !== proveedorIds.length) throw new PedidoInvalidoError('Algun proveedor del pedido no existe.');
    }
  }
}

function datosRenglones(renglones: RenglonPedidoNormalizado[]) {
  return renglones.map((r, orden) => ({
    varianteId: r.varianteId,
    cantidad: r.cantidad,
    unidad: r.unidad,
    pesoReal: r.pesoReal,
    precioUnitario: r.precioUnitario,
    proveedorId: r.proveedorId,
    nota: r.nota,
    orden,
  }));
}

interface DatosPedido {
  clienteId?: string;
  fechaEntrega?: string;
  notas?: string | null;
  items?: unknown;
}

export async function crearPedido(datos: DatosPedido, vendedorId: string) {
  if (typeof datos.clienteId !== 'string' || !datos.clienteId) {
    throw new PedidoInvalidoError('Falta el cliente.');
  }
  const fechaEntrega = parsearFechaEntrega(datos.fechaEntrega);
  const renglones = normalizarRenglones(datos.items);
  await validarReferencias(datos.clienteId, renglones);

  const pedido = await prisma.pedido.create({
    data: {
      clienteId: datos.clienteId,
      vendedorId,
      fechaEntrega,
      notas: datos.notas?.toString().trim() || null,
      items: { create: datosRenglones(renglones) },
    },
    include: INCLUIR,
  });
  return mapearPedido(pedido);
}

export async function obtenerPedido(id: string) {
  const pedido = await prisma.pedido.findUnique({ where: { id }, include: INCLUIR });
  if (!pedido) throw new PedidoNoEncontradoError();
  return mapearPedido(pedido);
}

/**
 * Sin filtros = hoy. Con fecha: los de ese dia (todos los estados) y, si esa
 * fecha es hoy, tambien los pendientes que se quedaron atrasados.
 * Con estado: todos los de ese estado, por fecha de entrega.
 */
export async function listarPedidos(filtros: { fecha?: string; estado?: string }) {
  const hoy = hoyEnLaSucursal();
  let where: Prisma.PedidoWhereInput;
  if (filtros.estado && !filtros.fecha) {
    if (!['pendiente', 'convertido', 'cancelado'].includes(filtros.estado)) {
      throw new PedidoInvalidoError('Estado de pedido invalido.');
    }
    where = { estado: filtros.estado };
  } else {
    const fechaStr = filtros.fecha || hoy;
    const inicio = parsearFechaEntrega(fechaStr);
    const delDia: Prisma.PedidoWhereInput = {
      fechaEntrega: { gte: inicio, lt: new Date(inicio.getTime() + UN_DIA_MS) },
    };
    where =
      fechaStr === hoy
        ? { OR: [delDia, { estado: 'pendiente', fechaEntrega: { lt: inicio } }] }
        : delDia;
  }
  const pedidos = await prisma.pedido.findMany({
    where,
    include: INCLUIR,
    orderBy: [{ fechaEntrega: 'asc' }, { folio: 'asc' }],
  });
  return pedidos.map(mapearPedido);
}

/** Bloquea la fila para que convertir/cancelar/editar al mismo tiempo no se pisen. */
async function bloquearPendiente(tx: Prisma.TransactionClient, id: string) {
  const filas = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Pedido" WHERE id = ${id} FOR UPDATE`;
  if (filas.length === 0) throw new PedidoNoEncontradoError();
  const actual = await tx.pedido.findUniqueOrThrow({ where: { id }, select: { estado: true } });
  if (actual.estado !== 'pendiente') throw new PedidoYaResueltoError(actual.estado);
}

/** Reemplaza campos y renglones (borra y recrea) mientras siga pendiente. */
export async function actualizarPedido(id: string, datos: DatosPedido) {
  const renglones = datos.items !== undefined ? normalizarRenglones(datos.items) : undefined;
  const fechaEntrega = datos.fechaEntrega !== undefined ? parsearFechaEntrega(datos.fechaEntrega) : undefined;
  if (datos.clienteId !== undefined && (typeof datos.clienteId !== 'string' || !datos.clienteId)) {
    throw new PedidoInvalidoError('Falta el cliente.');
  }
  await validarReferencias(datos.clienteId, renglones);

  await prisma.$transaction(async (tx) => {
    await bloquearPendiente(tx, id);
    if (renglones) await tx.pedidoItem.deleteMany({ where: { pedidoId: id } });
    await tx.pedido.update({
      where: { id },
      data: {
        ...(datos.clienteId !== undefined && { clienteId: datos.clienteId }),
        ...(fechaEntrega && { fechaEntrega }),
        ...(datos.notas !== undefined && { notas: datos.notas?.toString().trim() || null }),
        ...(renglones && { items: { create: datosRenglones(renglones) } }),
      },
    });
  });
  return obtenerPedido(id);
}

/**
 * Convierte el pedido en una Venta normal con los renglones que manda el
 * carrito (pueden traer ajustes de ultimo momento). Marcar el pedido y crear
 * la venta van en la misma transaccion: si la venta falla (stock, autorizacion)
 * el pedido se queda pendiente, y una doble conversion se rechaza.
 */
export async function convertirPedido(id: string, datosVenta: DatosVenta) {
  const resultado = await prisma.$transaction(async (tx) => {
    await bloquearPendiente(tx, id);
    const venta = await crearVentaEnTx(tx, datosVenta);
    await tx.pedido.update({ where: { id }, data: { estado: 'convertido', ventaId: venta.venta.id } });
    return venta;
  });
  return { ...resultado, pedido: await obtenerPedido(id) };
}

/** Un pedido nunca toco inventario ni saldos: cancelar solo cambia el estado. */
export async function cancelarPedido(id: string, usuarioId: string) {
  await prisma.$transaction(async (tx) => {
    await bloquearPendiente(tx, id);
    await tx.pedido.update({
      where: { id },
      data: { estado: 'cancelado', canceladoEn: new Date(), canceladoPorId: usuarioId },
    });
  });
  return obtenerPedido(id);
}

/**
 * Catalogo completo para armar pedidos: incluye variantes sin existencia
 * (se pediran a un proveedor). Sin ningun costo.
 */
export async function catalogoParaPedidos() {
  const variantes = await prisma.variante.findMany({
    where: { activo: true },
    include: {
      producto: { include: { categoria: true } },
      lotes: { select: { cantidadDisponible: true } },
    },
    orderBy: [{ producto: { nombre: 'asc' } }, { marca: 'asc' }],
  });
  return variantes.map((v) => ({
    id: v.id,
    producto: v.producto.nombre,
    marca: v.marca,
    categoria: v.producto.categoria?.nombre ?? null,
    precioVenta: Number(v.precioVenta),
    stockDisponible: redondearKg(v.lotes.reduce((suma, l) => suma + Number(l.cantidadDisponible), 0)),
  }));
}
