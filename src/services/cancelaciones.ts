import { prisma } from '../prisma';
import { exigirAutorizacion, type ContextoAutorizacion } from './autorizacion';
import { redondearCentavos } from '../utils/dinero';

// Cancelaciones: la regla de cuando cancelar algo necesita autorizacion de
// un administrador (services/autorizacion.ts). La usan ventas, compras,
// pagos de clientes, pagos a proveedores, gastos y depositos.
//
//  - De hoy y con el corte de hoy abierto: se cancela libre.
//  - De un dia anterior: necesita autorizacion.
//  - De hoy pero el corte de hoy ya se cerro (completado): necesita
//    autorizacion, porque cancelar cambiaria un corte que ya se cuadro.

export type MotivoAutorizacion = 'dia_anterior' | 'corte_cerrado';

const POR_QUE: Record<MotivoAutorizacion, string> = {
  dia_anterior: 'es de un día anterior',
  corte_cerrado: 'el corte de hoy ya se cerró',
};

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

/** Que se quiere cancelar, para la solicitud que ve quien aprueba. */
export interface QueSeCancela {
  objeto: 'nota' | 'compra' | 'gasto' | 'depósito' | 'pago de tarjeta' | 'pago de cliente' | 'pago a proveedor';
  id: string;
  monto: number;
  fecha: Date;
}

export function describirCancelacion(que: QueSeCancela, motivo: MotivoAutorizacion) {
  const fecha = que.fecha.toLocaleDateString('es-MX', { day: 'numeric', month: 'short' });
  const monto = redondearCentavos(que.monto).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
  return `Cancelar ${que.objeto} del ${fecha} por ${monto} (${POR_QUE[motivo]})`;
}

/**
 * Revisa si se puede cancelar algo con estas fechas (una, o varias si es
 * un grupo de pagos). Regresa el id de quien autorizo, o null si no hizo
 * falta. Si hace falta y no hay, lanza AutorizacionNecesariaError (la ruta
 * crea la solicitud y avisa).
 */
export async function autorizarCancelacion(
  fechas: Date[],
  ctx: ContextoAutorizacion,
  que: QueSeCancela
): Promise<string | null> {
  const ahora = new Date();
  const inicioHoy = new Date(ahora);
  inicioHoy.setHours(0, 0, 0, 0);
  const corte = await prisma.corteCaja.findUnique({ where: { fecha: inicioHoy }, select: { completadoEn: true } });
  const motivo = motivoParaPedirPin(fechas, ahora, !!corte?.completadoEn);
  if (!motivo) return null;
  return exigirAutorizacion(ctx, {
    tipo: 'cancelacion',
    exacta: { objeto: que.objeto, id: que.id },
    descripcion: describirCancelacion(que, motivo),
  });
}
