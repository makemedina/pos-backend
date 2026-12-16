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
