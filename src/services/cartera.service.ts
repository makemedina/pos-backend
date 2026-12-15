import { randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../prisma';
import { verificarAutorizadorPorTelefono } from './auth.service';
import { consumirSaldoAFavor, restaurarSaldoAFavor } from './saldoAFavor.service';
import { redondearCentavos } from '../utils/dinero';
import { subirImagenR2, descargarImagenR2 } from './imagenesR2.service';

const PREFIJO_COMPROBANTES_PAGO = 'comprobantes-pagos/';

export async function subirFotoComprobantePago(buffer: Buffer, contentType: string): Promise<string> {
  return subirImagenR2(buffer, contentType, PREFIJO_COMPROBANTES_PAGO);
}

export async function descargarFotoComprobantePago(key: string) {
  return descargarImagenR2(key);
}

/**
 * Pagos por transferencia (vigentes, sin foto) a los que se les puede
 * pegar un comprobante: los de una nota, o un pago y los demas de su
 * mismo grupo (un pago repartido entre varias notas comparte la foto).
 * Nunca se reemplaza una foto que ya estaba.
 */
export async function pagosSinComprobante(destino: { ventaId: string } | { pagoId: string }) {
  const base = { metodoPago: 'transferencia', cancelado: false, fotoComprobanteKey: null, venta: { cancelada: false } };
  if ('ventaId' in destino) {
    return prisma.pagoVenta.findMany({ where: { ...base, ventaId: destino.ventaId }, select: { id: true } });
  }
  const pago = await prisma.pagoVenta.findUniqueOrThrow({ where: { id: destino.pagoId } });
  return prisma.pagoVenta.findMany({
    where: { ...base, ...(pago.grupoPagoId ? { OR: [{ id: pago.id }, { grupoPagoId: pago.grupoPagoId }] } : { id: pago.id }) },
    select: { id: true },
  });
}

export async function obtenerVendedorDeVenta(ventaId: string) {
  return prisma.venta.findUnique({ where: { id: ventaId }, select: { vendedorId: true } });
}

/** Pega la foto (ya subida) a esos pagos, solo si siguen sin foto. */
export async function adjuntarComprobanteAPagos(pagoIds: string[], fotoComprobanteKey: string) {
  const r = await prisma.pagoVenta.updateMany({
    where: { id: { in: pagoIds }, fotoComprobanteKey: null },
    data: { fotoComprobanteKey },
  });
  return r.count;
}

export class MontoPagoInvalidoError extends Error {}

export class ComprobantePagoRequeridoError extends Error {
  constructor() {
    super('Los abonos por transferencia necesitan la foto del comprobante.');
  }
}

export class PagoYaCanceladoError extends Error {
  constructor() {
    super('Este pago ya estaba cancelado.');
  }
}

export class AutorizacionCancelacionPagoInvalidaError extends Error {
  constructor() {
    super('Cancelar un pago de un dia anterior necesita autorizacion por telefono y PIN.');
  }
}

function esMismoDia(fecha: Date, referencia: Date) {
  return (
    fecha.getFullYear() === referencia.getFullYear() &&
    fecha.getMonth() === referencia.getMonth() &&
    fecha.getDate() === referencia.getDate()
  );
}

// Una nota cuenta para Cartera si es a credito, O si es de contado pero
// el cliente pago de mas y quedo con saldo a favor (saldoPendiente
// negativo) -- ese excedente tambien debe verse y restarse del resto de
// su cartera, aunque la venta en si nunca fue "a credito".
const NOTA_RELEVANTE_PARA_CARTERA = { OR: [{ esCredito: true }, { saldoPendiente: { lt: 0 } }] };

/**
 * Cartera vencida: notas a credito con saldo que ya se dan por dificiles
 * de cobrar. Se siguen cobrando (desde "Cartera vencida") y siguen
 * contando en el saldo del cliente y en la balanza del corte, pero salen
 * de Cartera y de Notas antiguas. Una nota es vencida si:
 *  - tiene mas de DIAS_CARTERA_VENCIDA dias, o
 *  - no tiene productos: es la carga del saldo heredado de antes del
 *    sistema (ver cargarSaldosIniciales), que por decision del negocio
 *    se toma como vencida aunque su fecha sea reciente.
 * El saldoInicial viejo del cliente (mecanismo anterior) tambien cuenta
 * como vencido.
 */
export const DIAS_CARTERA_VENCIDA = 365;

function fechaCorteVencida() {
  return new Date(Date.now() - DIAS_CARTERA_VENCIDA * 24 * 60 * 60 * 1000);
}

export function whereNotaVencida(): Prisma.VentaWhereInput {
  return {
    cancelada: false,
    esCredito: true,
    saldoPendiente: { gt: 0 },
    fueraDeVencida: false,
    OR: [{ fecha: { lt: fechaCorteVencida() } }, { items: { none: {} } }],
  };
}

/** Si la nota caeria en cartera vencida por su fecha o por ser saldo heredado (sin ver si se saco a mano). */
function calificaComoVencida(n: { esCredito: boolean; saldoPendiente: unknown; fecha: Date; cantidadItems: number }) {
  return n.esCredito && Number(n.saldoPendiente) > 0 && (n.fecha < fechaCorteVencida() || n.cantidadItems === 0);
}

export function esNotaVencida(n: { esCredito: boolean; saldoPendiente: unknown; fecha: Date; cantidadItems: number; fueraDeVencida: boolean }) {
  return !n.fueraDeVencida && calificaComoVencida(n);
}

/**
 * Saca una nota de cartera vencida a mano (vencida=false) o la regresa
 * (vencida=true). Solo aplica a notas que calificarian como vencidas.
 */
export async function cambiarNotaVencida(ventaId: string, vencida: boolean) {
  const nota = await prisma.venta.findUnique({
    where: { id: ventaId },
    include: { _count: { select: { items: true } } },
  });
  if (!nota || nota.cancelada) throw new Error('NOTA_NO_ENCONTRADA');
  const datos = { esCredito: nota.esCredito, saldoPendiente: nota.saldoPendiente, fecha: nota.fecha, cantidadItems: nota._count.items };
  if (!calificaComoVencida(datos)) throw new Error('NOTA_NO_VENCIDA');
  await prisma.venta.update({ where: { id: ventaId }, data: { fueraDeVencida: !vencida } });
  return { id: ventaId, vencida };
}

/** Total de cartera vencida (notas vencidas + saldoInicial viejo). */
export async function totalCarteraVencida() {
  const [notas, iniciales] = await Promise.all([
    prisma.venta.aggregate({ where: whereNotaVencida(), _sum: { saldoPendiente: true } }),
    prisma.cliente.aggregate({ where: { saldoInicial: { gt: 0 } }, _sum: { saldoInicial: true } }),
  ]);
  return redondearCentavos(Number(notas._sum.saldoPendiente ?? 0) + Number(iniciales._sum.saldoInicial ?? 0));
}

/** Nivel 1 de Cartera vencida: un renglon por cliente con notas vencidas. */
export async function resumenCarteraVencida() {
  const clientes = await prisma.cliente.findMany({
    where: { OR: [{ ventas: { some: whereNotaVencida() } }, { saldoInicial: { gt: 0 } }] },
    include: { ventas: { where: whereNotaVencida(), select: { saldoPendiente: true } } },
    orderBy: { nombre: 'asc' },
  });

  return clientes
    .map((c) => ({
      id: c.id,
      nombre: c.nombre,
      telefono: c.telefono,
      saldoInicial: Number(c.saldoInicial),
      saldoTotal: redondearCentavos(c.ventas.reduce((acc, v) => acc + Number(v.saldoPendiente), 0) + Number(c.saldoInicial)),
      notasConSaldo: c.ventas.length,
    }))
    .sort((a, b) => b.saldoTotal - a.saldoTotal);
}

/**
 * Nivel 1 de Cartera: un renglon por cada cliente que alguna vez tuvo una
 * venta a credito (o quedo con saldo a favor de una venta de contado),
 * con su saldo total. El total general de cartera se calcula en el
 * frontend sumando estos saldoTotal.
 */
export async function resumenCarteraClientes() {
  // Sin la cartera vencida (ni el saldoInicial viejo): esa se ve aparte.
  const notaVigente: Prisma.VentaWhereInput = { cancelada: false, ...NOTA_RELEVANTE_PARA_CARTERA, NOT: whereNotaVencida() };
  const clientes = await prisma.cliente.findMany({
    where: { ventas: { some: notaVigente } },
    include: {
      ventas: { where: notaVigente, select: { saldoPendiente: true } },
    },
    orderBy: { nombre: 'asc' },
  });

  return clientes
    .map((c) => ({
      id: c.id,
      nombre: c.nombre,
      telefono: c.telefono,
      saldoInicial: 0,
      saldoTotal: redondearCentavos(c.ventas.reduce((acc, v) => acc + Number(v.saldoPendiente), 0)),
      notasConSaldo: c.ventas.filter((v) => Number(v.saldoPendiente) > 0).length,
    }))
    .sort((a, b) => b.saldoTotal - a.saldoTotal);
}

const DIAS_ANTIGUEDAD_NOTA = 7;

/**
 * Notas a credito con saldo pendiente que llevan mas de una semana sin
 * liquidarse -- para avisar apenas se entra, igual que "clientes en
 * riesgo" o "lotes con antiguedad", en vez de descubrirlas hasta que ya
 * llevan mucho tiempo sin cobrarse.
 */
export async function notasAntiguas() {
  const ventas = await prisma.venta.findMany({
    // Las vencidas (+1 año o saldo heredado) ya estan en Cartera vencida.
    where: { cancelada: false, esCredito: true, saldoPendiente: { gt: 0 }, NOT: whereNotaVencida() },
    include: { cliente: { select: { id: true, nombre: true, telefono: true } } },
    orderBy: { fecha: 'asc' },
  });

  const ahora = Date.now();
  const unDiaMs = 1000 * 60 * 60 * 24;

  return ventas
    .map((v) => ({
      id: v.id,
      folio: v.folio,
      clienteId: v.cliente.id,
      clienteNombre: v.cliente.nombre,
      clienteTelefono: v.cliente.telefono,
      saldoPendiente: Number(v.saldoPendiente),
      fecha: v.fecha,
      diasAntiguedad: Math.floor((ahora - v.fecha.getTime()) / unDiaMs),
    }))
    .filter((n) => n.diasAntiguedad >= DIAS_ANTIGUEDAD_NOTA);
}

/**
 * Nivel 2 de Cartera: las notas (ventas a credito) de un cliente en
 * particular. Por default solo las que tienen saldo pendiente; con
 * incluirPagadas=true se agregan tambien las que ya se liquidaron.
 */
export async function notasClienteCredito(clienteId: string, incluirPagadas: boolean) {
  const notas = await prisma.venta.findMany({
    where: {
      clienteId,
      cancelada: false,
      ...NOTA_RELEVANTE_PARA_CARTERA,
      // "not: 0" en vez de "gt: 0" porque un saldo negativo (a favor del
      // cliente por una venta de contado pagada de mas) tambien cuenta
      // como "con saldo pendiente de mostrar", no solo lo que debe.
      ...(incluirPagadas ? {} : { saldoPendiente: { not: 0 } }),
    },
    include: { _count: { select: { items: true } } },
    orderBy: { fecha: 'desc' },
  });

  return notas.map((n) => ({
    id: n.id,
    folio: n.folio,
    fecha: n.fecha,
    total: Number(n.total),
    saldoPendiente: Number(n.saldoPendiente),
    estadoPago: n.estadoPago,
    // Cartera vencida (ver whereNotaVencida): el frontend la separa.
    vencida: esNotaVencida({ esCredito: n.esCredito, saldoPendiente: n.saldoPendiente, fecha: n.fecha, cantidadItems: n._count.items, fueraDeVencida: n.fueraDeVencida }),
    // Calificaria como vencida pero se saco a mano: se puede regresar.
    sacadaDeVencida: n.fueraDeVencida && calificaComoVencida({ esCredito: n.esCredito, saldoPendiente: n.saldoPendiente, fecha: n.fecha, cantidadItems: n._count.items }),
  }));
}

/** Nivel 3 de Cartera: historial de pagos/abonos de una nota especifica. */
export async function obtenerPagoVentaPorId(pagoId: string) {
  return prisma.pagoVenta.findUniqueOrThrow({ where: { id: pagoId } });
}

export async function pagosVenta(ventaId: string) {
  const pagos = await prisma.pagoVenta.findMany({
    where: { ventaId },
    include: { registradoPor: true },
    orderBy: { fecha: 'asc' },
  });

  return pagos.map((p) => ({
    id: p.id,
    monto: Number(p.monto),
    metodoPago: p.metodoPago,
    fecha: p.fecha,
    cancelado: p.cancelado,
    canceladoEn: p.canceladoEn,
    registradoPor: { nombre: p.registradoPor?.nombre ?? 'Registro anterior' },
    grupoPagoId: p.grupoPagoId,
    fotoComprobanteKey: p.fotoComprobanteKey,
  }));
}

/**
 * Todos los pagos que un cliente ha hecho, sin importar a que nota(s)
 * hayan cubierto -- agrupados por grupoPagoId (un solo pago que el
 * cliente entrego puede haberse repartido entre varias notas y/o varios
 * metodos de pago, y todos esos PagoVenta comparten el mismo
 * grupoPagoId). Los pagos de antes de que existiera este agrupamiento no
 * tienen grupoPagoId -- cada uno de esos forma su propio grupo de una
 * sola nota, usando su propio id como clave.
 */
export async function pagosClienteAgrupados(clienteId: string) {
  const pagos = await prisma.pagoVenta.findMany({
    where: { venta: { clienteId } },
    include: { venta: { select: { id: true, folio: true } }, registradoPor: true },
    orderBy: { fecha: 'desc' },
  });

  const grupos = new Map<
    string,
    {
      grupoKey: string;
      fecha: Date;
      metodosPago: Set<string>;
      montoTotal: number;
      notas: { ventaId: string; folio: number; monto: number; cancelado: boolean }[];
      registradoPor: string;
      todoCancelado: boolean;
    }
  >();

  for (const p of pagos) {
    const grupoKey = p.grupoPagoId ?? p.id;
    let grupo = grupos.get(grupoKey);
    if (!grupo) {
      grupo = {
        grupoKey,
        fecha: p.fecha,
        metodosPago: new Set(),
        montoTotal: 0,
        notas: [],
        registradoPor: p.registradoPor?.nombre ?? 'Registro anterior',
        todoCancelado: true,
      };
      grupos.set(grupoKey, grupo);
    }
    if (p.fecha < grupo.fecha) grupo.fecha = p.fecha;
    if (!p.cancelado) {
      grupo.metodosPago.add(p.metodoPago);
      grupo.montoTotal += Number(p.monto);
      grupo.todoCancelado = false;
    }
    grupo.notas.push({
      ventaId: p.venta.id,
      folio: p.venta.folio,
      monto: Number(p.monto),
      cancelado: p.cancelado,
    });
  }

  return Array.from(grupos.values())
    .map((g) => ({
      grupoKey: g.grupoKey,
      fecha: g.fecha,
      metodosPago: Array.from(g.metodosPago),
      montoTotal: redondearCentavos(g.montoTotal),
      notas: g.notas,
      registradoPor: g.registradoPor,
      cancelado: g.todoCancelado,
    }))
    .sort((a, b) => b.fecha.getTime() - a.fecha.getTime());
}

/**
 * Cancela TODOS los PagoVenta de un mismo grupoPagoId de un solo golpe --
 * el equivalente a cancelarPagoVenta pero para un pago que el cliente
 * entrego y que se repartio entre varias notas (o varios metodos), en vez
 * de tener que entrar nota por nota y cancelar cada renglon. Revierte
 * cada nota afectada (saldoPendiente, estadoPago) y el efectivo/banco que
 * cada renglon habia movido, todo en una sola transaccion.
 *
 * grupoKey puede ser un grupoPagoId real (varios renglones) o, para
 * pagos de antes de que existiera el agrupamiento, el id de un PagoVenta
 * suelto sin grupoPagoId -- pagosClienteAgrupados() ya arma la clave de
 * la misma forma, asi que el frontend nunca necesita distinguir los dos
 * casos.
 *
 * Si CUALQUIERA de los renglones no es de hoy, cancelar el grupo entero
 * requiere autorizacion por telefono+PIN de un administrador.
 */
export async function cancelarGrupoPago(
  grupoKey: string,
  solicitadoPorId: string,
  autorizacion?: { telefono: string; pin: string }
) {
  const pagos = await prisma.pagoVenta.findMany({
    where: { OR: [{ grupoPagoId: grupoKey }, { id: grupoKey, grupoPagoId: null }] },
    include: { venta: true },
  });

  const pagosActivos = pagos.filter((p) => !p.cancelado);
  if (pagosActivos.length === 0) {
    throw new PagoYaCanceladoError();
  }

  let autorizadoPorId: string | null = null;
  if (pagosActivos.some((p) => !esMismoDia(p.fecha, new Date()))) {
    if (!autorizacion) throw new AutorizacionCancelacionPagoInvalidaError();
    autorizadoPorId = await verificarAutorizadorPorTelefono(autorizacion.telefono, autorizacion.pin);
    if (!autorizadoPorId) throw new AutorizacionCancelacionPagoInvalidaError();
  }

  return prisma.$transaction(async (tx) => {
    let cancelados = 0;
    for (const pagoActual of pagosActivos) {
      if (await revertirPagoVenta(tx, pagoActual, solicitadoPorId, autorizadoPorId)) cancelados++;
    }
    // Otra peticion los cancelo todos mientras tanto (doble clic).
    if (cancelados === 0) throw new PagoYaCanceladoError();

    const saldoTotalCliente = await calcularSaldoTotalCliente(tx, pagosActivos[0].venta.clienteId);
    return { cancelados, saldoTotalCliente };
  });
}

/**
 * Revierte un PagoVenta dentro de una transaccion: sube de nuevo el saldo
 * de la nota, baja el efectivo/banco (o regresa el saldo a favor a las
 * notas de donde salio) y lo marca cancelado.
 *
 * Primero lo marca cancelado, solo si todavia no lo estaba: si llegan dos
 * cancelaciones a la vez (doble clic), la segunda espera el candado de la
 * fila, no encuentra nada que marcar y regresa null sin mover dinero.
 *
 * Si la venta ya se habia cancelado, su dinero ya se devolvio al
 * cancelarla (ver cancelarVenta) -- el pago solo se marca, sin volver a
 * restarlo de caja ni ponerle saldo a una nota que ya no existe.
 */
async function revertirPagoVenta(
  tx: Prisma.TransactionClient,
  pagoActual: { id: string; ventaId: string; monto: Prisma.Decimal; metodoPago: string },
  solicitadoPorId: string,
  autorizadoPorId: string | null
): Promise<{ nuevoSaldo: number } | null> {
  const marcado = await tx.pagoVenta.updateMany({
    where: { id: pagoActual.id, cancelado: false },
    data: { cancelado: true, canceladoEn: new Date(), canceladoPorId: solicitadoPorId, autorizadoPorId },
  });
  if (marcado.count === 0) return null;

  // Mismo candado que aplicarPagoVenta: bloquea la fila y vuelve a leer
  // el saldoPendiente YA DENTRO de la transaccion.
  await tx.$queryRaw`SELECT id FROM "Venta" WHERE id = ${pagoActual.ventaId} FOR UPDATE`;
  const ventaActual = await tx.venta.findUniqueOrThrow({ where: { id: pagoActual.ventaId } });
  if (ventaActual.cancelada) return { nuevoSaldo: Number(ventaActual.saldoPendiente) };

  const monto = Number(pagoActual.monto);
  const total = Number(ventaActual.total);

  await tx.pagoAsignacion.deleteMany({ where: { pagoId: pagoActual.id } });

  const nuevoSaldo = redondearCentavos(Math.min(Number(ventaActual.saldoPendiente) + monto, total));

  await tx.venta.update({
    where: { id: pagoActual.ventaId },
    data: {
      saldoPendiente: nuevoSaldo,
      estadoPago: nuevoSaldo >= total ? 'pendiente' : nuevoSaldo > 0 ? 'parcial' : 'pagada',
    },
  });

  if (pagoActual.metodoPago === 'transferencia') {
    await tx.configuracion.upsert({
      where: { id: 'singleton' },
      update: { saldoBancoActual: { decrement: monto } },
      create: { id: 'singleton', saldoBancoActual: -monto },
    });
  } else if (pagoActual.metodoPago === 'efectivo') {
    await tx.configuracion.upsert({
      where: { id: 'singleton' },
      update: { saldoEfectivoActual: { decrement: monto } },
      create: { id: 'singleton', saldoEfectivoActual: -monto },
    });
  } else if (pagoActual.metodoPago === 'saldo_favor') {
    const pago = await tx.pagoVenta.findUniqueOrThrow({ where: { id: pagoActual.id } });
    await restaurarSaldoAFavor(tx, pago);
  }

  return { nuevoSaldo };
}

export class ComprobantePagoNoEncontradoError extends Error {
  constructor() {
    super('No se encontro ese pago (puede que se haya cancelado, o sea de antes de que existiera esta funcion).');
  }
}

/**
 * Reconstruye el comprobante COMPLETO de un pago ya registrado, tal como
 * se genero la primera vez -- ya sea un abono a una sola nota (repartido
 * en uno o varios metodos) o un pago repartido entre varias notas.
 * Junta todos los PagoVenta que comparten el mismo grupoPagoId (todos se
 * crearon juntos, dentro de la misma accion de "registrar pago"), sin
 * importar si ese grupo termino tocando una nota o varias.
 */
export async function obtenerComprobantePagoPorGrupo(grupoPagoId: string) {
  const pagos = await prisma.pagoVenta.findMany({
    where: { grupoPagoId, cancelado: false },
    include: { venta: { include: { cliente: true } } },
    orderBy: { fecha: 'asc' },
  });

  if (pagos.length === 0) {
    throw new ComprobantePagoNoEncontradoError();
  }

  const cliente = pagos[0].venta.cliente;
  const totalPagado = pagos.reduce((acc, p) => acc + Number(p.monto), 0);
  const metodosPago = [...new Set(pagos.map((p) => p.metodoPago))];

  const detallePorNota = new Map<string, { folio: number; monto: number; saldoRestante: number }>();
  for (const p of pagos) {
    const previo = detallePorNota.get(p.ventaId);
    detallePorNota.set(p.ventaId, {
      folio: p.venta.folio,
      monto: (previo?.monto ?? 0) + Number(p.monto),
      // El saldo pendiente ACTUAL de la nota (puede haber cambiado desde
      // este pago si hubo abonos o cancelaciones despues) -- igual que
      // el reimprimir de una sola nota ya se comportaba antes.
      saldoRestante: Number(p.venta.saldoPendiente),
    });
  }

  const saldoTotalCliente = await prisma.$transaction((tx) => calcularSaldoTotalCliente(tx, cliente.id));

  return {
    folioNota: Array.from(detallePorNota.values()).map((d) => d.folio).join(', '),
    clienteNombre: cliente.nombre,
    clienteTelefono: cliente.telefono,
    monto: totalPagado,
    metodoPago: metodosPago.join(', '),
    fecha: pagos[0].fecha,
    saldoNotaRestante: detallePorNota.size === 1 ? Array.from(detallePorNota.values())[0].saldoRestante : 0,
    saldoTotalCliente,
    detalleNotas:
      detallePorNota.size > 1
        ? Array.from(detallePorNota.values()).map((d) => ({ folio: d.folio, monto: d.monto, saldoRestante: d.saldoRestante }))
        : undefined,
  };
}

/**
 * Aplica un abono a una venta a credito DENTRO de una transaccion ya
 * abierta por el llamador (para poder reutilizar esta logica tanto para
 * un pago a una sola nota como para un pago repartido entre varias).
 *
 * Reparte el monto entre las lineas (VentaItem) que aun tengan saldo
 * pendiente, proporcional a lo que le falta a CADA una -- no al subtotal
 * original de la linea, sino a subtotal menos lo ya asignado en pagos
 * anteriores. Esto es lo que permite que calcularUtilidadVenta() siga
 * siendo exacto por producto incluso con varios abonos parciales en
 * momentos distintos.
 */
async function aplicarPagoVenta(
  tx: Prisma.TransactionClient,
  ventaId: string,
  monto: number,
  metodoPago: string,
  registradoPorId: string,
  clienteIdEsperado?: string,
  grupoPagoId?: string,
  fotoComprobanteKey?: string
) {
  if (!monto || monto <= 0) {
    throw new MontoPagoInvalidoError('El monto del pago debe ser mayor a cero');
  }

  // Bloquea la fila de la venta por el resto de esta transaccion. Sin
  // esto, dos abonos casi simultaneos a la MISMA nota (ej. el usuario le
  // dio doble click porque la pantalla se veia colgada) leen el mismo
  // saldoPendiente inicial y el segundo pisa el descuento del primero en
  // vez de sumarse -- el efectivo/banco de Configuracion queda bien
  // (usa increment atomico), pero el saldoPendiente de la nota queda mal.
  // El SELECT FOR UPDATE obliga a que la segunda transaccion espere a que
  // la primera termine, y entonces lea el saldo YA actualizado.
  await tx.$queryRaw`SELECT id FROM "Venta" WHERE id = ${ventaId} FOR UPDATE`;

  const venta = await tx.venta.findUniqueOrThrow({
    where: { id: ventaId },
    include: { items: { include: { pagoAsignaciones: true } } },
  });

  if (clienteIdEsperado && venta.clienteId !== clienteIdEsperado) {
    throw new MontoPagoInvalidoError(`La venta #${venta.folio} no pertenece a este cliente`);
  }

  // A diferencia de un pago a proveedor, aqui NO se limita el monto al
  // saldo pendiente: un cliente si puede pagar de mas y quedar con saldo
  // a favor (saldoPendiente negativo), que se resta del resto de su
  // cartera. El banco, en cambio, nunca puede quedar en negativo -- pero
  // esto es dinero ENTRANDO (increment), asi que esa regla no aplica aqui.
  const saldoActual = Number(venta.saldoPendiente);

  const restantePorItem = venta.items.map((item) => {
    const subtotal = Number(item.cantidad) * Number(item.precioUnitario);
    const asignado = item.pagoAsignaciones.reduce((acc, a) => acc + Number(a.montoAsignado), 0);
    return { itemId: item.id, restante: Math.max(subtotal - asignado, 0) };
  });

  const totalRestante = restantePorItem.reduce((acc, i) => acc + i.restante, 0);

  const pago = await tx.pagoVenta.create({
    data: { ventaId, monto, metodoPago, registradoPorId, grupoPagoId, fotoComprobanteKey },
  });

  // Si el cliente paga de mas, el excedente no se reparte entre las
  // lineas (ya no les falta nada) -- solo se reparte hasta cubrir lo que
  // en verdad restaba, para que calcularUtilidadVenta() nunca calcule mas
  // del 100% cobrado por producto. El excedente queda reflejado nada mas
  // en el saldoPendiente negativo de la nota.
  const montoAAsignar = Math.min(monto, totalRestante);
  if (totalRestante > 0 && montoAAsignar > 0) {
    for (const item of restantePorItem) {
      if (item.restante <= 0) continue;
      const proporcion = item.restante / totalRestante;
      const montoAsignado = montoAAsignar * proporcion;

      await tx.pagoAsignacion.create({
        data: {
          pagoId: pago.id,
          ventaItemId: item.itemId,
          montoAsignado,
        },
      });
    }
  }

  const nuevoSaldo = redondearCentavos(saldoActual - monto);

  await tx.venta.update({
    where: { id: ventaId },
    data: {
      saldoPendiente: nuevoSaldo,
      estadoPago: nuevoSaldo <= 0 ? 'pagada' : 'parcial',
    },
  });

  if (metodoPago === 'transferencia') {
    await tx.configuracion.upsert({
      where: { id: 'singleton' },
      update: { saldoBancoActual: { increment: monto } },
      create: { id: 'singleton', saldoBancoActual: monto },
    });
  } else if (metodoPago === 'efectivo') {
    await tx.configuracion.upsert({
      where: { id: 'singleton' },
      update: { saldoEfectivoActual: { increment: monto } },
      create: { id: 'singleton', saldoEfectivoActual: monto },
    });
  } else if (metodoPago === 'saldo_favor') {
    // No es dinero nuevo: se descuenta del saldo a favor que el cliente
    // ya tenia en otras notas (ver saldoAFavor.service.ts).
    const consumos = await consumirSaldoAFavor(tx, venta.clienteId, monto, ventaId);
    await tx.pagoVenta.update({
      where: { id: pago.id },
      data: { consumosSaldoFavor: consumos as unknown as Prisma.InputJsonValue },
    });
  }

  return { pago, venta, saldoNotaRestante: nuevoSaldo };
}

async function calcularSaldoTotalCliente(tx: Prisma.TransactionClient, clienteId: string) {
  const [ventasCliente, cliente] = await Promise.all([
    tx.venta.aggregate({
      where: { clienteId, cancelada: false, ...NOTA_RELEVANTE_PARA_CARTERA },
      _sum: { saldoPendiente: true },
    }),
    tx.cliente.findUniqueOrThrow({ where: { id: clienteId } }),
  ]);
  return Number(ventasCliente._sum.saldoPendiente ?? 0) + Number(cliente.saldoInicial);
}

export interface PagoParcial {
  monto: number;
  metodoPago: string;
  // Obligatoria si metodoPago es transferencia (se valida antes de
  // aplicar ningun pago, para no dejar la mitad de un abono repartido a
  // medias si falta la foto de la parte por transferencia).
  fotoComprobanteKey?: string;
}

function validarComprobantePagos(pagos: PagoParcial[]) {
  const faltaComprobante = pagos.some((p) => p.metodoPago === 'transferencia' && !p.fotoComprobanteKey);
  if (faltaComprobante) {
    throw new ComprobantePagoRequeridoError();
  }
}

/**
 * Registra un abono a una sola venta a credito -- puede venir repartido
 * en varios metodos (ej. $300 en efectivo + $200 por transferencia),
 * igual que ya se podia hacer con el pago inicial de una venta nueva.
 * Cada metodo se aplica como su propio PagoVenta, uno tras otro, DENTRO
 * de la misma transaccion -- el candado de fila de aplicarPagoVenta
 * hace que el segundo metodo ya vea el saldo actualizado por el primero.
 */
export async function registrarPagoVenta(
  ventaId: string,
  pagos: PagoParcial[],
  registradoPorId: string
) {
  const pagosValidos = pagos.filter((p) => p.monto > 0);
  if (pagosValidos.length === 0) {
    throw new MontoPagoInvalidoError('Debes capturar un monto mayor a cero');
  }
  validarComprobantePagos(pagosValidos);

  const grupoPagoId = randomUUID();

  return prisma.$transaction(async (tx) => {
    const pagosCreados = [];
    let clienteId = '';
    let saldoNotaRestante = 0;
    for (const p of pagosValidos) {
      const resultado = await aplicarPagoVenta(tx, ventaId, p.monto, p.metodoPago, registradoPorId, undefined, grupoPagoId, p.fotoComprobanteKey);
      pagosCreados.push(resultado.pago);
      clienteId = resultado.venta.clienteId;
      saldoNotaRestante = resultado.saldoNotaRestante;
    }
    const saldoTotalCliente = await calcularSaldoTotalCliente(tx, clienteId);
    return {
      pagos: pagosCreados,
      montoTotal: pagosValidos.reduce((acc, p) => acc + p.monto, 0),
      saldoTotalCliente,
      saldoNotaRestante,
      grupoPagoId,
    };
  });
}

export interface AsignacionPagoMultiple {
  ventaId: string;
  monto: number;
}

/**
 * Registra UN pago que un cliente entrega y que se reparte entre varias
 * de sus notas a credito, con el monto especifico que se le asigna a
 * cada una (ej. el cliente da $10,000 y se asignan $3,000 a tres notas y
 * $1,000 a otra). El pago recibido puede a su vez venir repartido en
 * varios metodos (ej. parte en efectivo y parte por transferencia) --
 * se recorren los metodos y las notas en paralelo, como fichas que se
 * van acomodando: si el efectivo no alcanza para completar una nota, el
 * resto de esa nota lo cubre el siguiente metodo de la lista, generando
 * mas de un PagoVenta para esa nota. Cada asignacion se procesa con la
 * misma logica de prorrateo por linea que un abono individual, todo en
 * una sola transaccion para que quede todo o nada.
 */
export async function registrarPagoMultiNota(
  clienteId: string,
  asignaciones: AsignacionPagoMultiple[],
  pagos: PagoParcial[],
  registradoPorId: string
) {
  const asignacionesValidas = asignaciones.filter((a) => a.monto > 0);
  if (asignacionesValidas.length === 0) {
    throw new MontoPagoInvalidoError('Debes asignar un monto mayor a cero a al menos una nota');
  }
  const pagosValidos = pagos.filter((p) => p.monto > 0);
  if (pagosValidos.length === 0) {
    throw new MontoPagoInvalidoError('Debes capturar un monto mayor a cero');
  }
  const totalAsignado = asignacionesValidas.reduce((acc, a) => acc + a.monto, 0);
  const totalPagos = pagosValidos.reduce((acc, p) => acc + p.monto, 0);
  if (Math.abs(totalAsignado - totalPagos) > 0.01) {
    throw new MontoPagoInvalidoError(
      'El total repartido entre los metodos de pago debe ser igual al total asignado a las notas'
    );
  }
  validarComprobantePagos(pagosValidos);

  const grupoPagoId = randomUUID();

  return prisma.$transaction(async (tx) => {
    const detallePorNota = new Map<
      string,
      { ventaId: string; folio: number; monto: number; saldoNotaRestante: number }
    >();
    let totalPagado = 0;

    let indiceAsignacion = 0;
    let restanteAsignacionActual = asignacionesValidas[0].monto;

    for (const pago of pagosValidos) {
      let restantePago = pago.monto;
      while (restantePago > 0 && indiceAsignacion < asignacionesValidas.length) {
        const asignacion = asignacionesValidas[indiceAsignacion];
        const monto = Math.min(restantePago, restanteAsignacionActual);
        if (monto > 0) {
          const { venta, saldoNotaRestante } = await aplicarPagoVenta(
            tx,
            asignacion.ventaId,
            monto,
            pago.metodoPago,
            registradoPorId,
            clienteId,
            grupoPagoId,
            pago.fotoComprobanteKey
          );
          totalPagado += monto;
          const previo = detallePorNota.get(asignacion.ventaId);
          detallePorNota.set(asignacion.ventaId, {
            ventaId: asignacion.ventaId,
            folio: venta.folio,
            monto: (previo?.monto ?? 0) + monto,
            saldoNotaRestante,
          });
        }
        restantePago -= monto;
        restanteAsignacionActual -= monto;
        if (restanteAsignacionActual <= 0) {
          indiceAsignacion += 1;
          restanteAsignacionActual = asignacionesValidas[indiceAsignacion]?.monto ?? 0;
        }
      }
    }

    const saldoTotalCliente = await calcularSaldoTotalCliente(tx, clienteId);

    return { detalle: Array.from(detallePorNota.values()), totalPagado, saldoTotalCliente, grupoPagoId };
  });
}

/**
 * Cancela un pago/abono ya registrado a una nota (por ejemplo, si se
 * capturo mal el monto o el metodo). No se borra -- queda marcado como
 * cancelado, para poder auditar despues. Revierte todo lo que ese pago
 * habia movido: sube de nuevo el saldoPendiente de la venta, recalcula su
 * estadoPago, y baja el saldo de efectivo/banco que se le habia sumado.
 *
 * Las PagoAsignacion de este pago (el reparto proporcional entre lineas
 * que usa calcularUtilidadVenta) se borran -- son solo un artefacto
 * interno para esa cuenta, no un registro que el usuario vea, y ya no
 * aplican una vez cancelado el pago.
 *
 * Si el pago es de un dia distinto al de hoy, cancelarlo requiere
 * autorizacion por telefono+PIN de un administrador, igual que con
 * ventas, compras, gastos y depositos.
 */
export async function cancelarPagoVenta(
  pagoId: string,
  solicitadoPorId: string,
  autorizacion?: { telefono: string; pin: string }
) {
  const pagoActual = await prisma.pagoVenta.findUniqueOrThrow({
    where: { id: pagoId },
    include: { venta: true },
  });

  if (pagoActual.cancelado) {
    throw new PagoYaCanceladoError();
  }

  let autorizadoPorId: string | null = null;
  if (!esMismoDia(pagoActual.fecha, new Date())) {
    if (!autorizacion) throw new AutorizacionCancelacionPagoInvalidaError();
    autorizadoPorId = await verificarAutorizadorPorTelefono(autorizacion.telefono, autorizacion.pin);
    if (!autorizadoPorId) throw new AutorizacionCancelacionPagoInvalidaError();
  }

  return prisma.$transaction(async (tx) => {
    const revertido = await revertirPagoVenta(tx, pagoActual, solicitadoPorId, autorizadoPorId);
    if (!revertido) throw new PagoYaCanceladoError();
    const nuevoSaldo = revertido.nuevoSaldo;

    const pagoCancelado = await tx.pagoVenta.findUniqueOrThrow({
      where: { id: pagoId },
      include: { registradoPor: true },
    });

    return {
      id: pagoCancelado.id,
      monto: Number(pagoCancelado.monto),
      metodoPago: pagoCancelado.metodoPago,
      fecha: pagoCancelado.fecha,
      cancelado: pagoCancelado.cancelado,
      canceladoEn: pagoCancelado.canceladoEn,
      registradoPor: { nombre: pagoCancelado.registradoPor?.nombre ?? 'Registro anterior' },
      saldoNotaRestante: nuevoSaldo,
    };
  });
}
