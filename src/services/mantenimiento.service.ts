// Mantenimiento de vehiculos de reparto: calendario por kilometraje, historial,
// odometro y alertas.
//
// Calendario (decidido con el dueno, 2026-12-16):
//  - Servicio menor (cambio de aceite y filtro) cada 5,000 km.
//  - Servicio mayor cada 15,000 km.
//  - Cada servicio se cuenta desde el ultimo registrado de su tipo. Un servicio
//    mayor tambien cuenta como menor.
//  - Sin ningun servicio registrado no hay alerta critica: se muestra "sin
//    historial" y el proximo multiplo del intervalo, hasta que alguien
//    registre el ultimo servicio.
//
// Alertas (push a administradores):
//  - "proximo": faltan 500 km o menos.
//  - "critico": ya se paso el kilometraje.
//  Cada alerta se manda una vez por marca de servicio (se guarda en
//  Automovil.alertaMenor / alertaMayor). Se evaluan cada vez que cambia el
//  kilometraje: al cargar gasolina, al actualizar el odometro y al registrar un
//  servicio.
//
// El costo de un servicio es informativo: no mueve caja ni banco. Visibilidad
// quita los campos "costo*" a quien no puede verlos.

import { prisma } from '../prisma';
import { redondearCentavos } from '../utils/dinero';
import { enviarPush } from './push.service';

export const INTERVALO_MENOR_KM = 5000;
export const INTERVALO_MAYOR_KM = 15000;
export const AVISO_KM = 500;

export const TIPOS_MANTENIMIENTO = ['menor', 'mayor', 'correctivo'] as const;
export type TipoMantenimiento = (typeof TIPOS_MANTENIMIENTO)[number];

export type EstadoServicio = 'critico' | 'proximo' | 'al_dia' | 'sin_historial';

export interface ServicioCalendario {
  tipo: 'menor' | 'mayor';
  ultimoKm: number | null;
  proximoKm: number;
  /** Km que faltan; negativo si ya se paso. */
  restanteKm: number;
  estado: EstadoServicio;
}

export interface CalendarioVehiculo {
  kilometraje: number;
  menor: ServicioCalendario;
  mayor: ServicioCalendario;
  /** El peor de los dos servicios. */
  estado: EstadoServicio;
}

const PRIORIDAD: Record<EstadoServicio, number> = { critico: 3, proximo: 2, sin_historial: 1, al_dia: 0 };

/** Calcula un servicio. Funcion pura: sin base de datos, para poder probarla. */
export function calcularServicio(
  tipo: 'menor' | 'mayor',
  intervalo: number,
  kilometraje: number,
  ultimoKm: number | null
): ServicioCalendario {
  if (ultimoKm == null) {
    const proximoKm = (Math.floor(kilometraje / intervalo) + 1) * intervalo;
    return { tipo, ultimoKm: null, proximoKm, restanteKm: proximoKm - kilometraje, estado: 'sin_historial' };
  }
  const proximoKm = ultimoKm + intervalo;
  const restanteKm = proximoKm - kilometraje;
  const estado: EstadoServicio = restanteKm <= 0 ? 'critico' : restanteKm <= AVISO_KM ? 'proximo' : 'al_dia';
  return { tipo, ultimoKm, proximoKm, restanteKm, estado };
}

/** Calendario completo de un vehiculo, dados sus ultimos servicios por tipo. */
export function calcularCalendario(
  kilometraje: number,
  ultimoKmMenor: number | null,
  ultimoKmMayor: number | null
): CalendarioVehiculo {
  const menor = calcularServicio('menor', INTERVALO_MENOR_KM, kilometraje, ultimoKmMenor);
  const mayor = calcularServicio('mayor', INTERVALO_MAYOR_KM, kilometraje, ultimoKmMayor);
  const estado = PRIORIDAD[menor.estado] >= PRIORIDAD[mayor.estado] ? menor.estado : mayor.estado;
  return { kilometraje, menor, mayor, estado };
}

/** Clave de la alerta pendiente de un servicio, o null si no hay que avisar. */
export function claveAlerta(servicio: ServicioCalendario): string | null {
  if (servicio.estado === 'critico' || servicio.estado === 'proximo') {
    return `${servicio.estado}:${servicio.proximoKm}`;
  }
  return null;
}

// ---------- base de datos ----------

async function ultimosKilometrajes(automovilId: string) {
  const [menorYMayor, mayor] = await Promise.all([
    prisma.mantenimientoAutomovil.aggregate({
      where: { automovilId, tipo: { in: ['menor', 'mayor'] }, kilometraje: { not: null } },
      _max: { kilometraje: true },
    }),
    prisma.mantenimientoAutomovil.aggregate({
      where: { automovilId, tipo: 'mayor', kilometraje: { not: null } },
      _max: { kilometraje: true },
    }),
  ]);
  return {
    ultimoKmMenor: menorYMayor._max.kilometraje ?? null,
    ultimoKmMayor: mayor._max.kilometraje ?? null,
  };
}

export async function calendarioDeVehiculo(automovilId: string) {
  const auto = await prisma.automovil.findUniqueOrThrow({ where: { id: automovilId } });
  const { ultimoKmMenor, ultimoKmMayor } = await ultimosKilometrajes(automovilId);
  return { auto, calendario: calcularCalendario(auto.kilometraje, ultimoKmMenor, ultimoKmMayor) };
}

export async function resumenMantenimiento() {
  const automoviles = await prisma.automovil.findMany({
    where: { activo: true },
    orderBy: { nombre: 'asc' },
  });
  return Promise.all(
    automoviles.map(async (a) => {
      const { ultimoKmMenor, ultimoKmMayor } = await ultimosKilometrajes(a.id);
      const calendario = calcularCalendario(a.kilometraje, ultimoKmMenor, ultimoKmMayor);
      const ultimoServicio = await prisma.mantenimientoAutomovil.findFirst({
        where: { automovilId: a.id },
        orderBy: [{ fecha: 'desc' }, { creadoEn: 'desc' }],
      });
      return {
        id: a.id,
        nombre: a.nombre,
        placas: a.placas,
        kilometraje: a.kilometraje,
        estado: calendario.estado,
        menor: calendario.menor,
        mayor: calendario.mayor,
        ultimoServicio,
      };
    })
  );
}

export async function listarMantenimientos(automovilId: string) {
  return prisma.mantenimientoAutomovil.findMany({
    where: { automovilId },
    orderBy: [{ fecha: 'desc' }, { creadoEn: 'desc' }],
    include: { registradoPor: { select: { id: true, nombre: true } } },
  });
}

// ---------- alertas ----------

function textoAlerta(auto: { nombre: string }, servicio: ServicioCalendario, kmActual: number) {
  const nombreServicio = servicio.tipo === 'menor' ? 'Cambio de aceite y filtro' : 'Servicio mayor';
  if (servicio.estado === 'critico') {
    return {
      title: `🚨 ${nombreServicio} vencido: ${auto.nombre}`,
      body: `Ya pasó el límite de ${servicio.proximoKm.toLocaleString('es-MX')} km. Lleva ${kmActual.toLocaleString('es-MX')} km.`,
    };
  }
  return {
    title: `🔧 ${nombreServicio} próximo: ${auto.nombre}`,
    body: `Faltan ${servicio.restanteKm.toLocaleString('es-MX')} km para el servicio a los ${servicio.proximoKm.toLocaleString('es-MX')} km.`,
  };
}

/**
 * Revisa los servicios del vehiculo y manda push a los administradores solo
 * cuando aparece una alerta nueva. Nunca lanza error hacia quien la llama:
 * si falla el aviso, el kilometraje o el gasto ya quedaron guardados.
 */
export async function evaluarAlertasAutomovil(automovilId: string): Promise<void> {
  try {
    const { auto, calendario } = await calendarioDeVehiculo(automovilId);
    const admins = await prisma.usuario.findMany({
      where: { activo: true, rolBase: 'administrador' },
      select: { id: true },
    });

    const cambios: Record<string, string | null> = {};
    for (const servicio of [calendario.menor, calendario.mayor]) {
      const campo = servicio.tipo === 'menor' ? 'alertaMenor' : 'alertaMayor';
      const clave = claveAlerta(servicio);
      const anterior = servicio.tipo === 'menor' ? auto.alertaMenor : auto.alertaMayor;

      if (clave === null) {
        if (anterior !== null) cambios[campo] = null;
        continue;
      }
      if (clave === anterior) continue;

      cambios[campo] = clave;
      const aviso = textoAlerta(auto, servicio, calendario.kilometraje);
      await Promise.all(
        admins.map((a) =>
          enviarPush(a.id, { ...aviso, tag: `mantenimiento-${auto.id}-${servicio.tipo}`, url: '/?pantalla=mantenimientoAutomoviles' }).catch(() => {})
        )
      );
    }

    if (Object.keys(cambios).length > 0) {
      await prisma.automovil.update({ where: { id: automovilId }, data: cambios });
    }
  } catch (err) {
    console.error('[alertas de mantenimiento] Fallo:', err);
  }
}

// ---------- registros ----------

export class MantenimientoInvalidoError extends Error {}
export class KilometrajeMenorError extends Error {
  constructor(actual: number) {
    super(`El kilometraje no puede ser menor al registrado (${actual.toLocaleString('es-MX')} km).`);
  }
}

export interface EntradaMantenimiento {
  automovilId: string;
  fecha?: Date;
  tipo: string;
  descripcion: string;
  kilometraje?: number | null;
  costo?: number | null;
  proveedor?: string | null;
}

function validarKilometrajeOpcional(valor: unknown, nombre: string): number | null {
  if (valor === undefined || valor === null || valor === '') return null;
  const n = Number(valor);
  if (!Number.isInteger(n) || n < 0) {
    throw new MantenimientoInvalidoError(`${nombre} debe ser un número entero de kilómetros.`);
  }
  return n;
}

function validarTipo(tipo: unknown): TipoMantenimiento {
  if (!(TIPOS_MANTENIMIENTO as readonly unknown[]).includes(tipo)) {
    throw new MantenimientoInvalidoError('Elige el tipo de servicio: menor, mayor o correctivo.');
  }
  return tipo as TipoMantenimiento;
}

function validarCosto(valor: unknown): number {
  const costo = valor == null || valor === '' ? 0 : Number(valor);
  if (!Number.isFinite(costo) || costo < 0) throw new MantenimientoInvalidoError('El costo no puede ser negativo.');
  return redondearCentavos(costo);
}

/** Menor y mayor se cuentan por kilometraje: son obligatorios. */
export function kilometrajeRequeridoPara(tipo: TipoMantenimiento): boolean {
  return tipo === 'menor' || tipo === 'mayor';
}

/** Registra un servicio. Si trae kilometraje, sube el odometro (nunca lo baja). */
export async function crearMantenimiento(entrada: EntradaMantenimiento, registradoPorId: string) {
  const tipo = validarTipo(entrada.tipo);
  if (!entrada.descripcion?.trim()) throw new MantenimientoInvalidoError('Describe el servicio realizado.');
  const kilometraje = validarKilometrajeOpcional(entrada.kilometraje, 'El kilometraje');
  if (kilometrajeRequeridoPara(tipo) && kilometraje == null) {
    throw new MantenimientoInvalidoError('Escribe el kilometraje al que se hizo el servicio.');
  }
  const costo = validarCosto(entrada.costo);

  const registro = await prisma.$transaction(async (tx) => {
    const auto = await tx.automovil.findUniqueOrThrow({ where: { id: entrada.automovilId } });
    if (kilometraje != null && kilometraje > auto.kilometraje) {
      await tx.automovil.update({ where: { id: auto.id }, data: { kilometraje } });
    }
    return tx.mantenimientoAutomovil.create({
      data: {
        automovilId: entrada.automovilId,
        fecha: entrada.fecha ?? new Date(),
        tipo,
        descripcion: entrada.descripcion.trim(),
        kilometraje,
        costo,
        proveedor: entrada.proveedor?.trim() || null,
        registradoPorId,
      },
      include: { registradoPor: { select: { id: true, nombre: true } } },
    });
  });

  await evaluarAlertasAutomovil(entrada.automovilId);
  return registro;
}

/** Solo administrador (ver ruta). Corrige un registro ya hecho. */
export async function actualizarMantenimiento(
  id: string,
  cambios: { tipo?: string; descripcion?: string; fecha?: Date; kilometraje?: unknown; costo?: unknown; proveedor?: string | null }
) {
  const actual = await prisma.mantenimientoAutomovil.findUniqueOrThrow({ where: { id } });
  const data: Record<string, unknown> = {};
  const tipo = cambios.tipo !== undefined ? validarTipo(cambios.tipo) : (actual.tipo as TipoMantenimiento);
  if (cambios.tipo !== undefined) data.tipo = tipo;
  if (cambios.descripcion !== undefined) {
    if (!cambios.descripcion.trim()) throw new MantenimientoInvalidoError('Describe el servicio realizado.');
    data.descripcion = cambios.descripcion.trim();
  }
  if (cambios.fecha !== undefined) data.fecha = cambios.fecha;
  if (cambios.kilometraje !== undefined) data.kilometraje = validarKilometrajeOpcional(cambios.kilometraje, 'El kilometraje');
  const kmFinal = data.kilometraje !== undefined ? (data.kilometraje as number | null) : actual.kilometraje;
  if (kilometrajeRequeridoPara(tipo) && kmFinal == null) {
    throw new MantenimientoInvalidoError('Escribe el kilometraje al que se hizo el servicio.');
  }
  if (cambios.costo !== undefined) data.costo = validarCosto(cambios.costo);
  if (cambios.proveedor !== undefined) data.proveedor = cambios.proveedor?.trim() || null;

  const registro = await prisma.mantenimientoAutomovil.update({
    where: { id },
    data,
    include: { registradoPor: { select: { id: true, nombre: true } } },
  });
  await evaluarAlertasAutomovil(actual.automovilId);
  return registro;
}

/** Lectura directa del odometro. Nunca baja el valor. */
export async function registrarKilometraje(automovilId: string, kilometraje: unknown) {
  const nuevo = validarKilometrajeOpcional(kilometraje, 'El kilometraje');
  if (nuevo == null) throw new MantenimientoInvalidoError('Escribe el kilometraje.');
  const auto = await prisma.automovil.findUniqueOrThrow({ where: { id: automovilId } });
  if (nuevo < auto.kilometraje) throw new KilometrajeMenorError(auto.kilometraje);
  const actualizado = await prisma.automovil.update({ where: { id: automovilId }, data: { kilometraje: nuevo } });
  await evaluarAlertasAutomovil(automovilId);
  return actualizado;
}
