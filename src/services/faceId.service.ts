// Face ID / huella (WebAuthn, passkeys) como segunda forma de entrar, ademas
// de telefono + PIN. El telefono hace la biometria; aqui solo se guarda la
// llave publica de cada dispositivo y se comprueba su firma.
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransportFuture,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { prisma } from '../prisma';
import { origenesPermitidos } from '../origenes';
import { crearSesion, verificarPinPropio } from './auth.service';
import { consumirReto, guardarReto } from './retosFaceId';

const NOMBRE_RP = 'Mr Carnes';
const MAX_DISPOSITIVO = 60;
// Tope por campo de texto de las respuestas: una respuesta real mide
// unos cientos de caracteres; esto solo corta la basura enorme.
const MAX_CAMPO = 20000;

/** Error de Face ID con el estado HTTP y el codigo que ve el frontend. */
export class FaceIdError extends Error {
  constructor(
    public status: number,
    public code: string,
    mensaje: string,
    // Quien intentaba entrar, si ya se sabe (para la bitacora).
    public usuarioId?: string
  ) {
    super(mensaje);
  }
}

const noActivo = (usuarioId?: string) =>
  new FaceIdError(
    401,
    'FACEID_NO_ACTIVO',
    'Face ID ya no está activo para este dispositivo. Entra con tu PIN y actívalo de nuevo.',
    usuarioId
  );
const retoVencido = () =>
  new FaceIdError(400, 'FACEID_RETO_VENCIDO', 'La solicitud venció, intenta de nuevo.');
const solicitudInvalida = () => new FaceIdError(400, 'SOLICITUD_INVALIDA', 'Solicitud invalida.');

// ---------- Origen y dominio ----------

/**
 * El dominio (RP ID) sale del header Origin y SOLO si ese origen esta en la
 * lista permitida. Nunca de Host ni x-forwarded-host: los pone quien llama y
 * una credencial registrada contra un dominio falso no serviria de nada.
 */
export function origenYDominio(origen: unknown): { origen: string; rpID: string } {
  if (typeof origen !== 'string' || !origenesPermitidos().includes(origen)) {
    throw new FaceIdError(400, 'ORIGEN_NO_PERMITIDO', 'Origen no permitido.');
  }
  let rpID: string;
  try {
    rpID = new URL(origen).hostname;
  } catch {
    throw new FaceIdError(400, 'ORIGEN_NO_PERMITIDO', 'Origen no permitido.');
  }
  return { origen, rpID };
}

// ---------- Validacion de la forma del cuerpo ----------

const esObjeto = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);
const esTexto = (x: unknown) => typeof x === 'string' && x.length > 0 && x.length <= MAX_CAMPO;
const esTextoOpcional = (x: unknown) => x === undefined || x === null || (typeof x === 'string' && x.length <= MAX_CAMPO);

/** Que `respuesta` tenga la forma de lo que manda el navegador al entrar; si no, 400. */
export function validarRespuestaEntrar(respuesta: unknown): AuthenticationResponseJSON {
  if (
    !esObjeto(respuesta) ||
    !esTexto(respuesta.id) ||
    !esTexto(respuesta.rawId) ||
    respuesta.type !== 'public-key' ||
    !esObjeto(respuesta.response) ||
    !esTexto(respuesta.response.clientDataJSON) ||
    !esTexto(respuesta.response.authenticatorData) ||
    !esTexto(respuesta.response.signature) ||
    !esTextoOpcional(respuesta.response.userHandle)
  ) {
    throw solicitudInvalida();
  }
  return respuesta as unknown as AuthenticationResponseJSON;
}

/** Igual, para la respuesta de activar. */
export function validarRespuestaActivar(respuesta: unknown): RegistrationResponseJSON {
  if (
    !esObjeto(respuesta) ||
    !esTexto(respuesta.id) ||
    !esTexto(respuesta.rawId) ||
    respuesta.type !== 'public-key' ||
    !esObjeto(respuesta.response) ||
    !esTexto(respuesta.response.clientDataJSON) ||
    !esTexto(respuesta.response.attestationObject) ||
    (respuesta.response.transports !== undefined &&
      !(Array.isArray(respuesta.response.transports) && respuesta.response.transports.every((t) => typeof t === 'string')))
  ) {
    throw solicitudInvalida();
  }
  return respuesta as unknown as RegistrationResponseJSON;
}

/** Nombre del dispositivo: texto recortado a 60 caracteres, o 'Dispositivo'. */
export function normalizarDispositivo(dispositivo: unknown): string {
  if (dispositivo !== undefined && dispositivo !== null && typeof dispositivo !== 'string') throw solicitudInvalida();
  return (dispositivo ?? '').trim().slice(0, MAX_DISPOSITIVO) || 'Dispositivo';
}

// ---------- Entrar (sin sesion) ----------

/** Opciones para entrar. Sin allowCredentials: el telefono elige su passkey y asi no se revela que usuarios existen. */
export async function opcionesEntrar(origenHeader: unknown) {
  const { origen, rpID } = origenYDominio(origenHeader);
  const opciones = await generateAuthenticationOptions({ rpID, userVerification: 'required' });
  guardarReto(opciones.challenge, { tipo: 'entrar', origen });
  return opciones;
}

/** Verifica la firma del dispositivo y, si es buena, abre sesion como en el login con PIN. */
export async function entrarConFaceId(origenHeader: unknown, respuesta: AuthenticationResponseJSON) {
  const { origen, rpID } = origenYDominio(origenHeader);

  const credencial = await prisma.credencialFaceId.findUnique({
    where: { credencialId: respuesta.id },
    include: { usuario: { include: { permisos: true } } },
  });
  // Misma respuesta si nunca existio, si se borro o si el usuario ya no esta
  // activo: el frontend solo necesita saber que debe entrar con el PIN.
  if (!credencial || !credencial.usuario.activo || credencial.dominio !== rpID) {
    throw noActivo(credencial?.usuarioId);
  }
  const usuarioId = credencial.usuarioId;

  let vencido = false;
  let verificacion;
  try {
    verificacion = await verifyAuthenticationResponse({
      response: respuesta,
      expectedChallenge: (reto) => {
        const bueno = consumirReto(reto, { tipo: 'entrar', origen });
        if (!bueno) vencido = true;
        return bueno;
      },
      expectedOrigin: origen,
      expectedRPID: rpID,
      requireUserVerification: true,
      credential: {
        id: credencial.credencialId,
        publicKey: new Uint8Array(credencial.llavePublica),
        counter: Number(credencial.contador),
        transports: credencial.transportes as AuthenticatorTransportFuture[],
      },
    });
  } catch {
    // El mensaje de la libreria es interno: nunca llega al cliente.
    if (vencido) throw new FaceIdError(400, 'FACEID_RETO_VENCIDO', 'La solicitud venció, intenta de nuevo.', usuarioId);
    throw new FaceIdError(401, 'FACEID_INVALIDO', 'No se pudo verificar Face ID.', usuarioId);
  }
  if (!verificacion.verified) {
    throw new FaceIdError(401, 'FACEID_INVALIDO', 'No se pudo verificar Face ID.', usuarioId);
  }
  // Una credencial descubrible trae de vuelta el id del usuario: si lo trae,
  // tiene que ser el dueno de esta credencial.
  const userHandle = respuesta.response.userHandle;
  if (userHandle && userHandle !== Buffer.from(usuarioId).toString('base64url')) {
    throw new FaceIdError(401, 'FACEID_INVALIDO', 'No se pudo verificar Face ID.', usuarioId);
  }

  await prisma.credencialFaceId.update({
    where: { id: credencial.id },
    data: { contador: BigInt(verificacion.authenticationInfo.newCounter), ultimoUsoEn: new Date() },
  });

  return crearSesion(credencial.usuario);
}

// ---------- Activar, listar y quitar (con sesion) ----------

const resumen = (c: { id: string; dispositivo: string; creadaEn: Date; ultimoUsoEn: Date | null }) => ({
  id: c.id,
  dispositivo: c.dispositivo,
  creadaEn: c.creadaEn,
  ultimoUsoEn: c.ultimoUsoEn,
});

export async function listarFaceId(usuarioId: string) {
  const credenciales = await prisma.credencialFaceId.findMany({
    where: { usuarioId },
    orderBy: { creadaEn: 'asc' },
  });
  return credenciales.map(resumen);
}

/**
 * Opciones para registrar este dispositivo. Pide el PIN porque alguien con
 * una sesion ajena abierta podria, si no, registrar su propia cara y entrar
 * como ese usuario cuando quiera.
 */
export async function opcionesActivar(
  usuario: { id: string; nombre: string; telefono: string },
  pin: unknown,
  origenHeader: unknown
) {
  const { origen, rpID } = origenYDominio(origenHeader);
  // Lanza LoginBloqueadoError si el telefono esta bloqueado por intentos.
  if (!(await verificarPinPropio(usuario.id, pin))) {
    throw new FaceIdError(403, 'PIN_INCORRECTO', 'PIN incorrecto.');
  }
  const propias = await prisma.credencialFaceId.findMany({ where: { usuarioId: usuario.id, dominio: rpID } });
  const opciones = await generateRegistrationOptions({
    rpName: NOMBRE_RP,
    rpID,
    userID: new TextEncoder().encode(usuario.id),
    userName: usuario.telefono,
    userDisplayName: usuario.nombre,
    attestationType: 'none',
    authenticatorSelection: { residentKey: 'required', userVerification: 'required', authenticatorAttachment: 'platform' },
    excludeCredentials: propias.map((c) => ({ id: c.credencialId, transports: c.transportes as AuthenticatorTransportFuture[] })),
  });
  guardarReto(opciones.challenge, { tipo: 'activar', usuarioId: usuario.id, origen });
  return opciones;
}

export async function activarFaceId(
  usuarioId: string,
  origenHeader: unknown,
  respuesta: RegistrationResponseJSON,
  dispositivo: string
) {
  const { origen, rpID } = origenYDominio(origenHeader);

  let vencido = false;
  let verificacion;
  try {
    verificacion = await verifyRegistrationResponse({
      response: respuesta,
      expectedChallenge: (reto) => {
        const bueno = consumirReto(reto, { tipo: 'activar', usuarioId, origen });
        if (!bueno) vencido = true;
        return bueno;
      },
      expectedOrigin: origen,
      expectedRPID: rpID,
      requireUserVerification: true,
    });
  } catch {
    if (vencido) throw retoVencido();
    throw new FaceIdError(400, 'FACEID_INVALIDO', 'No se pudo verificar Face ID.');
  }
  if (!verificacion.verified || !verificacion.registrationInfo) {
    throw new FaceIdError(400, 'FACEID_INVALIDO', 'No se pudo verificar Face ID.');
  }
  const { credential } = verificacion.registrationInfo;

  try {
    const creada = await prisma.credencialFaceId.create({
      data: {
        usuarioId,
        credencialId: credential.id,
        llavePublica: Buffer.from(credential.publicKey),
        contador: BigInt(credential.counter),
        transportes: credential.transports ?? respuesta.response.transports ?? [],
        dispositivo,
        dominio: rpID,
      },
    });
    return resumen(creada);
  } catch (err) {
    if ((err as any)?.code === 'P2002') {
      throw new FaceIdError(409, 'FACEID_REPETIDA', 'Este dispositivo ya tiene Face ID activo.');
    }
    throw err;
  }
}

/** Quita una credencial, solo si es del usuario. Devuelve false si no existe o es de otro. */
export async function eliminarFaceId(usuarioId: string, id: string): Promise<boolean> {
  const { count } = await prisma.credencialFaceId.deleteMany({ where: { id, usuarioId } });
  return count > 0;
}

/** Borra todas las credenciales de un usuario (cambio de PIN o baja). Devuelve cuantas. */
export async function borrarFaceIdDeUsuario(usuarioId: string): Promise<number> {
  const { count } = await prisma.credencialFaceId.deleteMany({ where: { usuarioId } });
  return count;
}
