import { prisma } from '../prisma';
import { verificarAutorizadorPorTelefono } from './auth.service';

// Cancelaciones: la regla de cuando cancelar algo pide el telefono y PIN
// de un administrador. La usan ventas, compras, pagos de clientes, pagos a
// proveedores, gastos y depositos.
//
//  - De hoy y con el corte de hoy abierto: se cancela libre.
//  - De un dia anterior: pide PIN.
//  - De hoy pero el corte de hoy ya se cerro (completado): pide PIN,
//    porque cancelar cambiaria un corte que ya se cuadro.

export type MotivoAutorizacion = 'dia_anterior' | 'corte_cerrado';

const MENSAJES: Record<MotivoAutorizacion | 'pin_invalido', string> = {
  dia_anterior: 'Es de un día anterior: se necesita el teléfono y PIN de un administrador para cancelarlo.',
  corte_cerrado: 'El corte de hoy ya se cerró: se necesita el teléfono y PIN de un administrador para cancelarlo.',
  pin_invalido: 'El teléfono o PIN del administrador no son válidos.',
};

/** Se responde con code REQUIERE_AUTORIZACION; el mensaje dice por que. */
export class CancelacionRequiereAutorizacionError extends Error {
  constructor(public motivo: MotivoAutorizacion | 'pin_invalido') {
    super(MENSAJES[motivo]);
  }
}

export function esMismoDia(fecha: Date, referencia: Date) {
  return (
    fecha.getFullYear() === referencia.getFullYear() &&
    fecha.getMonth() === referencia.getMonth() &&
    fecha.getDate() === referencia.getDate()
  );
}

/** Por que hay que pedir PIN para cancelar algo con estas fechas, o null si no hace falta. */
export function motivoParaPedirPin(fechas: Date[], ahora: Date, corteDeHoyCerrado: boolean): MotivoAutorizacion | null {
  if (fechas.some((f) => !esMismoDia(f, ahora))) return 'dia_anterior';
  if (corteDeHoyCerrado) return 'corte_cerrado';
  return null;
}

/**
 * Revisa si se puede cancelar algo con estas fechas (una, o varias si es
 * un grupo de pagos). Regresa el id del administrador que autorizo, o null
 * si no hizo falta. Lanza CancelacionRequiereAutorizacionError si falta el
 * PIN o no es valido.
 */
export async function autorizarCancelacion(
  fechas: Date[],
  autorizacion?: { telefono: string; pin: string }
): Promise<string | null> {
  const ahora = new Date();
  const inicioHoy = new Date(ahora);
  inicioHoy.setHours(0, 0, 0, 0);
  const corte = await prisma.corteCaja.findUnique({ where: { fecha: inicioHoy }, select: { completadoEn: true } });
  const motivo = motivoParaPedirPin(fechas, ahora, !!corte?.completadoEn);
  if (!motivo) return null;
  if (!autorizacion) throw new CancelacionRequiereAutorizacionError(motivo);
  const autorizadoPorId = await verificarAutorizadorPorTelefono(autorizacion.telefono, autorizacion.pin);
  if (!autorizadoPorId) throw new CancelacionRequiereAutorizacionError('pin_invalido');
  return autorizadoPorId;
}
