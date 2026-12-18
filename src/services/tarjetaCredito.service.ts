import type { ContextoAutorizacion } from './autorizacion';
import { Prisma } from '@prisma/client';
import { prisma } from '../prisma';
import { autorizarCancelacion } from './cancelaciones';
import { verificarSaldoBancoSuficiente } from './configuracion.service';
import { subirImagenR2, descargarImagenR2 } from './imagenesR2.service';
import { deudaTarjetaCredito, validarPagoTarjeta } from './cuentas';
import { redondearCentavos } from '../utils/dinero';

/**
 * TARJETA DE CREDITO del negocio (una sola).
 *
 * Un gasto con metodoPago "tarjeta_credito" no mueve banco ni efectivo; solo
 * crece lo que se debe a la tarjeta. Un pago de tarjeta (transferencia del
 * banco) baja el saldo del banco y baja esa deuda; no es un gasto. La deuda
 * se calcula en vivo (cuentas.ts, deudaTarjetaCredito): nunca se guarda.
 */

const PREFIJO_COMPROBANTES_TARJETA = 'comprobantes-tarjeta-credito/';

export async function subirFotoComprobantePagoTarjeta(buffer: Buffer, contentType: string): Promise<string> {
  return subirImagenR2(buffer, contentType, PREFIJO_COMPROBANTES_TARJETA);
}

export async function descargarFotoComprobantePagoTarjeta(key: string) {
  return descargarImagenR2(key);
}

export class MontoPagoTarjetaInvalidoError extends Error {
  constructor() {
    super('El monto del pago debe ser mayor a cero.');
  }
}

const pesos = (n: number) => `$${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export class PagoMayorQueDeudaError extends Error {
  constructor(monto: number, deuda: number) {
    super(
      `El pago (${pesos(monto)}) es mayor que lo que se debe a la tarjeta (${pesos(deuda)}). ` +
        'Registra primero los cargos que faltan como gasto con Tarjeta de crédito.'
    );
  }
}

export class PagoTarjetaYaCanceladoError extends Error {
  constructor() {
    super('Este pago de tarjeta ya estaba cancelado.');
  }
}

type Db = Prisma.TransactionClient | typeof prisma;

/** Lo que se debe a la tarjeta ahora: gastos tarjeta_credito no cancelados - pagos no cancelados. Puede ser negativo. */
export async function deudaTarjetaCreditoActual(db: Db = prisma) {
  const [cargos, pagos] = await Promise.all([
    db.gasto.aggregate({ where: { metodoPago: 'tarjeta_credito', cancelado: false }, _sum: { monto: true } }),
    db.pagoTarjetaCredito.aggregate({ where: { cancelado: false }, _sum: { monto: true } }),
  ]);
  return deudaTarjetaCredito([cargos._sum.monto], [pagos._sum.monto]);
}

export interface ResumenTarjetaCredito {
  deuda: number;
  cargos: {
    id: string;
    fecha: Date;
    concepto: string;
    monto: number;
    categoria: string;
    tieneFoto: boolean;
    registradoPor: string;
  }[];
  pagos: {
    id: string;
    fecha: Date;
    monto: number;
    notas: string | null;
    tieneFoto: boolean;
    registradoPor: string;
    cancelado: boolean;
    canceladoEn: Date | null;
  }[];
}

/** Lo que se debe, los ultimos 200 cargos (gastos) y los ultimos 200 pagos (con los cancelados). */
export async function resumenTarjetaCredito(): Promise<ResumenTarjetaCredito> {
  const [deuda, gastos, pagos] = await Promise.all([
    deudaTarjetaCreditoActual(),
    prisma.gasto.findMany({
      where: { metodoPago: 'tarjeta_credito', cancelado: false },
      include: { categoria: true, registradoPor: true },
      orderBy: { fecha: 'desc' },
      take: 200,
    }),
    prisma.pagoTarjetaCredito.findMany({
      include: { registradoPor: true },
      orderBy: { fecha: 'desc' },
      take: 200,
    }),
  ]);

  return {
    deuda,
    cargos: gastos.map((g) => ({
      id: g.id,
      fecha: g.fecha,
      concepto: g.concepto,
      monto: Number(g.monto),
      categoria: g.categoria.nombre,
      tieneFoto: !!g.fotoComprobanteKey,
      registradoPor: g.registradoPor?.nombre ?? 'Registro anterior',
    })),
    pagos: pagos.map((p) => ({
      id: p.id,
      fecha: p.fecha,
      monto: Number(p.monto),
      notas: p.notas,
      tieneFoto: !!p.fotoComprobanteKey,
      registradoPor: p.registradoPor?.nombre ?? 'Registro anterior',
      cancelado: p.cancelado,
      canceladoEn: p.canceladoEn,
    })),
  };
}

/**
 * Paga la tarjeta con una transferencia del banco: baja el saldo del banco y
 * lo que se debe a la tarjeta. No puede ser mayor que la deuda ni que el
 * saldo del banco.
 */
export async function registrarPagoTarjeta(
  monto: number,
  notas: string | undefined,
  registradoPorId: string,
  fotoComprobanteKey: string
) {
  return prisma.$transaction(async (tx) => {
    // Candado de la fila de configuracion: dos pagos a la vez se atienden
    // uno tras otro, y el segundo ya ve la deuda que dejo el primero.
    await tx.configuracion.upsert({
      where: { id: 'singleton' },
      update: { saldoBancoActual: { decrement: 0 } },
      create: { id: 'singleton' },
    });

    const montoRedondeado = redondearCentavos(monto);
    const deuda = await deudaTarjetaCreditoActual(tx);
    const problema = validarPagoTarjeta(montoRedondeado, deuda);
    if (problema === 'MONTO_INVALIDO') throw new MontoPagoTarjetaInvalidoError();
    if (problema === 'PAGO_MAYOR_QUE_DEUDA') throw new PagoMayorQueDeudaError(montoRedondeado, deuda);

    await verificarSaldoBancoSuficiente(tx, montoRedondeado);

    const pago = await tx.pagoTarjetaCredito.create({
      data: { monto: montoRedondeado, notas: notas?.trim() || null, registradoPorId, fotoComprobanteKey },
      include: { registradoPor: true },
    });

    await tx.configuracion.upsert({
      where: { id: 'singleton' },
      update: { saldoBancoActual: { decrement: montoRedondeado } },
      create: { id: 'singleton', saldoBancoActual: -montoRedondeado },
    });

    return pago;
  });
}

export async function obtenerPagoTarjetaPorId(id: string) {
  return prisma.pagoTarjetaCredito.findUniqueOrThrow({ where: { id } });
}

/**
 * Cancela un pago de tarjeta (por ejemplo, si se capturo mal). No se borra:
 * queda marcado como cancelado. Regresa el monto al banco y la deuda vuelve a
 * subir. Si el pago es de un dia distinto al de hoy, requiere autorizacion
 * de un administrador, igual que los depositos.
 */
export async function cancelarPagoTarjeta(id: string, solicitadoPorId: string, ctx: ContextoAutorizacion) {
  const pagoActual = await prisma.pagoTarjetaCredito.findUniqueOrThrow({ where: { id } });
  if (pagoActual.cancelado) {
    throw new PagoTarjetaYaCanceladoError();
  }

  const autorizadoPorId = await autorizarCancelacion([pagoActual.fecha], ctx, {
    objeto: 'pago de tarjeta',
    id: pagoActual.id,
    monto: Number(pagoActual.monto),
    fecha: pagoActual.fecha,
  });

  return prisma.$transaction(async (tx) => {
    // Se marca como cancelado PRIMERO, solo si todavia no lo estaba: si
    // llegan dos cancelaciones a la vez (doble clic), la segunda se rechaza
    // en vez de regresar el dinero dos veces.
    const marcado = await tx.pagoTarjetaCredito.updateMany({
      where: { id, cancelado: false },
      data: { cancelado: true, canceladoEn: new Date(), canceladoPorId: solicitadoPorId, autorizadoPorId },
    });
    if (marcado.count === 0) throw new PagoTarjetaYaCanceladoError();

    const monto = Number(pagoActual.monto);
    await tx.configuracion.upsert({
      where: { id: 'singleton' },
      update: { saldoBancoActual: { increment: monto } },
      create: { id: 'singleton', saldoBancoActual: monto },
    });

    return tx.pagoTarjetaCredito.findUniqueOrThrow({ where: { id }, include: { registradoPor: true } });
  });
}
