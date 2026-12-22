import type { ContextoAutorizacion } from './autorizacion';
import { Prisma } from '@prisma/client';
import { prisma } from '../prisma';
import { autorizarCancelacion } from './cancelaciones';
import { verificarSaldoBancoSuficiente, SaldoBancoInsuficienteError } from './configuracion.service';
import { subirImagenR2, descargarImagenR2 } from './imagenesR2.service';
import { fechaLocalDesdeString } from '../utils/fecha';
import { recalcularCorteSiExiste } from './corte.service';
import { evaluarAlertasAutomovil, KilometrajeMenorError } from './mantenimiento.service';

const PREFIJO_COMPROBANTES = 'recibos-gastos/';

/**
 * Sube la foto del comprobante de un gasto a R2. Se sube ANTES de crear
 * el registro del gasto -- si la subida falla, no se crea un gasto sin
 * foto (la foto es obligatoria).
 */
export async function subirFotoComprobanteGasto(buffer: Buffer, contentType: string): Promise<string> {
  return subirImagenR2(buffer, contentType, PREFIJO_COMPROBANTES);
}

/** Regresa la foto del comprobante como stream, para mandarla directo al navegador. */
export async function descargarFotoComprobanteGasto(key: string) {
  return descargarImagenR2(key);
}

export async function obtenerGastoPorId(gastoId: string) {
  return prisma.gasto.findUniqueOrThrow({ where: { id: gastoId } });
}

/** Mismo criterio que listarGastos: solo el dueno del gasto o quien puede ver los de todos. */
export function puedeVerGasto(
  gasto: { registradoPorId: string },
  usuario: { id: string; rolBase: string; permisos: { puedeVerGastosTodos: boolean } | null }
) {
  return (
    usuario.rolBase === 'administrador' ||
    !!usuario.permisos?.puedeVerGastosTodos ||
    gasto.registradoPorId === usuario.id
  );
}

// Categorias tipicas de un ERP para gastos operativos de un negocio pequeno.
// Se crean automaticamente la primera vez que se piden las categorias y
// la tabla esta vacia -- asi nunca se topa el usuario con un formulario
// de gasto sin ninguna categoria para elegir (eso era justo la causa de
// "no se pudo registrar el gasto": categoriaId llegaba vacio).
const CATEGORIAS_DEFAULT: { nombre: string; departamento: string; usoAutomovil?: UsoAutomovil; exigeKilometraje?: boolean }[] = [
  { nombre: 'Renta', departamento: 'Operativos' },
  { nombre: 'Servicios (luz, agua, gas, internet)', departamento: 'Operativos' },
  { nombre: 'Mantenimiento y reparaciones', departamento: 'Operativos', usoAutomovil: 'opcional' },
  // La gasolina va aqui: esta subcategoria pide vehiculo, kilometraje y foto del odometro.
  { nombre: 'Transporte y combustible', departamento: 'Operativos', usoAutomovil: 'obligatorio', exigeKilometraje: true },
  { nombre: 'Sueldos y nomina', departamento: 'Recursos Humanos' },
  { nombre: 'Papeleria e insumos de oficina', departamento: 'Administrativos' },
  { nombre: 'Publicidad y marketing', departamento: 'Administrativos' },
  { nombre: 'Honorarios profesionales', departamento: 'Administrativos' },
  { nombre: 'Limpieza', departamento: 'Administrativos' },
  { nombre: 'Impuestos y contribuciones', departamento: 'Financieros' },
  { nombre: 'Seguros', departamento: 'Financieros' },
  { nombre: 'Comisiones bancarias', departamento: 'Financieros' },
  { nombre: 'Otros gastos', departamento: 'Administrativos' },
];

// Formas de pago validas de un gasto. "tarjeta" es de debito (cuenta del
// negocio); "tarjeta_credito" es la tarjeta de credito del negocio: el
// gasto cuenta como gasto pero no mueve banco ni efectivo -- forma una deuda
// que se paga despues con un pago de tarjeta (tarjetaCredito.service.ts).
export const METODOS_PAGO_GASTO = ['efectivo', 'transferencia', 'tarjeta', 'cheque', 'tarjeta_credito'] as const;

export class MetodoPagoInvalidoError extends Error {
  constructor() {
    super('La forma de pago no es válida. Elige efectivo, transferencia, tarjeta de débito, cheque o tarjeta de crédito.');
  }
}

export function validarMetodoPago(metodoPago: unknown) {
  if (typeof metodoPago !== 'string' || !(METODOS_PAGO_GASTO as readonly string[]).includes(metodoPago)) {
    throw new MetodoPagoInvalidoError();
  }
}

// Transferencia, tarjeta (de debito, de la cuenta del negocio) y cheque
// salen del saldo de banco; efectivo sale de caja. tarjeta_credito no sale
// de ninguno de los dos (ver METODOS_PAGO_GASTO).
function saleDelBanco(metodoPago: string) {
  return metodoPago === 'transferencia' || metodoPago === 'tarjeta' || metodoPago === 'cheque';
}

export async function listarCategoriasGasto() {
  const existentes = await prisma.categoriaGasto.count();
  if (existentes === 0) {
    await prisma.categoriaGasto.createMany({ data: CATEGORIAS_DEFAULT });
  }

  return prisma.categoriaGasto.findMany({
    orderBy: [{ departamento: 'asc' }, { nombre: 'asc' }],
    include: { _count: { select: { gastos: true } } },
  });
}

/**
 * Renombra una subcategoria, la cambia de categoria (departamento) o la
 * oculta/muestra. No se borran: los gastos ya registrados las usan.
 */
export async function actualizarCategoriaGasto(
  id: string,
  cambios: { nombre?: string; departamento?: string; activa?: boolean; usoAutomovil?: UsoAutomovil }
) {
  return prisma.categoriaGasto.update({
    where: { id },
    data: {
      ...(cambios.nombre !== undefined ? { nombre: cambios.nombre } : {}),
      ...(cambios.departamento !== undefined ? { departamento: cambios.departamento } : {}),
      ...(cambios.activa !== undefined ? { activa: cambios.activa } : {}),
      ...(cambios.usoAutomovil !== undefined ? { usoAutomovil: cambios.usoAutomovil } : {}),
    },
    include: { _count: { select: { gastos: true } } },
  });
}

export async function crearCategoriaGasto(nombre: string, departamento: string) {
  return prisma.categoriaGasto.create({
    data: { nombre, departamento },
  });
}

// ---------- AUTOMOVILES ----------

export const USOS_AUTOMOVIL = ['no', 'opcional', 'obligatorio'] as const;
export type UsoAutomovil = (typeof USOS_AUTOMOVIL)[number];

export async function listarAutomoviles() {
  return prisma.automovil.findMany({
    orderBy: [{ activo: 'desc' }, { nombre: 'asc' }],
    include: { _count: { select: { gastos: true } } },
  });
}

export async function crearAutomovil(nombre: string, placas?: string, sinOdometro = false) {
  return prisma.automovil.create({
    data: { nombre, placas: placas || null, sinOdometro },
    include: { _count: { select: { gastos: true } } },
  });
}

export async function actualizarAutomovil(
  id: string,
  cambios: { nombre?: string; placas?: string | null; activo?: boolean; sinOdometro?: boolean }
) {
  return prisma.automovil.update({
    where: { id },
    data: {
      ...(cambios.nombre !== undefined ? { nombre: cambios.nombre } : {}),
      ...(cambios.placas !== undefined ? { placas: cambios.placas || null } : {}),
      ...(cambios.activo !== undefined ? { activo: cambios.activo } : {}),
      ...(cambios.sinOdometro !== undefined ? { sinOdometro: cambios.sinOdometro } : {}),
    },
    include: { _count: { select: { gastos: true } } },
  });
}

/**
 * Gasolina (y cualquier subcategoria con exigeKilometraje): el kilometraje del
 * odometro y su foto son obligatorios. Funcion pura: devuelve el kilometraje
 * como entero, o null si la subcategoria no lo pide y no vino. Un vehiculo sin
 * odometro (sinOdometro) nunca lo pide, y si llega se ignora.
 */
export class KilometrajeGastoError extends Error {
  constructor(
    public code: 'KILOMETRAJE_REQUERIDO' | 'FOTO_KILOMETRAJE_REQUERIDA' | 'KILOMETRAJE_INVALIDO',
    mensaje: string
  ) {
    super(mensaje);
  }
}

export function validarKilometrajeGasto(
  exigeKilometraje: boolean,
  kilometraje: unknown,
  fotoKilometrajeKey: string | null | undefined,
  sinOdometro = false
): number | null {
  if (sinOdometro) return null;
  const vacio = kilometraje === undefined || kilometraje === null || kilometraje === '';
  if (vacio) {
    if (exigeKilometraje) {
      throw new KilometrajeGastoError('KILOMETRAJE_REQUERIDO', 'Escribe el kilometraje del odómetro.');
    }
    return null;
  }
  const km = Number(kilometraje);
  if (!Number.isInteger(km) || km < 0) {
    throw new KilometrajeGastoError('KILOMETRAJE_INVALIDO', 'El kilometraje debe ser un número entero.');
  }
  if (exigeKilometraje && !fotoKilometrajeKey) {
    throw new KilometrajeGastoError('FOTO_KILOMETRAJE_REQUERIDA', 'Falta la foto del odómetro.');
  }
  return km;
}

export class AutomovilRequeridoError extends Error {
  constructor() {
    super('Elige el automóvil al que corresponde este gasto.');
  }
}

/**
 * Segun la subcategoria: "obligatorio" exige automovil, "opcional" lo
 * acepta si viene, "no" lo ignora (null) para no dejar automoviles
 * colgados en gastos de otras subcategorias.
 */
async function automovilParaCategoria(
  tx: Prisma.TransactionClient,
  categoriaId: string,
  automovilId: string | null | undefined
) {
  const categoria = await tx.categoriaGasto.findUniqueOrThrow({ where: { id: categoriaId } });
  if (categoria.usoAutomovil === 'obligatorio') {
    if (!automovilId) throw new AutomovilRequeridoError();
    return automovilId;
  }
  if (categoria.usoAutomovil === 'opcional') return automovilId || null;
  return null;
}

export interface FiltrosHistorialGastos {
  periodo?: string; // dia | ayer | antier | semana | semana_pasada | hace_2_semanas | hace_3_semanas | mes | anio | rango | todos
  desde?: string;
  hasta?: string;
  categoriaId?: string;
  proveedorId?: string;
  metodoPago?: string; // efectivo | transferencia | tarjeta | cheque | tarjeta_credito
  automovilId?: string;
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

function obtenerRangoGastos(periodo: string, desde?: string, hasta?: string) {
  const hoy = new Date();
  const inicio = new Date(hoy);
  const fin = new Date(hoy);

  switch (periodo) {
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
    case 'todos':
      inicio.setFullYear(2000, 0, 1);
      inicio.setHours(0, 0, 0, 0);
      fin.setFullYear(2100, 0, 1);
      fin.setHours(23, 59, 59, 999);
      break;
    case 'mes':
    default:
      inicio.setDate(1);
      inicio.setHours(0, 0, 0, 0);
      fin.setHours(23, 59, 59, 999);
      break;
  }

  return { inicio, fin };
}

/**
 * Regla de negocio: cualquier usuario puede registrar un gasto sin
 * autorizacion previa, pero solo ve los propios. Solo el administrador
 * (o quien tenga puedeVerGastosTodos) ve los de todos.
 *
 * Sin filtros (el default), se comporta igual que antes -- todos los
 * gastos, sin restriccion de fecha ("todos"). Con filtros, sirve como el
 * reporte de gastos: por periodo/rango de fechas, categoria, proveedor y
 * metodo de pago.
 */
export async function listarGastos(
  usuario: { id: string; rolBase: string; permisos: { puedeVerGastosTodos: boolean } | null },
  filtros: FiltrosHistorialGastos = {}
) {
  const puedeVerTodos = usuario.rolBase === 'administrador' || usuario.permisos?.puedeVerGastosTodos;
  const { inicio, fin } = obtenerRangoGastos(filtros.periodo || 'todos', filtros.desde, filtros.hasta);

  return prisma.gasto.findMany({
    where: {
      ...(puedeVerTodos ? {} : { registradoPorId: usuario.id }),
      fecha: { gte: inicio, lte: fin },
      ...(filtros.categoriaId ? { categoriaId: filtros.categoriaId } : {}),
      ...(filtros.proveedorId ? { proveedorId: filtros.proveedorId } : {}),
      ...(filtros.metodoPago ? { metodoPago: filtros.metodoPago } : {}),
      ...(filtros.automovilId ? { automovilId: filtros.automovilId } : {}),
    },
    include: { categoria: true, registradoPor: true, proveedor: true, automovil: true },
    orderBy: { fecha: 'desc' },
  });
}

/**
 * Proveedores que ya se han usado en gastos (no cancelados), del mas usado
 * al menos usado -- empate: el usado mas recientemente primero. Son las
 * sugerencias del buscador de proveedor al capturar un gasto.
 */
export async function proveedoresUsadosEnGastos() {
  const usos = await prisma.gasto.groupBy({
    by: ['proveedorId'],
    where: { cancelado: false, proveedorId: { not: null } },
    _count: { _all: true },
    _max: { fecha: true },
  });
  const ids = usos.map((u) => u.proveedorId!).filter(Boolean);
  const proveedores = await prisma.proveedor.findMany({ where: { id: { in: ids } } });
  const porId = new Map(usos.map((u) => [u.proveedorId!, u]));
  return proveedores.sort((a, b) => {
    const ua = porId.get(a.id)!;
    const ub = porId.get(b.id)!;
    if (ub._count._all !== ua._count._all) return ub._count._all - ua._count._all;
    return (ub._max.fecha?.getTime() ?? 0) - (ua._max.fecha?.getTime() ?? 0);
  });
}

/**
 * registradoPorId ya no viene del body: lo decide el backend a partir de
 * la sesion activa (req.usuario.id). proveedorId es obligatorio para
 * gastos nuevos (se exige en la ruta); el campo queda opcional en la base
 * porque los gastos de antes de este cambio pueden no tenerlo.
 */
export async function crearGasto(input: {
  categoriaId: string;
  registradoPorId: string;
  proveedorId: string;
  automovilId?: string;
  concepto: string;
  monto: number;
  metodoPago: string;
  fotoComprobanteKey: string;
  // Kilometraje del odometro y su foto: obligatorios si la subcategoria lo
  // exige (ej. Gasolina). Si el gasto va ligado a un automovil, sube su odometro.
  kilometraje?: unknown;
  fotoKilometrajeKey?: string | null;
  // Solo el administrador puede elegir un dia distinto de hoy para el
  // gasto (ver validacion en la ruta) -- si no se manda, aplica hoy
  // (default(now()) del modelo).
  fecha?: Date;
}) {
  validarMetodoPago(input.metodoPago);
  const { resultado, automovilId: automovilConOdometro } = await prisma.$transaction(async (tx) => {
    if (saleDelBanco(input.metodoPago)) {
      await verificarSaldoBancoSuficiente(tx, input.monto);
    }

    const categoria = await tx.categoriaGasto.findUniqueOrThrow({ where: { id: input.categoriaId } });
    const automovilId = await automovilParaCategoria(tx, input.categoriaId, input.automovilId);
    const auto = automovilId ? await tx.automovil.findUniqueOrThrow({ where: { id: automovilId } }) : null;
    const kilometraje = validarKilometrajeGasto(
      categoria.exigeKilometraje,
      input.kilometraje,
      input.fotoKilometrajeKey,
      auto?.sinOdometro
    );
    if (categoria.exigeKilometraje && !automovilId) throw new AutomovilRequeridoError();

    // Odometro: el gasto no puede traer un kilometraje menor al que ya tiene el vehiculo.
    let kmGuardado: number | null = null;
    if (kilometraje !== null && auto) {
      if (kilometraje < auto.kilometraje) throw new KilometrajeMenorError(auto.kilometraje);
      if (kilometraje > auto.kilometraje) {
        await tx.automovil.update({ where: { id: auto.id }, data: { kilometraje } });
      }
      kmGuardado = kilometraje;
    }

    const gasto = await tx.gasto.create({
      data: {
        ...input,
        automovilId,
        kilometraje: kmGuardado,
        fotoKilometrajeKey: kmGuardado !== null ? input.fotoKilometrajeKey ?? null : null,
      },
      include: { categoria: true, registradoPor: true, proveedor: true, automovil: true },
    });

    if (saleDelBanco(input.metodoPago)) {
      await tx.configuracion.upsert({
        where: { id: 'singleton' },
        update: { saldoBancoActual: { decrement: input.monto } },
        create: { id: 'singleton', saldoBancoActual: -input.monto },
      });
    } else if (input.metodoPago === 'efectivo') {
      await tx.configuracion.upsert({
        where: { id: 'singleton' },
        update: { saldoEfectivoActual: { decrement: input.monto } },
        create: { id: 'singleton', saldoEfectivoActual: -input.monto },
      });
    }

    // Si el gasto se registro con un dia pasado que ya tiene corte de
    // caja guardado, ese corte quedaria con el gastosDia viejo para
    // siempre si no se recalcula aqui mismo.
    const corteRecalculado = input.fecha ? await recalcularCorteSiExiste(input.fecha, tx) : null;

    return {
      resultado: { gasto, corteRecalculado },
      automovilId: kmGuardado !== null ? automovilId : null,
    };
  });

  // Fuera de la transaccion: si el odometro subio, revisa servicios y avisa.
  if (automovilConOdometro) await evaluarAlertasAutomovil(automovilConOdometro);
  return resultado;
}

export class GastoYaCanceladoError extends Error {
  constructor() {
    super('Este gasto ya estaba cancelado.');
  }
}

/**
 * Cancela un gasto (por ejemplo, si se capturo mal). No se borra --
 * queda marcado como cancelado, para poder auditar despues, y se excluye
 * de los totales de corte de caja y dashboard.
 *
 * Si el gasto es de un dia distinto al de hoy, cancelarlo requiere
 * autorizacion por telefono+PIN de un administrador, igual que con
 * ventas y compras.
 */
export async function cancelarGasto(
  gastoId: string,
  solicitadoPorId: string,
  ctx: ContextoAutorizacion
) {
  const gastoActual = await prisma.gasto.findUniqueOrThrow({ where: { id: gastoId } });
  if (gastoActual.cancelado) {
    throw new GastoYaCanceladoError();
  }

  const autorizadoPorId = await autorizarCancelacion([gastoActual.fecha], ctx, { objeto: 'gasto', id: gastoActual.id, monto: Number(gastoActual.monto), fecha: gastoActual.fecha });

  return prisma.$transaction(async (tx) => {
    // Se marca como cancelado PRIMERO, solo si todavia no lo estaba: si
    // llegan dos cancelaciones a la vez (doble clic), la segunda espera el
    // candado de la fila, no encuentra nada que marcar y se rechaza -- en
    // vez de regresar el dinero dos veces.
    const marcado = await tx.gasto.updateMany({
      where: { id: gastoId, cancelado: false },
      data: { cancelado: true, canceladoEn: new Date(), canceladoPorId: solicitadoPorId, autorizadoPorId },
    });
    if (marcado.count === 0) throw new GastoYaCanceladoError();

    if (saleDelBanco(gastoActual.metodoPago)) {
      await tx.configuracion.upsert({
        where: { id: 'singleton' },
        update: { saldoBancoActual: { increment: Number(gastoActual.monto) } },
        create: { id: 'singleton', saldoBancoActual: Number(gastoActual.monto) },
      });
    } else if (gastoActual.metodoPago === 'efectivo') {
      await tx.configuracion.upsert({
        where: { id: 'singleton' },
        update: { saldoEfectivoActual: { increment: Number(gastoActual.monto) } },
        create: { id: 'singleton', saldoEfectivoActual: Number(gastoActual.monto) },
      });
    }

    const gasto = await tx.gasto.findUniqueOrThrow({
      where: { id: gastoId },
      include: { categoria: true, registradoPor: true, proveedor: true, automovil: true },
    });

    // Cancelar excluye el gasto del gastosDia del dia -- si ese dia ya
    // tiene corte guardado, se recalcula (ver recalcularCorteSiExiste).
    const corteRecalculado = await recalcularCorteSiExiste(gastoActual.fecha, tx);

    return { gasto, corteRecalculado };
  });
}

/**
 * Edita un gasto ya registrado (solo administrador, ver ruta). Si cambia
 * el monto o el metodo de pago, revierte el efecto que tuvo el monto
 * anterior sobre el saldo de caja/banco y aplica el nuevo -- si no, los
 * saldos quedarian descuadrados (el gasto original ya se habia
 * descontado al crearlo).
 */
export async function actualizarGasto(
  gastoId: string,
  cambios: {
    categoriaId?: string;
    proveedorId?: string | null;
    automovilId?: string | null;
    concepto?: string;
    monto?: number;
    metodoPago?: string;
    fecha?: Date;
    kilometraje?: number | null;
  }
) {
  if (cambios.metodoPago !== undefined) validarMetodoPago(cambios.metodoPago);
  return prisma.$transaction(async (tx) => {
    const actual = await tx.gasto.findUniqueOrThrow({ where: { id: gastoId } });
    if (actual.cancelado) {
      throw new GastoYaCanceladoError();
    }

    const montoAnterior = Number(actual.monto);
    const montoNuevo = cambios.monto ?? montoAnterior;
    const metodoNuevo = cambios.metodoPago ?? actual.metodoPago;
    const cambioAfectaSaldos = montoNuevo !== montoAnterior || metodoNuevo !== actual.metodoPago;

    if (cambioAfectaSaldos) {
      if (saleDelBanco(metodoNuevo)) {
        // El saldo de banco ya trae descontado el monto anterior si el
        // metodo anterior tambien era transferencia -- se lo regresamos
        // antes de validar, para no rechazar un ajuste que en realidad
        // no aumenta lo comprometido.
        const saldoDisponible =
          Number((await tx.configuracion.findUnique({ where: { id: 'singleton' } }))?.saldoBancoActual ?? 0) +
          (saleDelBanco(actual.metodoPago) ? montoAnterior : 0);
        if (montoNuevo > saldoDisponible) {
          throw new SaldoBancoInsuficienteError(montoNuevo, saldoDisponible);
        }
      }

      if (saleDelBanco(actual.metodoPago)) {
        await tx.configuracion.upsert({
          where: { id: 'singleton' },
          update: { saldoBancoActual: { increment: montoAnterior } },
          create: { id: 'singleton', saldoBancoActual: montoAnterior },
        });
      } else if (actual.metodoPago === 'efectivo') {
        await tx.configuracion.upsert({
          where: { id: 'singleton' },
          update: { saldoEfectivoActual: { increment: montoAnterior } },
          create: { id: 'singleton', saldoEfectivoActual: montoAnterior },
        });
      }

      if (saleDelBanco(metodoNuevo)) {
        await tx.configuracion.upsert({
          where: { id: 'singleton' },
          update: { saldoBancoActual: { decrement: montoNuevo } },
          create: { id: 'singleton', saldoBancoActual: -montoNuevo },
        });
      } else if (metodoNuevo === 'efectivo') {
        await tx.configuracion.upsert({
          where: { id: 'singleton' },
          update: { saldoEfectivoActual: { decrement: montoNuevo } },
          create: { id: 'singleton', saldoEfectivoActual: -montoNuevo },
        });
      }
    }

    // Se revisa el automovil cuando cambia la subcategoria o el automovil:
    // la subcategoria final decide si hace falta.
    const revisarAutomovil = cambios.categoriaId !== undefined || cambios.automovilId !== undefined;
    const automovilId = revisarAutomovil
      ? await automovilParaCategoria(
          tx,
          cambios.categoriaId ?? actual.categoriaId,
          cambios.automovilId !== undefined ? cambios.automovilId : actual.automovilId
        )
      : undefined;

    // Gasolina (subcategoria final con exigeKilometraje): el kilometraje es
    // obligatorio -- si el gasto no lo tiene, hay que escribirlo para guardar.
    // Excepcion: los vehiculos sin odometro no lo piden.
    const categoriaFinal = await tx.categoriaGasto.findUniqueOrThrow({
      where: { id: cambios.categoriaId ?? actual.categoriaId },
    });
    const automovilFinalId = automovilId !== undefined ? automovilId : actual.automovilId;
    const autoFinal = automovilFinalId
      ? await tx.automovil.findUniqueOrThrow({ where: { id: automovilFinalId } })
      : null;
    const sinOdometro = autoFinal?.sinOdometro ?? false;
    // Si el gasto pasa a un vehiculo sin odometro, el km que traia era de otro.
    const kilometrajeCambio = sinOdometro
      ? automovilFinalId !== actual.automovilId ? null : undefined
      : cambios.kilometraje;
    let odometroNuevo: { automovilId: string; kilometraje: number } | null = null;
    if (categoriaFinal.exigeKilometraje && !sinOdometro) {
      const km = cambios.kilometraje !== undefined ? cambios.kilometraje : actual.kilometraje;
      if (km === null || km === undefined) {
        throw new KilometrajeGastoError('KILOMETRAJE_REQUERIDO', 'Escribe el kilometraje del odómetro: un gasto de gasolina no se guarda sin él.');
      }
      const kmNum = Number(km);
      if (!Number.isInteger(kmNum) || kmNum < 0) {
        throw new KilometrajeGastoError('KILOMETRAJE_INVALIDO', 'El kilometraje debe ser un número entero.');
      }
      if (!automovilFinalId) throw new AutomovilRequeridoError();
      // Minimo: el mayor kilometraje que ya tiene el vehiculo por otros gastos o servicios.
      const [otrosGastos, servicios] = await Promise.all([
        tx.gasto.aggregate({
          where: { automovilId: automovilFinalId, id: { not: gastoId }, kilometraje: { not: null } },
          _max: { kilometraje: true },
        }),
        tx.mantenimientoAutomovil.aggregate({
          where: { automovilId: automovilFinalId, kilometraje: { not: null } },
          _max: { kilometraje: true },
        }),
      ]);
      const minimo = Math.max(otrosGastos._max.kilometraje ?? 0, servicios._max.kilometraje ?? 0);
      if (kmNum < minimo) throw new KilometrajeMenorError(minimo);
      odometroNuevo = { automovilId: automovilFinalId, kilometraje: kmNum };
    }
    if (odometroNuevo) {
      await tx.automovil.update({
        where: { id: odometroNuevo.automovilId },
        data: { kilometraje: odometroNuevo.kilometraje },
      });
    }

    const gasto = await tx.gasto.update({
      where: { id: gastoId },
      data: {
        ...(automovilId !== undefined ? { automovilId } : {}),
        ...(kilometrajeCambio !== undefined ? { kilometraje: kilometrajeCambio } : {}),
        ...(cambios.categoriaId !== undefined ? { categoriaId: cambios.categoriaId } : {}),
        ...(cambios.proveedorId !== undefined ? { proveedorId: cambios.proveedorId || null } : {}),
        ...(cambios.concepto !== undefined ? { concepto: cambios.concepto } : {}),
        ...(cambios.monto !== undefined ? { monto: cambios.monto } : {}),
        ...(cambios.metodoPago !== undefined ? { metodoPago: cambios.metodoPago } : {}),
        ...(cambios.fecha !== undefined ? { fecha: cambios.fecha } : {}),
      },
      include: { categoria: true, registradoPor: true, proveedor: true, automovil: true },
    });

    // El monto, metodo de pago o dia del gasto pudieron cambiar -- si el
    // dia nuevo (o el dia de donde salio, si se movio de fecha) ya tiene
    // un corte de caja guardado, se recalcula para que no quede con
    // numeros viejos. Sin esto, un corte ya cerrado nunca se entera de
    // que uno de sus gastos cambio.
    const fechaAnterior = actual.fecha;
    const fechaNueva = gasto.fecha;
    const cortesRecalculados: Date[] = [];
    const recalculadoNuevo = await recalcularCorteSiExiste(fechaNueva, tx);
    if (recalculadoNuevo) cortesRecalculados.push(recalculadoNuevo);
    if (fechaNueva.getTime() !== fechaAnterior.getTime()) {
      const recalculadoAnterior = await recalcularCorteSiExiste(fechaAnterior, tx);
      if (recalculadoAnterior && !cortesRecalculados.some((f) => f.getTime() === recalculadoAnterior.getTime())) {
        cortesRecalculados.push(recalculadoAnterior);
      }
    }

    return { gasto, cortesRecalculados };
  });
}
