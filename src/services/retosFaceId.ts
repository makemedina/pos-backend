// Retos (challenges) de Face ID: el servidor inventa un valor al azar, el
// dispositivo lo firma, y al volver se comprueba que sea el mismo. Asi una
// respuesta capturada no se puede repetir despues.
//
// Se guardan en memoria (igual que loginLimiter.ts): hay una sola replica
// del backend y un reto solo vive 5 minutos, asi que no vale una tabla. Si
// el servidor se reinicia, el usuario solo repite el intento.

const VIGENCIA_MS = 5 * 60 * 1000;
const MAX_RETOS = 1000;

export type TipoReto = 'activar' | 'entrar';

interface Reto {
  tipo: TipoReto;
  usuarioId?: string;
  origen: string;
  expira: number;
}

const retos = new Map<string, Reto>();

function limpiarVencidos(ahora: number) {
  for (const [clave, reto] of retos) {
    if (reto.expira <= ahora) retos.delete(clave);
  }
}

/** Guarda un reto nuevo. Si hay demasiados, tira el mas viejo (el Map conserva el orden de llegada). */
export function guardarReto(
  reto: string,
  datos: { tipo: TipoReto; usuarioId?: string; origen: string }
) {
  const ahora = Date.now();
  limpiarVencidos(ahora);
  retos.set(reto, { ...datos, expira: ahora + VIGENCIA_MS });
  while (retos.size > MAX_RETOS) {
    const masViejo = retos.keys().next().value;
    if (masViejo === undefined) break;
    retos.delete(masViejo);
  }
}

/**
 * Usa un reto: devuelve true solo si existe, no ha vencido y coincide el
 * tipo, el origen y (al activar) el usuario. Se borra SIEMPRE al consumirlo,
 * aunque no coincida o luego falle la verificacion: un reto sirve una vez,
 * y quien adivine un reto ajeno no puede probarlo varias veces.
 */
export function consumirReto(
  reto: string,
  esperado: { tipo: TipoReto; usuarioId?: string; origen: string }
): boolean {
  const guardado = retos.get(reto);
  if (!guardado) return false;
  retos.delete(reto);
  if (guardado.expira <= Date.now()) return false;
  if (guardado.tipo !== esperado.tipo) return false;
  if (guardado.origen !== esperado.origen) return false;
  if (guardado.tipo === 'activar' && guardado.usuarioId !== esperado.usuarioId) return false;
  return true;
}

/** Solo para las pruebas. */
export function _vaciarRetos() {
  retos.clear();
}
