import { prisma } from '../prisma';
import { fechaLocalDesdeString, ZONA_HORARIA } from '../utils/fecha';
import { redondearCentavos } from '../utils/dinero';
import { redondearKg } from './kilos';
import { margenDeItem, cargoComoGanancia } from './cuentas';

// Renglones planos para la pantalla de tabla dinamica: uno por VentaItem
// (mas uno por el cargo a domicilio). El telefono hace las sumas.
// Ojo: las claves "costo" y "utilidad" no se renombran, soloLoVisible
// las quita segun los permisos del usuario.

export interface RenglonTablaDinamica {
  fecha: string;
  folio: number;
  cliente: string;
  ciudad: string;
  tipoCliente: string;
  vendedor: string;
  producto: string;
  categoria: string;
  marca: string;
  formaPago: string;
  kilos: number;
  venta: number;
  costo: number;
  utilidad: number;
}

export interface VentaParaTabla {
  folio: number;
  fecha: Date;
  esCredito: boolean;
  cargoDomicilio?: unknown;
  cargoEsUtilidad?: boolean;
  cliente: { nombre: string; ciudad?: string | null; tipo?: string | null };
  vendedor: { nombre: string };
  items: {
    cantidad: unknown;
    precioUnitario: unknown;
    costoUnitarioSnapshot: unknown;
    lote: {
      variante: {
        marca: string;
        producto: { nombre: string; categoria?: { nombre: string } | null };
      };
    };
  }[];
}

const DIAS_MAXIMOS = 400;

// "YYYY-MM-DD" en la zona horaria de la sucursal.
export function fechaLocalString(fecha: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONA_HORARIA,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(fecha);
}

function parseDate(valor: string | undefined): Date | null {
  if (!valor || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return null;
  const d = fechaLocalDesdeString(valor);
  if (isNaN(d.getTime())) return null;
  // Rechaza fechas que el constructor "corrige" (2026-02-31).
  const [anio, mes, dia] = valor.split('-').map(Number);
  if (d.getFullYear() !== anio || d.getMonth() + 1 !== mes || d.getDate() !== dia) return null;
  return d;
}

/** Valida el rango; devuelve el error en espanol o las fechas de inicio y fin. */
export function validarRango(
  desde: string | undefined,
  hasta: string | undefined
): { error: string } | { inicio: Date; fin: Date } {
  if (!desde || !hasta) return { error: 'Faltan las fechas desde y hasta' };
  const ini = parseDate(desde);
  const fi = parseDate(hasta);
  if (!ini || !fi) return { error: 'Las fechas deben tener el formato AAAA-MM-DD y ser validas' };
  if (ini.getTime() > fi.getTime()) return { error: 'La fecha desde no puede ser mayor que hasta' };
  const dias = Math.round((fi.getTime() - ini.getTime()) / 86400000) + 1;
  if (dias > DIAS_MAXIMOS) return { error: `El rango no puede pasar de ${DIAS_MAXIMOS} dias` };
  const inicio = new Date(ini);
  inicio.setHours(0, 0, 0, 0);
  const fin = new Date(fi);
  fin.setHours(23, 59, 59, 999);
  return { inicio, fin };
}

/** Convierte ventas ya cargadas en renglones planos (sin Prisma). */
export function armarRenglones(
  ventas: VentaParaTabla[],
  formatoFecha: (f: Date) => string = fechaLocalString
): RenglonTablaDinamica[] {
  const renglones: RenglonTablaDinamica[] = [];
  for (const v of ventas) {
    const base = {
      fecha: formatoFecha(v.fecha),
      folio: v.folio,
      cliente: v.cliente.nombre,
      ciudad: v.cliente.ciudad ?? 'Sin ciudad',
      tipoCliente: v.cliente.tipo ?? 'sin clasificar',
      vendedor: v.vendedor.nombre,
      formaPago: v.esCredito ? 'Crédito' : 'Contado',
    };
    for (const it of v.items) {
      const prod = it.lote.variante.producto;
      const cant = Number(it.cantidad);
      renglones.push({
        ...base,
        producto: prod.nombre,
        categoria: prod.categoria?.nombre ?? 'Sin categoría',
        marca: it.lote.variante.marca,
        kilos: redondearKg(cant),
        venta: redondearCentavos(Number(it.precioUnitario) * cant),
        costo: redondearCentavos(Number(it.costoUnitarioSnapshot) * cant),
        utilidad: redondearCentavos(margenDeItem(it)),
      });
    }
    const cargo = Number(v.cargoDomicilio ?? 0);
    if (cargo > 0) {
      renglones.push({
        ...base,
        producto: 'Servicio a domicilio',
        categoria: 'Servicio a domicilio',
        marca: '—',
        kilos: 0,
        venta: redondearCentavos(cargo),
        costo: 0,
        utilidad: redondearCentavos(cargoComoGanancia(v)),
      });
    }
  }
  return renglones;
}

interface UsuarioTabla {
  id: string;
  rolBase: string;
  permisos: { puedeVerUtilidad?: boolean; puedeVerCarteraGeneral?: boolean } | null;
}

// Misma regla que /historial/ventas: administrador, puedeVerUtilidad o
// puedeVerCarteraGeneral ven todas las ventas; los demas solo las suyas.
export function veTodasLasVentas(usuario: UsuarioTabla): boolean {
  return (
    usuario.rolBase === 'administrador' ||
    !!usuario.permisos?.puedeVerUtilidad ||
    !!usuario.permisos?.puedeVerCarteraGeneral
  );
}

/** Carga las ventas del rango y devuelve los renglones. */
export async function obtenerTablaDinamica(inicio: Date, fin: Date, usuario: UsuarioTabla) {
  const verTodas = veTodasLasVentas(usuario);
  const ventas = await prisma.venta.findMany({
    where: {
      cancelada: false,
      fecha: { gte: inicio, lte: fin },
      ...(verTodas ? {} : { vendedorId: usuario.id }),
    },
    orderBy: { fecha: 'asc' },
    select: {
      folio: true,
      fecha: true,
      esCredito: true,
      cargoDomicilio: true,
      cargoEsUtilidad: true,
      cliente: { select: { nombre: true, ciudad: true, tipo: true } },
      vendedor: { select: { nombre: true } },
      items: {
        select: {
          cantidad: true,
          precioUnitario: true,
          costoUnitarioSnapshot: true,
          lote: {
            select: {
              variante: {
                select: {
                  marca: true,
                  producto: { select: { nombre: true, categoria: { select: { nombre: true } } } },
                },
              },
            },
          },
        },
      },
    },
  });
  return armarRenglones(ventas);
}
