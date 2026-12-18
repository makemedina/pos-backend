// Utilidad por cliente: funciones puras (sin base de datos) que agrupan las
// notas ya cargadas. Usa la misma regla de ganancia del dashboard
// (cuentas.ts). Los nombres de campo `costo`, `costoUnitario` y `utilidad`
// son a proposito: el middleware soloLoVisible los quita segun permisos.
import { redondearCentavos } from '../utils/dinero';
import { gananciaDeLoVendido, margenDeItem } from './cuentas';

interface ItemDeNota {
  cantidad: unknown;
  precioUnitario: unknown;
  costoUnitarioSnapshot: unknown;
  lote?: { variante?: { marca?: string | null; producto?: { nombre?: string } } };
}

export interface NotaParaUtilidad {
  id: string;
  folio: number;
  fecha: Date;
  clienteId: string;
  total: unknown;
  cargoDomicilio?: unknown;
  cargoEsUtilidad?: boolean;
  cliente?: { nombre: string };
  items: ItemDeNota[];
}

export interface UtilidadDeCliente {
  clienteId: string;
  nombre: string;
  ventas: number;
  vendido: number;
  costo: number;
  utilidad: number;
}

const num = (v: unknown) => Number(v ?? 0);
const costoDeItem = (i: ItemDeNota) => num(i.costoUnitarioSnapshot) * num(i.cantidad);
const costoDeNota = (n: NotaParaUtilidad) => n.items.reduce((a, i) => a + costoDeItem(i), 0);

export function agruparUtilidadPorCliente(ventas: NotaParaUtilidad[]): UtilidadDeCliente[] {
  const mapa = new Map<string, UtilidadDeCliente>();
  for (const v of ventas) {
    const fila =
      mapa.get(v.clienteId) ??
      { clienteId: v.clienteId, nombre: v.cliente?.nombre ?? '', ventas: 0, vendido: 0, costo: 0, utilidad: 0 };
    fila.ventas += 1;
    fila.vendido = redondearCentavos(fila.vendido + redondearCentavos(num(v.total)));
    fila.costo = redondearCentavos(fila.costo + redondearCentavos(costoDeNota(v)));
    fila.utilidad = redondearCentavos(fila.utilidad + redondearCentavos(gananciaDeLoVendido(v)));
    mapa.set(v.clienteId, fila);
  }
  return [...mapa.values()].sort((a, b) => b.utilidad - a.utilidad || b.vendido - a.vendido);
}

export function detalleUtilidadCliente(cliente: { id: string; nombre: string }, ventas: NotaParaUtilidad[]) {
  let vendido = 0;
  let costo = 0;
  let utilidad = 0;
  const notas = [...ventas]
    .sort((a, b) => new Date(b.fecha).getTime() - new Date(a.fecha).getTime())
    .map((v) => {
      const total = redondearCentavos(num(v.total));
      const costoNota = redondearCentavos(costoDeNota(v));
      const utilidadNota = redondearCentavos(gananciaDeLoVendido(v));
      vendido = redondearCentavos(vendido + total);
      costo = redondearCentavos(costo + costoNota);
      utilidad = redondearCentavos(utilidad + utilidadNota);
      return {
        id: v.id,
        folio: v.folio,
        fecha: new Date(v.fecha).toISOString(),
        total,
        costo: costoNota,
        utilidad: utilidadNota,
        items: v.items.map((i) => ({
          producto: i.lote?.variante?.producto?.nombre ?? '',
          marca: i.lote?.variante?.marca ?? null,
          cantidad: num(i.cantidad),
          precioUnitario: redondearCentavos(num(i.precioUnitario)),
          importe: redondearCentavos(num(i.precioUnitario) * num(i.cantidad)),
          costoUnitario: redondearCentavos(num(i.costoUnitarioSnapshot)),
          costo: redondearCentavos(costoDeItem(i)),
          utilidad: redondearCentavos(margenDeItem(i)),
        })),
      };
    });
  return { cliente: { id: cliente.id, nombre: cliente.nombre }, vendido, costo, utilidad, ventas: notas };
}
