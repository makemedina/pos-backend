// Entrar (unicas rutas publicas: no piden sesion): con telefono y PIN, o con Face ID.
// Se monta en routes/index.ts (despues de pedir sesion, salvo entrada.ts).
import { Router } from 'express';
import { ZONA_HORARIA } from '../utils/fecha';
import {
  loginUsuario,LoginBloqueadoError
} from '../services/auth.service';
import {
  FaceIdError,
  entrarConFaceId,
  opcionesEntrar,
  validarRespuestaEntrar,
} from '../services/faceId.service';
import { registrarEvento } from '../services/bitacora.service';
import { ipBloqueada,registrarFalloIp } from '../services/loginLimiter';

export const router = Router();

// ---------- AUTENTICACION (unicas rutas publicas) ----------

router.post('/auth/login', async (req, res) => {
  const { telefono, pin } = req.body || {};
  const identificador = typeof telefono === 'string' ? telefono.slice(0, 100) : null;
  if (ipBloqueada(req.ip)) {
    await registrarEvento(req, 'login', { resultado: 'bloqueado', detalle: { identificador, motivo: 'ip' } });
    return res.status(429).json({ error: 'Demasiados intentos desde esta red. Espera unos minutos.', code: 'LOGIN_BLOQUEADO' });
  }
  try {
    const resultado = await loginUsuario(telefono, pin);
    await registrarEvento(req, 'login', { usuarioId: resultado.usuario.id });
    // zonaHoraria: el frontend la usa para mostrar fechas en la hora de la
    // sucursal y no en la del dispositivo (un dueño con la Mac en hora del
    // Pacifico veria los gastos de Culiacan un dia antes).
    res.json({ ...resultado, zonaHoraria: ZONA_HORARIA });
  } catch (err) {
    registrarFalloIp(req.ip);
    if (err instanceof LoginBloqueadoError) {
      await registrarEvento(req, 'login', { resultado: 'bloqueado', detalle: { identificador } });
      return res.status(429).json({ error: err.message, code: 'LOGIN_BLOQUEADO' });
    }
    await registrarEvento(req, 'login', { resultado: 'fallo', detalle: { identificador } });
    if ((err as Error).message !== 'Credenciales invalidas') console.error(err);
    res.status(401).json({ error: 'Credenciales invalidas' });
  }
});

// ---------- ENTRAR CON FACE ID / HUELLA ----------
// Mismas defensas que el login con PIN: limite por IP, bitacora y la misma
// forma de respuesta. Los mensajes de la libreria de WebAuthn nunca salen.

const BLOQUEO_IP = { error: 'Demasiados intentos desde esta red. Espera unos minutos.', code: 'LOGIN_BLOQUEADO' };

router.post('/auth/faceid/entrar/opciones', async (req, res) => {
  if (ipBloqueada(req.ip)) return res.status(429).json(BLOQUEO_IP);
  try {
    res.json(await opcionesEntrar(req.get('origin')));
  } catch (err) {
    if (err instanceof FaceIdError) return res.status(err.status).json({ error: err.message, code: err.code });
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});

router.post('/auth/faceid/entrar', async (req, res) => {
  const detalle = { metodo: 'faceid' };
  if (ipBloqueada(req.ip)) {
    await registrarEvento(req, 'login', { resultado: 'bloqueado', detalle: { ...detalle, motivo: 'ip' } });
    return res.status(429).json(BLOQUEO_IP);
  }
  try {
    const respuesta = validarRespuestaEntrar(req.body?.respuesta);
    const resultado = await entrarConFaceId(req.get('origin'), respuesta);
    await registrarEvento(req, 'login', { usuarioId: resultado.usuario.id, detalle });
    res.json({ ...resultado, zonaHoraria: ZONA_HORARIA });
  } catch (err) {
    if (err instanceof FaceIdError) {
      if (err.status === 401) registrarFalloIp(req.ip);
      await registrarEvento(req, 'login', { resultado: 'fallo', usuarioId: err.usuarioId, detalle: { ...detalle, code: err.code } });
      return res.status(err.status).json({ error: err.message, code: err.code });
    }
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  }
});
