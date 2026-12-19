import { prisma } from '../prisma';
import { exigirAutorizacion, type ContextoAutorizacion } from './autorizacion';
import { fechaLocalDesdeString } from '../utils/fecha';
import { redondearKg } from './kilos';

// A partir de cuantos dias en stock un lote se considera critico (viejo).
export const DIAS_CRITICO_ANTIGUEDAD = 15;

interface CrearAjusteInput {
  loteId: string;
  solicitadoPorId: string;
  autorizacion: ContextoAutorizacion;
  tipo: 'merma' | 'correccion_positiva' | 'correccion_negativa';
  cantidad: number; // siempre positivo, el "tipo" define si suma o resta
  motivo: string;
}

/**
 * Registra un ajuste manual de inventario. Necesita autorizacion
 * (services/autorizacion.ts) de un usuario real
 * con el switch puedeAutorizar (o rol administrador) -- antes este
 * servicio confiaba en que "ya se habia autorizado en otro lado", pero
 * no existia ningun lugar donde eso realmente se verificara.
 */

/**
 * Lista los lotes de una variante, mas reciente primero, para que el
 * usuario elija sobre cual lote especifico hacer el ajuste (la merma o
 * correccion siempre es sobre un lote concreto, con su propio costo).
 */
export async function lotesDeVariante(varianteId: string) {
  const lotes = await prisma.loteInventario.findMany({
    where: { varianteId, compra: { cancelada: false } },
    orderBy: { fechaIngreso: 'desc' },
    take: 20,
  });

  return lotes.map((l) => ({
    id: l.id,
    costoUnitario: Number(l.costoUnitario),
    cantidadInicial: Number(l.cantidadInicial),
    cantidadDisponible: Number(l.cantidadDisponible),
    fechaIngreso: l.fechaIngreso,
  }));
}

/** Detalle de un solo ajuste (merma/correccion), para abrirlo desde el reporte de movimientos. */
export async function obtenerAjustePorId(id: string) {
  const a = await prisma.ajusteInventario.findUniqueOrThrow({
    where: { id },
    include: {
      lote: { include: { variante: { include: { producto: true } } } },
      solicitadoPor: true,
      autorizadoPor: true,
    },
  });

  return {
    id: a.id,
    tipo: a.tipo as 'merma' | 'correccion_positiva' | 'correccion_negativa',
    fecha: a.fecha,
    producto: a.lote.variante.producto.nombre,
    marca: a.lote.variante.marca,
    cantidad: Number(a.cantidad),
    motivo: a.motivo,
    impactoUtilidad: Number(a.impactoUtilidad),
    solicitadoPor: a.solicitadoPor.nombre,
    autorizadoPor: a.autorizadoPor?.nombre ?? null,
  };
}

export class StockInsuficienteParaAjusteError extends Error {
  constructor(disponible: number, solicitado: number) {
    super(`No se puede dar de baja ${solicitado}kg: el lote solo tiene ${disponible}kg disponibles`);
  }
}

export async function crearAjusteInventario(input: CrearAjusteInput) {
  const lote = await prisma.loteInventario.findUnique({
    where: { id: input.loteId },
    include: { variante: { include: { producto: true } } },
  });
  const nombre = lote ? `${lote.variante.producto.nombre} ${lote.variante.marca}` : 'un lote';
  const QUE: Record<CrearAjusteInput['tipo'], string> = {
    merma: 'Merma',
    correccion_positiva: 'Ajuste a favor',
    correccion_negativa: 'Ajuste en contra',
  };
  const autorizadoPorId = await exigirAutorizacion(input.autorizacion, {
    tipo: 'ajuste_inventario',
    exacta: { loteId: input.loteId, tipo: input.tipo, cantidad: Number(input.cantidad), motivo: input.motivo },
    descripcion: `${QUE[input.tipo] ?? 'Ajuste'} de ${nombre}: ${Number(input.cantidad)} kg. Motivo: ${input.motivo}`,
    detalle: { costoLote: lote ? Number(lote.costoUnitario) : null },
  });

  return prisma.$transaction(async (tx) => {
    const lote = await tx.loteInventario.findUniqueOrThrow({
      where: { id: input.loteId },
    });

    const costo = Number(lote.costoUnitario);
    const esSalida = input.tipo === 'merma' || input.tipo === 'correccion_negativa';
    const disponible = Number(lote.cantidadDisponible);

    // No se puede dar de baja mas de lo que hay -- misma regla que en
    // ventas ("no se permite vender en negativo"), aqui aplicada a mermas
    // y correcciones negativas.
    if (esSalida && input.cantidad > disponible) {
      throw new StockInsuficienteParaAjusteError(disponible, input.cantidad);
    }

    const impactoUtilidad = esSalida ? -(input.cantidad * costo) : input.cantidad * costo;

    await tx.loteInventario.update({
      where: { id: input.loteId },
      data: {
        cantidadDisponible: esSalida
          ? { decrement: input.cantidad }
          : { increment: input.cantidad },
      },
    });

    return tx.ajusteInventario.create({
      data: {
        loteId: input.loteId,
        solicitadoPorId: input.solicitadoPorId,
        autorizadoPorId,
        tipo: input.tipo,
        cantidad: input.cantidad,
        motivo: input.motivo,
        impactoUtilidad,
      },
    });
  });
}

/** Reporte de entradas/salidas de inventario en un rango de fechas (agregado, usado por el corte del dia). */
export async function movimientosInventario(desde: Date, hasta: Date) {
  const [compras, ventas, ajustes] = await Promise.all([
    prisma.loteInventario.findMany({
      where: { fechaIngreso: { gte: desde, lte: hasta }, compra: { cancelada: false } },
      include: { variante: { include: { producto: true } } },
    }),
    prisma.ventaItem.findMany({
      where: { venta: { fecha: { gte: desde, lte: hasta }, cancelada: false } },
      include: { lote: { include: { variante: { include: { producto: true } } } } },
    }),
    prisma.ajusteInventario.findMany({
      where: { fecha: { gte: desde, lte: hasta } },
      include: { lote: { include: { variante: { include: { producto: true } } } } },
    }),
  ]);

  const entradasKg = compras.reduce((acc, l) => acc + Number(l.cantidadInicial), 0);
  const entradasValor = compras.reduce(
    (acc, l) => acc + Number(l.cantidadInicial) * Number(l.costoUnitario),
    0
  );
  const salidasKg = ventas.reduce((acc, v) => acc + Number(v.cantidad), 0);
  const salidasValor = ventas.reduce(
    (acc, v) => acc + Number(v.cantidad) * Number(v.costoUnitarioSnapshot),
    0
  );
  const mermaKg = ajustes
    .filter((a) => a.tipo === 'merma')
    .reduce((acc, a) => acc + Number(a.cantidad), 0);
  const mermaValor = ajustes
    .filter((a) => a.tipo === 'merma')
    .reduce((acc, a) => acc - Number(a.impactoUtilidad), 0);

  return {
    entradas: { kg: redondearKg(entradasKg), valor: entradasValor, movimientos: compras.length },
    salidas: { kg: redondearKg(salidasKg), valor: salidasValor, movimientos: ventas.length },
    merma: { kg: redondearKg(mermaKg), valor: mermaValor },
  };
}

interface FiltrosMovimientosDetalle {
  periodo?: string; // dia | semana | mes | anio | rango
  desde?: string;
  hasta?: string;
  productoId?: string;
}

// Semana calendario de lunes a domingo, "semanasAtras" semanas atras de
// la semana actual (0 = esta semana, 1 = semana pasada, 2 = hace 2
// semanas, etc.) -- no son "los ultimos 7 dias", son semanas calendario.
function calcularSemana(hoy: Date, semanasAtras: number) {
  const diaSemana = hoy.getDay(); // 0=domingo ... 6=sabado
  const diffLunes = diaSemana === 0 ? 6 : diaSemana - 1;
  const lunesEstaSemana = new Date(hoy);
  lunesEstaSemana.setDate(hoy.getDate() - diffLunes);
  const lunes = new Date(lunesEstaSemana);
  lunes.setDate(lunesEstaSemana.getDate() - semanasAtras * 7);
  lunes.setHours(0, 0, 0, 0);
  const domingo = new Date(lunes);
  domingo.setDate(lunes.getDate() + 6);
  domingo.setHours(23, 59, 59, 999);
  return { inicio: lunes, fin: domingo };
}

function obtenerRangoFechas(periodo: string, desde?: string, hasta?: string) {
  const hoy = new Date();
  const inicio = new Date(hoy);
  const fin = new Date(hoy);

  switch (periodo) {
    case 'todos':
      inicio.setFullYear(2000, 0, 1);
      inicio.setHours(0, 0, 0, 0);
      fin.setFullYear(2100, 0, 1);
      fin.setHours(23, 59, 59, 999);
      break;
    case 'dia':
      inicio.setHours(0, 0, 0, 0);
      fin.setHours(23, 59, 59, 999);
      break;
    case 'ayer': {
      const ayer = new Date(hoy);
      ayer.setDate(hoy.getDate() - 1);
      ayer.setHours(0, 0, 0, 0);
      const finAyer = new Date(ayer);
      finAyer.setHours(23, 59, 59, 999);
      inicio.setTime(ayer.getTime());
      fin.setTime(finAyer.getTime());
      break;
    }
    case 'antier': {
      const antier = new Date(hoy);
      antier.setDate(hoy.getDate() - 2);
      antier.setHours(0, 0, 0, 0);
      const finAntier = new Date(antier);
      finAntier.setHours(23, 59, 59, 999);
      inicio.setTime(antier.getTime());
      fin.setTime(finAntier.getTime());
      break;
    }
    case 'semana': {
      const r = calcularSemana(hoy, 0);
      inicio.setTime(r.inicio.getTime());
      fin.setTime(r.fin.getTime());
      break;
    }
    case 'semana_pasada': {
      const r = calcularSemana(hoy, 1);
      inicio.setTime(r.inicio.getTime());
      fin.setTime(r.fin.getTime());
      break;
    }
    case 'hace_2_semanas': {
      const r = calcularSemana(hoy, 2);
      inicio.setTime(r.inicio.getTime());
      fin.setTime(r.fin.getTime());
      break;
    }
    case 'hace_3_semanas': {
      const r = calcularSemana(hoy, 3);
      inicio.setTime(r.inicio.getTime());
      fin.setTime(r.fin.getTime());
      break;
    }
    case 'anio':
      inicio.setMonth(0, 1);
      inicio.setHours(0, 0, 0, 0);
      fin.setHours(23, 59, 59, 999);
      break;
    case 'rango': {
      if (desde) {
        const d = fechaLocalDesdeString(desde);
        d.setHours(0, 0, 0, 0);
        inicio.setTime(d.getTime());
      } else {
        inicio.setDate(1);
        inicio.setHours(0, 0, 0, 0);
      }
      if (hasta) {
        const h = fechaLocalDesdeString(hasta);
        h.setHours(23, 59, 59, 999);
        fin.setTime(h.getTime());
      } else {
        fin.setHours(23, 59, 59, 999);
      }
      break;
    }
    case 'mes':
    default:
      inicio.setDate(1);
      inicio.setHours(0, 0, 0, 0);
      fin.setHours(23, 59, 59, 999);
      break;
  }

  return { inicio, fin };
}

export interface MovimientoInventarioDetalle {
  tipo: 'entrada' | 'salida' | 'merma' | 'correccion_positiva' | 'correccion_negativa';
  id: string;
  fecha: Date;
  producto: string;
  marca: string;
  cantidad: number; // positivo = suma al inventario, negativo = resta
  valor: number;    // mismo signo que cantidad, a costo
  referencia: string;
  // Id de la compra/venta/ajuste de origen -- para poder abrir ese
  // movimiento en su propio detalle (CompraDetalleModal, VentaDetalleModal
  // o AjusteDetalleModal segun el tipo). Es distinto de "id" arriba (el id
  // del lote o del item de venta, unico por renglon) porque una sola
  // compra o venta puede generar varios de estos renglones.
  idReferencia: string;
}

/**
 * Reporte DETALLADO de movimientos de inventario: cada entrada (compra),
 * salida (venta), merma y correccion, uno por uno, con su producto,
 * cantidad, valor y referencia -- a diferencia de movimientosInventario()
 * que solo da totales agregados (usado por el corte del dia).
 */
export async function detalleMovimientosInventario(filtros: FiltrosMovimientosDetalle) {
  const { inicio: desde, fin: hasta } = obtenerRangoFechas(filtros.periodo || 'todos', filtros.desde, filtros.hasta);
  const { productoId } = filtros;

  const [compras, ventas, ajustes] = await Promise.all([
    prisma.loteInventario.findMany({
      where: {
        fechaIngreso: { gte: desde, lte: hasta },
        compra: { cancelada: false },
        ...(productoId ? { variante: { productoId } } : {}),
      },
      include: { variante: { include: { producto: true } }, compra: { include: { proveedor: true } } },
    }),
    prisma.ventaItem.findMany({
      where: {
        venta: { fecha: { gte: desde, lte: hasta }, cancelada: false },
        ...(productoId ? { lote: { variante: { productoId } } } : {}),
      },
      include: {
        lote: { include: { variante: { include: { producto: true } } } },
        venta: { include: { cliente: true } },
      },
    }),
    prisma.ajusteInventario.findMany({
      where: {
        fecha: { gte: desde, lte: hasta },
        ...(productoId ? { lote: { variante: { productoId } } } : {}),
      },
      include: { lote: { include: { variante: { include: { producto: true } } } } },
    }),
  ]);

  const movimientos: MovimientoInventarioDetalle[] = [
    ...compras.map((l) => ({
      tipo: 'entrada' as const,
      id: l.id,
      fecha: l.fechaIngreso,
      producto: l.variante.producto.nombre,
      marca: l.variante.marca,
      cantidad: Number(l.cantidadInicial),
      valor: Number(l.cantidadInicial) * Number(l.costoUnitario),
      referencia: `Compra a ${l.compra.proveedor.nombre}`,
      idReferencia: l.compraId,
    })),
    ...ventas.map((v) => ({
      tipo: 'salida' as const,
      id: v.id,
      fecha: v.venta.fecha,
      producto: v.lote.variante.producto.nombre,
      marca: v.lote.variante.marca,
      cantidad: -Number(v.cantidad),
      valor: -(Number(v.cantidad) * Number(v.costoUnitarioSnapshot)),
      referencia: `Venta #${v.venta.folio} - ${v.venta.cliente.nombre}`,
      idReferencia: v.ventaId,
    })),
    ...ajustes.map((a) => {
      const esSalida = a.tipo === 'merma' || a.tipo === 'correccion_negativa';
      return {
        tipo: a.tipo as 'merma' | 'correccion_positiva' | 'correccion_negativa',
        id: a.id,
        fecha: a.fecha,
        producto: a.lote.variante.producto.nombre,
        marca: a.lote.variante.marca,
        cantidad: (esSalida ? -1 : 1) * Number(a.cantidad),
        valor: Number(a.impactoUtilidad),
        referencia: a.motivo,
        idReferencia: a.id,
      };
    }),
  ].sort((a, b) => new Date(b.fecha).getTime() - new Date(a.fecha).getTime());

  const resumen = {
    entradasKg: redondearKg(movimientos.filter((m) => m.tipo === 'entrada').reduce((acc, m) => acc + m.cantidad, 0)),
    entradasValor: movimientos.filter((m) => m.tipo === 'entrada').reduce((acc, m) => acc + m.valor, 0),
    salidasKg: redondearKg(-movimientos.filter((m) => m.tipo === 'salida').reduce((acc, m) => acc + m.cantidad, 0)),
    salidasValor: -movimientos.filter((m) => m.tipo === 'salida').reduce((acc, m) => acc + m.valor, 0),
    mermaKg: redondearKg(-movimientos.filter((m) => m.tipo === 'merma').reduce((acc, m) => acc + m.cantidad, 0)),
    mermaValor: -movimientos.filter((m) => m.tipo === 'merma').reduce((acc, m) => acc + m.valor, 0),
    correccionNetaKg: redondearKg(
      movimientos
        .filter((m) => m.tipo === 'correccion_positiva' || m.tipo === 'correccion_negativa')
        .reduce((acc, m) => acc + m.cantidad, 0)
    ),
    correccionNetaValor: movimientos
      .filter((m) => m.tipo === 'correccion_positiva' || m.tipo === 'correccion_negativa')
      .reduce((acc, m) => acc + m.valor, 0),
  };

  return { resumen, movimientos };
}

export interface LoteAntiguo {
  id: string;
  producto: string;
  marca: string;
  proveedor: string;
  cantidadDisponible: number;
  costoUnitario: number;
  valorEnStock: number;
  fechaIngreso: Date;
  diasEnStock: number;
  critico: boolean;
}

/**
 * Reporte de antiguedad de stock: todos los lotes que todavia tienen
 * cantidad disponible, ordenados del mas viejo al mas nuevo, marcando
 * "critico" a los que llevan mas de DIAS_CRITICO_ANTIGUEDAD dias sin
 * venderse -- mercancia que se queda parada es la que se echa a perder o
 * pierde valor primero.
 */
export async function reporteAntiguedadStock(): Promise<LoteAntiguo[]> {
  const lotes = await prisma.loteInventario.findMany({
    where: { cantidadDisponible: { gt: 0 }, compra: { cancelada: false } },
    include: { variante: { include: { producto: true } }, compra: { include: { proveedor: true } } },
    orderBy: { fechaIngreso: 'asc' },
  });

  const ahora = Date.now();
  const unDiaMs = 1000 * 60 * 60 * 24;

  return lotes.map((l) => {
    const diasEnStock = Math.floor((ahora - l.fechaIngreso.getTime()) / unDiaMs);
    const cantidadDisponible = Number(l.cantidadDisponible);
    const costoUnitario = Number(l.costoUnitario);
    return {
      id: l.id,
      producto: l.variante.producto.nombre,
      marca: l.variante.marca,
      proveedor: l.compra.proveedor.nombre,
      cantidadDisponible,
      costoUnitario,
      valorEnStock: cantidadDisponible * costoUnitario,
      fechaIngreso: l.fechaIngreso,
      diasEnStock,
      critico: diasEnStock > DIAS_CRITICO_ANTIGUEDAD,
    };
  });
}

// ---------- INVENTARIO CRITICO (ficha de inicio) ----------

const UMBRAL_AGOTADO_KG = 0.0005;
const DIAS_VENTAS_CRITICO = 30;

export type MotivoCritico = 'bajo_minimo' | 'agotado_con_ventas';

export interface InventarioCriticoItem {
  varianteId: string;
  producto: string;
  marca: string;
  stockDisponible: number;
  stockMinimo: number;
  agotado: boolean;
  motivo: MotivoCritico;
}

/** Regla pura: devuelve el motivo si la variante es critica, o null si no. */
export function esCritico(d: {
  stockDisponible: number;
  stockMinimo: number;
  vendidoUltimos30: boolean;
}): MotivoCritico | null {
  if (d.stockMinimo > 0 && d.stockDisponible <= d.stockMinimo) return 'bajo_minimo';
  if (d.stockDisponible <= UMBRAL_AGOTADO_KG && d.vendidoUltimos30) return 'agotado_con_ventas';
  return null;
}

/** Primero los agotados, luego existencia/minimo ascendente; desempate por nombre. */
export function ordenarCriticos(items: InventarioCriticoItem[]): InventarioCriticoItem[] {
  const razon = (i: InventarioCriticoItem) => (i.stockMinimo > 0 ? i.stockDisponible / i.stockMinimo : Infinity);
  return [...items].sort((a, b) => {
    if (a.agotado !== b.agotado) return a.agotado ? -1 : 1;
    if (!a.agotado) {
      const d = razon(a) - razon(b);
      if (d !== 0) return d;
    }
    return (
      a.producto.localeCompare(b.producto, 'es') || a.marca.localeCompare(b.marca, 'es')
    );
  });
}

/** Variantes activas con existencia en o bajo el minimo, o agotadas con ventas recientes. */
export async function inventarioCritico(): Promise<InventarioCriticoItem[]> {
  const desde = new Date(Date.now() - DIAS_VENTAS_CRITICO * 24 * 60 * 60 * 1000);

  const [variantes, existencias, vendidas] = await Promise.all([
    prisma.variante.findMany({
      where: { activo: true },
      select: { id: true, marca: true, stockMinimo: true, producto: { select: { nombre: true } } },
    }),
    prisma.loteInventario.groupBy({ by: ['varianteId'], _sum: { cantidadDisponible: true } }),
    prisma.$queryRaw<{ varianteId: string }[]>`
      SELECT DISTINCT l."varianteId"
      FROM "VentaItem" vi
      JOIN "Venta" v ON v."id" = vi."ventaId"
      JOIN "LoteInventario" l ON l."id" = vi."loteId"
      WHERE v."cancelada" = false AND v."fecha" >= ${desde}`,
  ]);

  const stock = new Map(existencias.map((e) => [e.varianteId, Number(e._sum.cantidadDisponible ?? 0)]));
  const vendidos = new Set(vendidas.map((v) => v.varianteId));

  const criticos: InventarioCriticoItem[] = [];
  for (const v of variantes) {
    const stockDisponible = redondearKg(stock.get(v.id) ?? 0);
    const stockMinimo = redondearKg(Number(v.stockMinimo));
    const motivo = esCritico({ stockDisponible, stockMinimo, vendidoUltimos30: vendidos.has(v.id) });
    if (!motivo) continue;
    criticos.push({
      varianteId: v.id,
      producto: v.producto.nombre,
      marca: v.marca,
      stockDisponible,
      stockMinimo,
      agotado: stockDisponible <= UMBRAL_AGOTADO_KG,
      motivo,
    });
  }
  return ordenarCriticos(criticos);
}
