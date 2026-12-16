// Autorizacion: quien puede dar permiso para algo que lo necesita, y como.
//
// Lo usan vender bajo costo, ajustar inventario, corregir renglones y
// cancelar algo de un dia anterior (o con el corte cerrado).
//
// Reglas (decididas con el dueño el 2026-12-15):
//  - Quien puede autorizar (administrador o permiso puedeAutorizar) no pide
//    permiso: su propia accion queda autorizada por el.
//  - Los demas no pueden hacer la accion directo: el servidor crea una
//    SolicitudAutorizacion con el detalle y avisa a quienes pueden aprobar.
//    Ellos aprueban o rechazan desde su celular, o generan un codigo de 6
//    numeros (para cuando la aprobacion no le llega al vendedor).
//  - Una aprobacion o un codigo sirve UNA vez y SOLO para esa misma accion
//    (misma huella). Si cambia el precio, la cantidad o el producto, no vale.
//  - Todo caduca en 10 minutos. 5 codigos equivocados bloquean 15 minutos.
//  - El PIN de entrada ya no autoriza nada.
//
// Cada paso queda en la bitacora de seguridad (autorizacion.*).

import crypto from 'crypto';
import { prisma } from '../prisma';
import { enviarPush } from './push.service';
import { registrarEvento } from './bitacora.service';
import { verificarBloqueo, registrarIntentoFallido, limpiarIntentos } from './loginLimiter';

export const MINUTOS_VIGENCIA = 10;
const VIGENCIA_MS = MINUTOS_VIGENCIA * 60 * 1000;

export type TipoAccion = 'venta_bajo_costo' | 'cancelacion' | 'ajuste_inventario' | 'correccion';

export interface Solicitante {
  id: string;
  nombre: string;
  rolBase: string;
  permisos: { puedeAutorizar?: boolean } | null;
}

/** Lo que el celular manda de vuelta despues de que le aprobaron (o le dictaron el codigo). */
export interface Credencial {
  solicitudId: string;
  codigo?: string;
}

export interface ContextoAutorizacion {
  solicitante: Solicitante;
  credencial?: Credencial;
}

export interface Accion {
  tipo: TipoAccion;
  /** Lo que identifica la accion exacta. Si cambia, la aprobacion no vale. */
  exacta: unknown;
  /** Lo que lee quien aprueba. Sin costos: esos van en detalle (los filtra Visibilidad). */
  descripcion: string;
  detalle?: Record<string, unknown>;
}

/** Falta la autorizacion: la ruta crea la solicitud y avisa (ver responderSiFaltaAutorizacion). */
export class AutorizacionNecesariaError extends Error {
  constructor(public accion: Accion, public solicitante: Solicitante, aviso?: string) {
    super(aviso ?? 'Esto necesita autorización de un administrador.');
  }
}

/** Se pidio, pero no se puede usar: rechazada, codigo mal, ya usada, bloqueado. */
export class AutorizacionRechazadaError extends Error {}

export function puedeAutorizar(u: { rolBase: string; permisos: { puedeAutorizar?: boolean } | null }) {
  return u.rolBase === 'administrador' || !!u.permisos?.puedeAutorizar;
}

/** JSON con las llaves ordenadas: el mismo objeto siempre da la misma huella. */
function canonico(valor: unknown): string {
  if (Array.isArray(valor)) return `[${valor.map(canonico).join(',')}]`;
  if (valor && typeof valor === 'object' && !(valor instanceof Date)) {
    const llaves = Object.keys(valor as object).filter((k) => (valor as any)[k] !== undefined).sort();
    return `{${llaves.map((k) => `${JSON.stringify(k)}:${canonico((valor as any)[k])}`).join(',')}}`;
  }
  return JSON.stringify(valor instanceof Date ? valor.toISOString() : valor);
}

export function huellaDe(accion: Pick<Accion, 'tipo' | 'exacta'>): string {
  return crypto.createHash('sha256').update(`${accion.tipo}|${canonico(accion.exacta)}`).digest('hex');
}

function hashCodigo(solicitudId: string, codigo: string) {
  return crypto.createHash('sha256').update(`${solicitudId}|${codigo.trim()}`).digest('hex');
}

const claveBloqueo = (usuarioId: string) => `codigo-autorizacion:${usuarioId}`;

/**
 * El punto donde una accion pide permiso. Regresa el id de quien autorizo
 * (para guardarlo en la nota, el ajuste o la cancelacion). Si falta o no
 * sirve, lanza AutorizacionNecesariaError o AutorizacionRechazadaError.
 */
export async function exigirAutorizacion(ctx: ContextoAutorizacion, accion: Accion): Promise<string> {
  const { solicitante, credencial } = ctx;
  if (puedeAutorizar(solicitante)) return solicitante.id;
  if (!credencial?.solicitudId) throw new AutorizacionNecesariaError(accion, solicitante);

  const s = await prisma.solicitudAutorizacion.findUnique({ where: { id: credencial.solicitudId } });
  if (!s || s.solicitadoPorId !== solicitante.id || s.tipo !== accion.tipo || s.huella !== huellaDe(accion)) {
    throw new AutorizacionNecesariaError(
      accion,
      solicitante,
      'Cambió lo que se iba a hacer: se pidió una autorización nueva.'
    );
  }
  if (s.estado === 'rechazada') throw new AutorizacionRechazadaError('Rechazaron esta solicitud.');
  if (s.estado === 'usada') throw new AutorizacionRechazadaError('Esta autorización ya se usó. Pide otra.');

  const ahora = new Date();
  let aprobadorId: string;

  if (credencial.codigo) {
    const minutos = verificarBloqueo(claveBloqueo(solicitante.id));
    if (minutos !== null) {
      throw new AutorizacionRechazadaError(
        `Demasiados códigos equivocados. Espera ${minutos} min o pide que te aprueben desde su celular.`
      );
    }
    const valido =
      !!s.codigoHash && !!s.codigoExpira && s.codigoExpira > ahora && s.codigoHash === hashCodigo(s.id, credencial.codigo);
    if (!valido) {
      registrarIntentoFallido(claveBloqueo(solicitante.id));
      await registrarEvento(null, 'autorizacion.codigo_invalido', {
        resultado: 'fallo',
        usuarioId: solicitante.id,
        objetivo: s.id,
      });
      throw new AutorizacionRechazadaError('El código no es válido o ya caducó.');
    }
    limpiarIntentos(claveBloqueo(solicitante.id));
    aprobadorId = s.codigoGeneradoPorId!;
  } else {
    if (s.estado !== 'aprobada') {
      // Sigue pendiente (o caduco): la ruta contesta con la misma solicitud.
      throw new AutorizacionNecesariaError(accion, solicitante, 'Todavía no la aprueban.');
    }
    if (!s.resueltaEn || ahora.getTime() - s.resueltaEn.getTime() > VIGENCIA_MS) {
      throw new AutorizacionRechazadaError('La aprobación caducó (pasaron más de 10 minutos). Pide otra.');
    }
    aprobadorId = s.resueltaPorId!;
  }

  // Se marca usada de forma atomica: si dos envios llegan a la vez, solo uno pasa.
  const { count } = await prisma.solicitudAutorizacion.updateMany({
    where: { id: s.id, estado: { in: ['pendiente', 'aprobada'] } },
    data: { estado: 'usada', usadaEn: ahora, resueltaPorId: aprobadorId, resueltaEn: s.resueltaEn ?? ahora },
  });
  if (count === 0) throw new AutorizacionRechazadaError('Esta autorización ya se usó. Pide otra.');

  await registrarEvento(null, 'autorizacion.usada', {
    usuarioId: solicitante.id,
    objetivo: s.id,
    detalle: { tipo: s.tipo, autorizadoPor: aprobadorId, conCodigo: !!credencial.codigo },
  });
  return aprobadorId;
}

/** Crea la solicitud (o reusa la que ya estaba pendiente para lo mismo) y avisa a quienes pueden aprobar. */
export async function solicitar(accion: Accion, solicitante: Solicitante) {
  const huella = huellaDe(accion);
  const ahora = new Date();
  const existente = await prisma.solicitudAutorizacion.findFirst({
    where: { solicitadoPorId: solicitante.id, huella, estado: { in: ['pendiente', 'aprobada'] }, expiraEn: { gt: ahora } },
    orderBy: { creadaEn: 'desc' },
  });
  if (existente) return existente;

  const solicitud = await prisma.solicitudAutorizacion.create({
    data: {
      tipo: accion.tipo,
      huella,
      descripcion: accion.descripcion,
      detalle: (accion.detalle as any) ?? undefined,
      solicitadoPorId: solicitante.id,
      expiraEn: new Date(ahora.getTime() + VIGENCIA_MS),
    },
  });

  await registrarEvento(null, 'autorizacion.solicitada', {
    usuarioId: solicitante.id,
    objetivo: solicitud.id,
    detalle: { tipo: accion.tipo, descripcion: accion.descripcion },
  });

  const aprobadores = await prisma.usuario.findMany({
    where: {
      activo: true,
      id: { not: solicitante.id },
      OR: [{ rolBase: 'administrador' }, { permisos: { puedeAutorizar: true } }],
    },
    select: { id: true },
  });
  await Promise.all(
    aprobadores.map((a) =>
      enviarPush(a.id, {
        title: '🔐 Piden tu autorización',
        body: `${solicitante.nombre}: ${accion.descripcion}`,
        tag: `autorizacion-${solicitud.id}`,
        url: '/?pantalla=autorizaciones',
      }).catch(() => {})
    )
  );
  return solicitud;
}

// ---------- Lo que hace quien aprueba ----------

export class SolicitudNoDisponibleError extends Error {
  constructor() {
    super('Esta solicitud ya no está pendiente (la resolvió alguien más, se canceló o caducó).');
  }
}

export async function listarPendientes() {
  const pendientes = await prisma.solicitudAutorizacion.findMany({
    where: { estado: 'pendiente', expiraEn: { gt: new Date() } },
    orderBy: { creadaEn: 'desc' },
  });
  const nombres = await nombresDe(pendientes.map((p) => p.solicitadoPorId));
  return pendientes.map((p) => ({
    id: p.id,
    tipo: p.tipo,
    descripcion: p.descripcion,
    detalle: p.detalle,
    solicitadoPor: nombres.get(p.solicitadoPorId) ?? '—',
    creadaEn: p.creadaEn,
    expiraEn: p.expiraEn,
    tieneCodigo: !!p.codigoHash,
  }));
}

async function resolver(id: string, aprobador: Solicitante, estado: 'aprobada' | 'rechazada') {
  if (!puedeAutorizar(aprobador)) throw new AutorizacionRechazadaError('No tienes permiso para autorizar.');
  const ahora = new Date();
  const { count } = await prisma.solicitudAutorizacion.updateMany({
    where: { id, estado: 'pendiente', expiraEn: { gt: ahora } },
    data: { estado, resueltaPorId: aprobador.id, resueltaEn: ahora },
  });
  if (count === 0) throw new SolicitudNoDisponibleError();
  await registrarEvento(null, `autorizacion.${estado}`, { usuarioId: aprobador.id, objetivo: id });
}

export const aprobar = (id: string, aprobador: Solicitante) => resolver(id, aprobador, 'aprobada');
export const rechazar = (id: string, aprobador: Solicitante) => resolver(id, aprobador, 'rechazada');

/** Codigo de 6 numeros, de un solo uso, solo para esta solicitud. Se guarda solo su hash. */
export async function generarCodigo(id: string, aprobador: Solicitante) {
  if (!puedeAutorizar(aprobador)) throw new AutorizacionRechazadaError('No tienes permiso para autorizar.');
  const codigo = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  const ahora = new Date();
  const codigoExpira = new Date(ahora.getTime() + VIGENCIA_MS);
  const { count } = await prisma.solicitudAutorizacion.updateMany({
    where: { id, estado: 'pendiente', expiraEn: { gt: ahora } },
    data: {
      codigoHash: hashCodigo(id, codigo),
      codigoExpira,
      codigoGeneradoPorId: aprobador.id,
      // El vendedor puede tardar en teclearlo: la solicitud vive lo que el codigo.
      expiraEn: codigoExpira,
    },
  });
  if (count === 0) throw new SolicitudNoDisponibleError();
  await registrarEvento(null, 'autorizacion.codigo_generado', { usuarioId: aprobador.id, objetivo: id });
  return { codigo, expiraEn: codigoExpira };
}

// ---------- Lo que ve quien pidio ----------

export async function estadoParaSolicitante(id: string, solicitante: Solicitante) {
  const s = await prisma.solicitudAutorizacion.findUnique({ where: { id } });
  if (!s || s.solicitadoPorId !== solicitante.id) return null;
  const caducada = s.estado === 'pendiente' && s.expiraEn <= new Date();
  const nombres = await nombresDe(s.resueltaPorId ? [s.resueltaPorId] : []);
  return {
    id: s.id,
    estado: caducada ? 'caducada' : s.estado,
    descripcion: s.descripcion,
    expiraEn: s.expiraEn,
    resueltaPor: s.resueltaPorId ? nombres.get(s.resueltaPorId) ?? null : null,
  };
}

export async function cancelarSolicitud(id: string, solicitante: Solicitante) {
  await prisma.solicitudAutorizacion.updateMany({
    where: { id, solicitadoPorId: solicitante.id, estado: 'pendiente' },
    data: { estado: 'cancelada', resueltaEn: new Date() },
  });
}

async function nombresDe(ids: string[]) {
  const usuarios = ids.length
    ? await prisma.usuario.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, nombre: true } })
    : [];
  return new Map(usuarios.map((u) => [u.id, u.nombre]));
}

// ---------- Para las rutas ----------

/** Contexto de autorizacion de una peticion: quien la hace y lo que mando. */
export function contextoDe(req: { usuario?: Solicitante; body?: unknown }): ContextoAutorizacion {
  return { solicitante: req.usuario!, credencial: credencialDe(req.body) };
}

/** Lee la credencial que manda el celular: { autorizacion: { solicitudId, codigo? } }. */
export function credencialDe(body: any): Credencial | undefined {
  const a = body?.autorizacion;
  if (!a || typeof a.solicitudId !== 'string' || !a.solicitudId) return undefined;
  const codigo = typeof a.codigo === 'string' && a.codigo.trim() ? a.codigo.trim() : undefined;
  return { solicitudId: a.solicitudId, codigo };
}

/**
 * En el catch de una ruta: si el error es de autorizacion, contesta y
 * regresa true. Si falta, crea la solicitud aqui (fuera de cualquier
 * transaccion, para que no se pierda si la accion se deshizo).
 */
export async function responderSiFaltaAutorizacion(res: any, err: unknown): Promise<boolean> {
  if (err instanceof AutorizacionNecesariaError) {
    const s = await solicitar(err.accion, err.solicitante);
    res.status(403).json({
      error: err.message,
      code: 'REQUIERE_AUTORIZACION',
      solicitud: { id: s.id, descripcion: s.descripcion, expiraEn: s.expiraEn },
    });
    return true;
  }
  if (err instanceof AutorizacionRechazadaError) {
    res.status(403).json({ error: err.message, code: 'AUTORIZACION_RECHAZADA' });
    return true;
  }
  return false;
}
