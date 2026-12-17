import type { Prisma } from '@prisma/client';

/**
 * Suma cantidades (kg) en gramos enteros para no arrastrar errores de
 * decimales de number (90.12 + 255.54 = 345.66 exacto). Regresa kg con
 * maximo 3 decimales.
 */
export function sumarKilos(cantidades: (number | string | Prisma.Decimal)[]): number {
  let gramos = 0;
  for (const c of cantidades) gramos += Math.round(Number(c) * 1000);
  return gramos / 1000;
}

export interface KilosDeProducto {
  productoId: string;
  nombre: string;
  kilos: number;
}

/**
 * Agrupa items por producto y suma sus kilos (en gramos enteros). Ordena de
 * mas a menos kilos; a igualdad, por nombre.
 */
export function kilosPorProducto(
  items: { productoId: string; nombre: string; cantidad: number | string | Prisma.Decimal }[],
): KilosDeProducto[] {
  const gramos = new Map<string, { nombre: string; gramos: number }>();
  for (const i of items) {
    const g = Math.round(Number(i.cantidad) * 1000);
    const previo = gramos.get(i.productoId);
    if (previo) previo.gramos += g;
    else gramos.set(i.productoId, { nombre: i.nombre, gramos: g });
  }
  return [...gramos.entries()]
    .map(([productoId, v]) => ({ productoId, nombre: v.nombre, kilos: v.gramos / 1000 }))
    .sort((a, b) => b.kilos - a.kilos || a.nombre.localeCompare(b.nombre));
}

/**
 * Redondea kg a 3 decimales (la precision real de la base, Decimal(10,3)).
 * Quita la basura de punto flotante (106.44999999999999 -> 106.45). El
 * redondeo a 2 decimales se hace en la pantalla.
 */
export function redondearKg(n: number): number {
  return Math.round(n * 1000) / 1000;
}
