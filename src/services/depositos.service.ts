import type { ContextoAutorizacion } from './autorizacion';
import { prisma } from '../prisma';
import { autorizarCancelacion } from './cancelaciones';
import { subirImagenR2, descargarImagenR2 } from './imagenesR2.service';

const PREFIJO_COMPROBANTES_DEPOSITO = 'comprobantes-depositos/';

export async function subirFotoComprobanteDeposito(buffer: Buffer, contentType: string): Promise<string> {
  return subirImagenR2(buffer, contentType, PREFIJO_COMPROBANTES_DEPOSITO);
}

export async function descargarFotoComprobanteDeposito(key: string) {
  return descargarImagenR2(key);
}

export class MontoDepositoInvalidoError extends Error {}

export class DepositoYaCanceladoError extends Error {
  constructor() {
    super('Este depósito ya estaba cancelado.');
  }
}

/**
 * Traspaso interno: efectivo que se deposito al banco (tipicamente para
 * poder pagarle a un proveedor por transferencia). No es una venta ni un
 * gasto -- no debe afectar utilidad ni ningun reporte de ingresos, solo
 * mueve el saldo de efectivo a banco para que el Corte de Caja siga
 * cuadrando.
 */
export async function registrarDeposito(
  monto: number,
  notas: string | undefined,
  registradoPorId: string,
  fotoComprobanteKey: string
) {
  if (!monto || monto <= 0) {
    throw new MontoDepositoInvalidoError('El monto del deposito debe ser mayor a cero');
  }

  return prisma.$transaction(async (tx) => {
    const deposito = await tx.depositoBanco.create({
      data: { monto, notas, registradoPorId, fotoComprobanteKey },
      include: { registradoPor: true },
    });

    await tx.configuracion.upsert({
      where: { id: 'singleton' },
      update: {
        saldoEfectivoActual: { decrement: monto },
        saldoBancoActual: { increment: monto },
      },
      create: { id: 'singleton', saldoEfectivoActual: -monto, saldoBancoActual: monto },
    });

    return deposito;
  });
}

export async function obtenerDepositoPorId(id: string) {
  return prisma.depositoBanco.findUniqueOrThrow({ where: { id } });
}

/** Mismo criterio que listarDepositos: solo el dueno del deposito o quien puede ver los de todos. */
export function puedeVerDeposito(
  deposito: { registradoPorId: string },
  usuario: { id: string; rolBase: string; permisos: { puedeVerGastosTodos: boolean } | null }
) {
  return (
    usuario.rolBase === 'administrador' ||
    !!usuario.permisos?.puedeVerGastosTodos ||
    deposito.registradoPorId === usuario.id
  );
}

/**
 * Cualquier usuario puede registrar y ver sus propios depositos; solo el
 * administrador (o quien tenga puedeVerGastosTodos, el mismo permiso que
 * ya se usa para ver los gastos de todos) ve los de todos.
 */
export async function listarDepositos(usuario: {
  id: string;
  rolBase: string;
  permisos: { puedeVerGastosTodos: boolean } | null;
}) {
  const puedeVerTodos = usuario.rolBase === 'administrador' || usuario.permisos?.puedeVerGastosTodos;

  return prisma.depositoBanco.findMany({
    where: puedeVerTodos ? undefined : { registradoPorId: usuario.id },
    include: { registradoPor: true },
    orderBy: { fecha: 'desc' },
  });
}

/**
 * Cancela un deposito (por ejemplo, si se capturo mal el monto). No se
 * borra -- queda marcado como cancelado, para poder auditar despues, y
 * se excluye de los totales del corte de caja. Revierte el saldo:
 * regresa el monto a efectivo y lo quita de banco.
 *
 * Si el deposito es de un dia distinto al de hoy, cancelarlo requiere
 * autorizacion por telefono+PIN de un administrador, igual que con
 * ventas, compras y gastos.
 */
export async function cancelarDeposito(
  depositoId: string,
  solicitadoPorId: string,
  ctx: ContextoAutorizacion
) {
  const depositoActual = await prisma.depositoBanco.findUniqueOrThrow({ where: { id: depositoId } });
  if (depositoActual.cancelado) {
    throw new DepositoYaCanceladoError();
  }

  const autorizadoPorId = await autorizarCancelacion([depositoActual.fecha], ctx, { objeto: 'depósito', id: depositoActual.id, monto: Number(depositoActual.monto), fecha: depositoActual.fecha });

  return prisma.$transaction(async (tx) => {
    // Se marca como cancelado PRIMERO, solo si todavia no lo estaba: si
    // llegan dos cancelaciones a la vez (doble clic), la segunda espera el
    // candado de la fila, no encuentra nada que marcar y se rechaza -- en
    // vez de regresar el dinero dos veces.
    const marcado = await tx.depositoBanco.updateMany({
      where: { id: depositoId, cancelado: false },
      data: { cancelado: true, canceladoEn: new Date(), canceladoPorId: solicitadoPorId, autorizadoPorId },
    });
    if (marcado.count === 0) throw new DepositoYaCanceladoError();

    const monto = Number(depositoActual.monto);

    await tx.configuracion.upsert({
      where: { id: 'singleton' },
      update: {
        saldoEfectivoActual: { increment: monto },
        saldoBancoActual: { decrement: monto },
      },
      create: { id: 'singleton', saldoEfectivoActual: monto, saldoBancoActual: -monto },
    });

    return tx.depositoBanco.findUniqueOrThrow({
      where: { id: depositoId },
      include: { registradoPor: true },
    });
  });
}
