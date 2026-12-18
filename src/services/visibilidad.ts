// Visibilidad: lo que puede ver cada quien.
//
// Toda respuesta de /api pasa por aqui antes de salir (ver routes/index.ts).
// Si quien pregunta no tiene permiso para un tipo de dato, sus campos se
// quitan, en cualquier nivel de la respuesta (tambien dentro de listas y
// objetos anidados). Asi una ruta nueva no puede filtrar costos por olvido.
//
// Este modulo solo QUITA campos, nunca agrega: si un servicio ya esconde
// algo por su cuenta, se sigue escondiendo igual.
//
// Si cambia quien ve que, se cambia en la tabla REGLAS y en ningun otro lado.

import type { Request, Response, NextFunction } from 'express';

export interface Lector {
  rolBase: string;
  permisos: {
    puedeVerCostos?: boolean;
    puedeVerUtilidad?: boolean;
  } | null;
}

interface Regla {
  /** Para que el error o la prueba digan que se escondio. */
  dato: string;
  puedeVer: (lector: Lector) => boolean;
  esCampo: (nombre: string) => boolean;
}

const esAdmin = (l: Lector) => l.rolBase === 'administrador';

export const REGLAS: Regla[] = [
  {
    // Costo de lotes, de compras, de lo vendido, y el valor (a costo) de
    // un ajuste de inventario (impactoUtilidad = cantidad x costo).
    dato: 'costos',
    puedeVer: (l) => esAdmin(l) || !!l.permisos?.puedeVerCostos,
    esCampo: (n) => n.startsWith('costo') || n === 'impactoUtilidad',
  },
  {
    dato: 'utilidad',
    puedeVer: (l) => esAdmin(l) || !!l.permisos?.puedeVerUtilidad,
    esCampo: (n) => n.startsWith('utilidad') || n.startsWith('ganancia') || n.startsWith('margen'),
  },
  {
    // Saldo del banco: lo que dice el sistema, lo contado y lo que debia haber;
    // y lo de la tarjeta de credito (lo que se debe y los pagos desde el banco).
    dato: 'banco',
    puedeVer: esAdmin,
    esCampo: (n) =>
      n.startsWith('saldoBanco') ||
      n === 'bancoEsperado' ||
      n === 'deudaTarjetaCredito' ||
      n === 'pagosTarjetaCredito',
  },
  {
    // "Que tan bien le fue al negocio" en el corte: solo el administrador,
    // aunque el usuario tenga permiso de ver utilidad.
    dato: 'resultado del negocio',
    puedeVer: esAdmin,
    esCampo: (n) =>
      n.startsWith('balanza') ||
      n === 'diferenciaCuadre' ||
      n === 'utilidadDia' ||
      n === 'gastosDia' ||
      n === 'valorInventario',
  },
];

/** Que tipos de dato NO puede ver esta persona (vacio = ve todo). */
export function datosOcultos(lector: Lector): string[] {
  return REGLAS.filter((r) => !r.puedeVer(lector)).map((r) => r.dato);
}

function esObjetoSimple(valor: unknown): valor is Record<string, unknown> {
  if (valor === null || typeof valor !== 'object') return false;
  const proto = Object.getPrototypeOf(valor);
  return proto === Object.prototype || proto === null;
}

/**
 * Regresa una copia de `cuerpo` sin los campos que `lector` no puede ver.
 * Fechas, decimales y cualquier objeto que no sea un objeto simple se dejan
 * tal cual (los convierte JSON despues).
 */
export function paraLector<T>(lector: Lector, cuerpo: T): T {
  const reglas = REGLAS.filter((r) => !r.puedeVer(lector));
  if (reglas.length === 0) return cuerpo;
  const oculto = (nombre: string) => reglas.some((r) => r.esCampo(nombre));

  const limpiar = (valor: unknown): unknown => {
    if (Array.isArray(valor)) return valor.map(limpiar);
    if (!esObjetoSimple(valor)) return valor;
    const copia: Record<string, unknown> = {};
    for (const [nombre, v] of Object.entries(valor)) {
      if (oculto(nombre)) continue;
      copia[nombre] = limpiar(v);
    }
    return copia;
  };

  return limpiar(cuerpo) as T;
}

/**
 * Middleware: toda respuesta JSON pasa por paraLector con el usuario de la
 * sesion. Va despues de requireAuth (routes/index.ts).
 */
export function soloLoVisible(req: Request, res: Response, next: NextFunction) {
  const enviar = res.json.bind(res);
  res.json = (cuerpo?: unknown) => enviar(req.usuario ? paraLector(req.usuario, cuerpo) : cuerpo);
  next();
}
