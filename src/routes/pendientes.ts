// Pendientes (tareas del dia).
// Se monta en routes/index.ts (despues de pedir sesion, salvo entrada.ts).
import { Router } from 'express';
import { fechaLocalDesdeString } from '../utils/fecha';
import {
  listarPendientes,
  listarPendientesDeHoy,
  crearPendiente,
  actualizarPendiente,
  eliminarPendiente,
} from '../services/pendientes.service';

export const router = Router();

router.get('/pendientes', async (req, res) => {
  try {
    const pendientes = await listarPendientes(req.query.incluirHechos === 'true');
    res.json(pendientes);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar los pendientes' });
  }
});

router.get('/pendientes/hoy', async (req, res) => {
  try {
    const pendientes = await listarPendientesDeHoy(typeof req.query.fecha === 'string' ? req.query.fecha : undefined);
    res.json(pendientes);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar los pendientes de hoy' });
  }
});

router.post('/pendientes', async (req, res) => {
  try {
    const { concepto, fecha, notas, clienteId } = req.body;
    if (!concepto || !String(concepto).trim()) {
      return res.status(400).json({ error: 'El concepto es obligatorio' });
    }
    if (!fecha) {
      return res.status(400).json({ error: 'La fecha es obligatoria' });
    }
    const pendiente = await crearPendiente(
      String(concepto).trim(),
      fechaLocalDesdeString(fecha),
      req.usuario!.id,
      notas ? String(notas) : undefined,
      clienteId ? String(clienteId) : undefined
    );
    res.status(201).json(pendiente);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al crear el pendiente' });
  }
});

router.put('/pendientes/:id', async (req, res) => {
  try {
    const { hecho, concepto, fecha, notas, clienteId } = req.body;
    const datos: { hecho?: boolean; concepto?: string; fecha?: Date; notas?: string; clienteId?: string | null } = {};
    if (hecho !== undefined) datos.hecho = !!hecho;
    if (concepto !== undefined) datos.concepto = String(concepto);
    if (fecha !== undefined) datos.fecha = fechaLocalDesdeString(fecha);
    if (notas !== undefined) datos.notas = String(notas);
    if (clienteId !== undefined) datos.clienteId = clienteId ? String(clienteId) : null;
    const pendiente = await actualizarPendiente(req.params.id, datos);
    res.json(pendiente);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al actualizar el pendiente' });
  }
});

router.delete('/pendientes/:id', async (req, res) => {
  try {
    await eliminarPendiente(req.params.id);
    res.status(204).send();
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al eliminar el pendiente' });
  }
});
