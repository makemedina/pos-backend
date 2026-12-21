// Face ID / huella: ver, activar y quitar los dispositivos del usuario.
// Se monta en routes/index.ts (despues de pedir sesion). Entrar con Face ID
// es publico y vive en entrada.ts.
//
// Todo opera sobre req.usuario, nunca sobre un id de usuario que mande el
// cliente. Aqui nunca se responde 401: el frontend cierra la sesion con
// cualquier 401, y un PIN equivocado no es una sesion vencida.
import { Router } from 'express';
import { LoginBloqueadoError } from '../services/auth.service';
import { registrarEvento } from '../services/bitacora.service';
import {
  FaceIdError,
  activarFaceId,
  eliminarFaceId,
  listarFaceId,
  normalizarDispositivo,
  opcionesActivar,
  validarRespuestaActivar,
} from '../services/faceId.service';

export const router = Router();

function responderError(res: import('express').Response, err: unknown, mensajeInterno: string) {
  if (err instanceof LoginBloqueadoError) {
    return res.status(429).json({ error: err.message, code: 'LOGIN_BLOQUEADO' });
  }
  if (err instanceof FaceIdError) return res.status(err.status).json({ error: err.message, code: err.code });
  console.error(err);
  return res.status(500).json({ error: mensajeInterno });
}

router.get('/auth/faceid', async (req, res) => {
  try {
    res.json(await listarFaceId(req.usuario!.id));
  } catch (err) {
    responderError(res, err, 'Error al listar Face ID');
  }
});

router.post('/auth/faceid/activar/opciones', async (req, res) => {
  try {
    const pin = req.body?.pin;
    if (typeof pin !== 'string' || pin.length === 0 || pin.length > 100) {
      return res.status(400).json({ error: 'Falta el PIN.', code: 'SOLICITUD_INVALIDA' });
    }
    res.json(await opcionesActivar(req.usuario!, pin, req.get('origin')));
  } catch (err) {
    if (err instanceof FaceIdError && err.code === 'PIN_INCORRECTO') {
      await registrarEvento(req, 'faceid.activar', { resultado: 'fallo', detalle: { motivo: 'pin' } });
    }
    responderError(res, err, 'Error al preparar Face ID');
  }
});

router.post('/auth/faceid/activar', async (req, res) => {
  try {
    const respuesta = validarRespuestaActivar(req.body?.respuesta);
    const dispositivo = normalizarDispositivo(req.body?.dispositivo);
    const creada = await activarFaceId(req.usuario!.id, req.get('origin'), respuesta, dispositivo);
    await registrarEvento(req, 'faceid.activado', { objetivo: creada.id, detalle: { dispositivo: creada.dispositivo } });
    res.status(201).json(creada);
  } catch (err) {
    responderError(res, err, 'Error al activar Face ID');
  }
});

router.delete('/auth/faceid/:id', async (req, res) => {
  try {
    const borrada = await eliminarFaceId(req.usuario!.id, req.params.id);
    if (!borrada) return res.status(404).json({ error: 'No encontrado' });
    await registrarEvento(req, 'faceid.eliminado', { objetivo: req.params.id });
    res.status(204).send();
  } catch (err) {
    responderError(res, err, 'Error al quitar Face ID');
  }
});
