import bcrypt from 'bcrypt';
import { createHash, randomBytes } from 'crypto';
import { prisma } from '../prisma';
import { verificarBloqueo, registrarIntentoFallido, limpiarIntentos } from './loginLimiter';

const RONDAS_BCRYPT = 10;
// Ventana deslizante (se renueva en cada peticion mientras se use la app):
// un dia laboral completo, para que no pida iniciar sesion de nuevo si
// la PWA se queda en segundo plano durante una comida o un rato sin usarse.
const DURACION_SESION_HORAS = 12;
// Tope absoluto: aunque se use todos los dias, la sesion muere a los N dias
// de creada y hay que volver a poner el PIN (SOC 2 CC6.1 / ISO 27001 A.8.5).
const MAX_SESION_DIAS = Number(process.env.SESION_MAX_DIAS) || 7;

const ROLES_VALIDOS = ['vendedor', 'administrador'];
const PIN_REGEX = /^\d{4,8}$/;
// Hash de relleno para que un telefono inexistente tarde lo mismo que uno
// real (si no, el tiempo de respuesta delata que usuarios existen).
const HASH_RELLENO = bcrypt.hashSync('relleno-no-es-un-pin', RONDAS_BCRYPT);

export class PinInvalidoError extends Error {
  constructor() {
    super('El PIN debe tener entre 4 y 8 digitos (solo numeros).');
  }
}

export class DatosUsuarioInvalidosError extends Error {}

export function validarPin(pin: unknown): asserts pin is string {
  if (typeof pin !== 'string' || !PIN_REGEX.test(pin)) throw new PinInvalidoError();
}

/** Lo que se guarda en Sesion.token: el SHA-256 del token, nunca el token. */
export function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

function expiracionDeslizante(creadaEn: Date) {
  const deslizante = Date.now() + DURACION_SESION_HORAS * 60 * 60 * 1000;
  const absoluta = creadaEn.getTime() + MAX_SESION_DIAS * 24 * 60 * 60 * 1000;
  return new Date(Math.min(deslizante, absoluta));
}

export interface UsuarioSesion {
  id: string;
  nombre: string;
  telefono: string;
  rolBase: string;
  permisos: {
    puedeVerCostos: boolean;
    puedeRegistrarCompras: boolean;
    puedeVerUtilidad: boolean;
    puedeVerCarteraGeneral: boolean;
    puedeVerGastosTodos: boolean;
    puedeAutorizar: boolean;
    puedeRegistrarPagos: boolean;
  } | null;
}

function mapPermisos(usuario: any): UsuarioSesion['permisos'] {
  if (!usuario.permisos) return null;
  return {
    puedeVerCostos: usuario.permisos.puedeVerCostos,
    puedeRegistrarCompras: usuario.permisos.puedeRegistrarCompras,
    puedeVerUtilidad: usuario.permisos.puedeVerUtilidad,
    puedeVerCarteraGeneral: usuario.permisos.puedeVerCarteraGeneral,
    puedeVerGastosTodos: usuario.permisos.puedeVerGastosTodos,
    puedeAutorizar: usuario.permisos.puedeAutorizar,
    puedeRegistrarPagos: usuario.permisos.puedeRegistrarPagos,
  };
}

export class LoginBloqueadoError extends Error {
  minutosRestantes: number;
  constructor(minutosRestantes: number) {
    super(`Demasiados intentos fallidos. Espera ${minutosRestantes} minuto(s) antes de volver a intentar.`);
    this.minutosRestantes = minutosRestantes;
  }
}

/**
 * Verifica telefono+PIN y, si son correctos, crea una fila nueva en Sesion
 * con un token aleatorio. Ese token es lo unico que el frontend guarda y
 * manda en cada llamada posterior (header Authorization: Bearer <token>).
 *
 * Antes de intentar validar el PIN, se revisa si este identificador esta
 * bloqueado por demasiados intentos fallidos recientes -- el PIN es de
 * solo 4 digitos, asi que sin este limite alguien podria probar todas las
 * combinaciones posibles en minutos.
 */
export async function loginUsuario(
  identificador: string,
  pin: string
): Promise<{ token: string; usuario: UsuarioSesion }> {
  if (typeof identificador !== 'string' || typeof pin !== 'string' || !identificador.trim()) {
    throw new Error('Credenciales invalidas');
  }
  const minutosBloqueado = verificarBloqueo(identificador);
  if (minutosBloqueado !== null) {
    throw new LoginBloqueadoError(minutosBloqueado);
  }

  // Se puede iniciar sesion con el telefono o con el nombre, en el mismo campo.
  const usuario = await prisma.usuario.findFirst({
    where: {
      OR: [
        { telefono: identificador },
        { nombre: { equals: identificador, mode: 'insensitive' } },
      ],
    },
    include: { permisos: true },
  });

  if (!usuario || !usuario.activo) {
    await bcrypt.compare(pin, HASH_RELLENO);
    registrarIntentoFallido(identificador);
    throw new Error('Credenciales invalidas');
  }

  const pinValido = await bcrypt.compare(pin, usuario.pin);
  if (!pinValido) {
    registrarIntentoFallido(identificador);
    throw new Error('Credenciales invalidas');
  }

  limpiarIntentos(identificador);

  return crearSesion(usuario);
}

/**
 * Crea la sesion de un usuario ya verificado (por PIN o por Face ID) y arma
 * lo que recibe el frontend. Es un solo lugar para que los dos caminos de
 * entrada den exactamente lo mismo.
 */
export async function crearSesion(usuario: {
  id: string;
  nombre: string;
  telefono: string;
  rolBase: string;
  permisos: unknown;
}): Promise<{ token: string; usuario: UsuarioSesion }> {
  const token = randomBytes(32).toString('base64url');
  const expiraEn = expiracionDeslizante(new Date());

  await prisma.sesion.create({
    data: { token: hashToken(token), usuarioId: usuario.id, expiraEn },
  });

  return {
    token,
    usuario: {
      id: usuario.id,
      nombre: usuario.nombre,
      telefono: usuario.telefono,
      rolBase: usuario.rolBase,
      permisos: mapPermisos(usuario),
    },
  };
}

/**
 * Comprueba el PIN de un usuario que ya tiene sesion (para pasos delicados,
 * como activar Face ID). Cuenta los fallos igual que el login, con su
 * telefono como identificador: no se puede adivinar el PIN por aqui sin
 * toparse con el mismo bloqueo. Devuelve false si el PIN es incorrecto.
 */
export async function verificarPinPropio(usuarioId: string, pin: unknown): Promise<boolean> {
  const usuario = await prisma.usuario.findUnique({ where: { id: usuarioId } });
  if (!usuario || !usuario.activo) return false;
  const minutosBloqueado = verificarBloqueo(usuario.telefono);
  if (minutosBloqueado !== null) throw new LoginBloqueadoError(minutosBloqueado);

  const valido = typeof pin === 'string' && (await bcrypt.compare(pin, usuario.pin));
  if (!valido) {
    registrarIntentoFallido(usuario.telefono);
    return false;
  }
  limpiarIntentos(usuario.telefono);
  return true;
}

/** Usado por el middleware requireAuth en cada request protegida. */
export async function obtenerUsuarioPorToken(token: string) {
  const tokenHash = hashToken(token);
  const sesion = await prisma.sesion.findUnique({
    where: { token: tokenHash },
    include: { usuario: { include: { permisos: true } } },
  });

  if (!sesion || sesion.expiraEn < new Date()) return null;
  if (!sesion.usuario.activo) return null;

  // Ventana deslizante: cada peticion valida renueva la sesion otras
  // DURACION_SESION_HORAS, sin pasar del tope absoluto de MAX_SESION_DIAS.
  await prisma.sesion.update({
    where: { token: tokenHash },
    data: { expiraEn: expiracionDeslizante(sesion.creadaEn) },
  });

  return {
    id: sesion.usuario.id,
    nombre: sesion.usuario.nombre,
    telefono: sesion.usuario.telefono,
    rolBase: sesion.usuario.rolBase,
    permisos: mapPermisos(sesion.usuario),
  };
}

export async function cerrarSesion(token: string) {
  await prisma.sesion.deleteMany({ where: { token: hashToken(token) } });
}

/** Cierra todas las sesiones de un usuario (menos, si se indica, la actual). */
export async function revocarSesionesUsuario(usuarioId: string, exceptoToken?: string | null) {
  const { count } = await prisma.sesion.deleteMany({
    where: { usuarioId, ...(exceptoToken ? { token: { not: hashToken(exceptoToken) } } : {}) },
  });
  return count;
}

// Autorizar (vender bajo costo, cancelar de dias anteriores, ajustes,
// correcciones) ya NO usa el PIN de entrada: ver services/autorizacion.ts.

export async function listarUsuarios() {
  const usuarios = await prisma.usuario.findMany({
    include: { permisos: true },
    orderBy: { nombre: 'asc' },
  });
  // Nunca se manda el hash del PIN al frontend.
  return usuarios.map(({ pin, ...resto }) => resto);
}

export async function crearUsuario(datos: {
  nombre: string;
  telefono: string;
  pin: string;
  rolBase?: string;
}) {
  validarPin(datos.pin);
  if (typeof datos.nombre !== 'string' || !datos.nombre.trim() || typeof datos.telefono !== 'string' || !datos.telefono.trim()) {
    throw new DatosUsuarioInvalidosError('Nombre y telefono son obligatorios.');
  }
  if (datos.rolBase !== undefined && !ROLES_VALIDOS.includes(datos.rolBase)) {
    throw new DatosUsuarioInvalidosError('Rol invalido.');
  }
  const pinHash = await bcrypt.hash(datos.pin, RONDAS_BCRYPT);

  const usuario = await prisma.usuario.create({
    data: {
      nombre: datos.nombre,
      telefono: datos.telefono,
      pin: pinHash,
      rolBase: datos.rolBase ?? 'vendedor',
      permisos: {
        create: {
          puedeVerCostos: false,
          puedeRegistrarCompras: false,
          puedeVerUtilidad: false,
          puedeVerCarteraGeneral: false,
          puedeVerGastosTodos: false,
          puedeAutorizar: false,
          puedeRegistrarPagos: false,
        },
      },
    },
    include: { permisos: true },
  });

  const { pin: _pin, ...sinPin } = usuario;
  return sinPin;
}

export async function cambiarPinUsuario(usuarioId: string, nuevoPin: string) {
  validarPin(nuevoPin);
  const pinHash = await bcrypt.hash(nuevoPin, RONDAS_BCRYPT);
  const usuario = await prisma.usuario.update({
    where: { id: usuarioId },
    data: { pin: pinHash },
  });
  const { pin: _pin, ...sinPin } = usuario;
  return sinPin;
}

export async function actualizarUsuario(
  usuarioId: string,
  datos: { nombre?: string; telefono?: string; activo?: boolean }
) {
  const usuario = await prisma.usuario.update({
    where: { id: usuarioId },
    data: datos,
  });
  const { pin: _pin, ...sinPin } = usuario;
  return sinPin;
}

export async function actualizarPermisosUsuario(
  usuarioId: string,
  permisos: {
    puedeVerCostos: boolean;
    puedeRegistrarCompras: boolean;
    puedeVerUtilidad: boolean;
    puedeVerCarteraGeneral: boolean;
    puedeVerGastosTodos: boolean;
    puedeAutorizar: boolean;
    puedeRegistrarPagos: boolean;
  }
) {
  return prisma.permisosUsuario.upsert({
    where: { usuarioId },
    update: permisos,
    create: { usuarioId, ...permisos },
    include: { usuario: true },
  });
}
