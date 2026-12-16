// Mantenimiento de vehiculos de reparto. Se monta en routes/index.ts
// (despues de pedir sesion). Cualquiera registra servicios y kilometraje;
// solo el administrador corrige lo ya registrado.
import { Router } from 'express';
import { requiereAdmin } from '../middleware/auth';
import {
  resumenMantenimiento,
  listarMantenimientos,
  crearMantenimiento,
  actualizarMantenimiento,
  registrarKilometraje,
  listarTalleres,
  crearTaller,
  actualizarTaller,
  MantenimientoInvalidoError,
  KilometrajeMenorError,
} from '../services/mantenimiento.service';

export const router = Router();

// Catalogo de talleres: cualquiera lo consulta y da de alta uno nuevo; solo el
// administrador lo edita o lo desactiva.
router.get('/talleres', async (req, res) => {
  try {
    const todos = req.query.todos === '1' && req.usuario?.rolBase === 'administrador';
    res.json(await listarTalleres(todos));
  } catch (err) {
    responderError(res, err, 'Error al listar los talleres');
  }
});

router.post('/talleres', async (req, res) => {
  try {
    res.status(201).json(await crearTaller(req.body || {}));
  } catch (err) {
    responderError(res, err, 'Error al agregar el taller');
  }
});

router.put('/talleres/:id', requiereAdmin, async (req, res) => {
  try {
    res.json(await actualizarTaller(String(req.params.id), req.body || {}));
  } catch (err) {
    responderError(res, err, 'Error al editar el taller');
  }
});

function responderError(res: any, err: unknown, mensajeGenerico: string) {
  if (err instanceof MantenimientoInvalidoError || err instanceof KilometrajeMenorError) {
    return res.status(400).json({ error: err.message, code: 'MANTENIMIENTO_INVALIDO' });
  }
  if ((err as any)?.code === 'P2025') {
    return res.status(404).json({ error: 'No se encontró el registro.' });
  }
  console.error(err);
  return res.status(500).json({ error: mensajeGenerico });
}

const aFecha = (valor: unknown) => (typeof valor === 'string' && valor ? new Date(`${valor}T12:00:00`) : undefined);

router.get('/mantenimiento/resumen', async (_req, res) => {
  try {
    res.json(await resumenMantenimiento());
  } catch (err) {
    responderError(res, err, 'Error al cargar el estado de los vehículos');
  }
});

router.get('/automoviles/:id/mantenimientos', async (req, res) => {
  try {
    res.json(await listarMantenimientos(String(req.params.id)));
  } catch (err) {
    responderError(res, err, 'Error al listar los mantenimientos');
  }
});

router.post('/mantenimientos', async (req, res) => {
  try {
    const b = req.body || {};
    const registro = await crearMantenimiento(
      {
        automovilId: String(b.automovilId || ''),
        fecha: aFecha(b.fecha),
        tipo: b.tipo,
        descripcion: b.descripcion,
        kilometraje: b.kilometraje,
        costo: b.costo,
        tallerId: b.tallerId,
        notas: b.notas,
      },
      req.usuario!.id
    );
    res.status(201).json(registro);
  } catch (err) {
    responderError(res, err, 'Error al registrar el mantenimiento');
  }
});

router.put('/mantenimientos/:id', requiereAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    const registro = await actualizarMantenimiento(String(req.params.id), {
      tipo: b.tipo,
      descripcion: b.descripcion,
      fecha: aFecha(b.fecha),
      kilometraje: b.kilometraje,
      costo: b.costo,
      tallerId: b.tallerId,
      notas: b.notas,
    });
    res.json(registro);
  } catch (err) {
    responderError(res, err, 'Error al editar el mantenimiento');
  }
});

router.put('/automoviles/:id/kilometraje', async (req, res) => {
  try {
    res.json(await registrarKilometraje(String(req.params.id), req.body?.kilometraje));
  } catch (err) {
    responderError(res, err, 'Error al registrar el kilometraje');
  }
});
