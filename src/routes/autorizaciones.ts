// Autorizaciones: quien aprueba ve las solicitudes pendientes y las
// aprueba, rechaza o genera un codigo; quien pidio consulta como va la suya.
// Se monta en routes/index.ts (despues de pedir sesion).
import { Router } from 'express';
import {
  listarPendientes,
  aprobar,
  rechazar,
  generarCodigo,
  estadoParaSolicitante,
  cancelarSolicitud,
  puedeAutorizar,
  AutorizacionRechazadaError,
  SolicitudNoDisponibleError,
} from '../services/autorizacion';

export const router = Router();

router.get('/autorizaciones/pendientes', async (req, res) => {
  if (!puedeAutorizar(req.usuario!)) return res.status(403).json({ error: 'No tienes permiso para autorizar.' });
  try {
    res.json(await listarPendientes());
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'No se pudieron cargar las autorizaciones.' });
  }
});

function responderError(res: any, err: unknown) {
  if (err instanceof SolicitudNoDisponibleError) return res.status(409).json({ error: err.message, code: 'SOLICITUD_NO_DISPONIBLE' });
  if (err instanceof AutorizacionRechazadaError) return res.status(403).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: 'No se pudo completar.' });
}

router.post('/autorizaciones/:id/aprobar', async (req, res) => {
  try {
    await aprobar(req.params.id, req.usuario!);
    res.json({ ok: true });
  } catch (err) {
    responderError(res, err);
  }
});

router.post('/autorizaciones/:id/rechazar', async (req, res) => {
  try {
    await rechazar(req.params.id, req.usuario!);
    res.json({ ok: true });
  } catch (err) {
    responderError(res, err);
  }
});

router.post('/autorizaciones/:id/codigo', async (req, res) => {
  try {
    res.json(await generarCodigo(req.params.id, req.usuario!));
  } catch (err) {
    responderError(res, err);
  }
});

// Quien pidio: como va su solicitud (el celular pregunta cada pocos segundos).
router.get('/autorizaciones/:id', async (req, res) => {
  try {
    const estado = await estadoParaSolicitante(req.params.id, req.usuario!);
    if (!estado) return res.status(404).json({ error: 'No encontrada.' });
    res.json(estado);
  } catch (err) {
    responderError(res, err);
  }
});

router.post('/autorizaciones/:id/cancelar', async (req, res) => {
  try {
    await cancelarSolicitud(req.params.id, req.usuario!);
    res.json({ ok: true });
  } catch (err) {
    responderError(res, err);
  }
});
