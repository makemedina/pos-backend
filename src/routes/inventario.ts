// Inventario: lotes, ajustes, movimientos y antiguedad.
// Se monta en routes/index.ts (despues de pedir sesion, salvo entrada.ts).
import { Router } from 'express';
import { inventarioCritico,crearAjusteInventario,detalleMovimientosInventario,lotesDeVariante,reporteAntiguedadStock,obtenerAjustePorId,StockInsuficienteParaAjusteError } from '../services/inventario.service';

import { requierePermiso } from '../middleware/auth';
import { contextoDe, responderSiFaltaAutorizacion } from '../services/autorizacion';

export const router = Router();

// ---------- INVENTARIO ----------

// Ficha de inicio: variantes bajo minimo o agotadas con ventas recientes.
router.get('/inventario/critico', async (_req, res) => {
  try {
    res.json(await inventarioCritico());
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar el inventario crítico' });
  }
});

router.get('/inventario/lotes/:varianteId', async (req, res) => {
  try {
    const lotes = await lotesDeVariante(req.params.varianteId);
    res.json(lotes);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar los lotes' });
  }
});

router.post('/inventario/ajustes', async (req, res) => {
  try {
    // solicitadoPorId ya no viene del body: siempre es quien esta logueado.
    const ajuste = await crearAjusteInventario({ ...req.body, solicitadoPorId: req.usuario!.id, autorizacion: contextoDe(req) });
    res.status(201).json(ajuste);
  } catch (err) {
    if (await responderSiFaltaAutorizacion(res, err)) return;
    if (err instanceof StockInsuficienteParaAjusteError) {
      return res.status(409).json({ error: err.message, code: 'STOCK_INSUFICIENTE' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al registrar el ajuste' });
  }
});

router.get('/inventario/ajustes/:id', requierePermiso('puedeVerCostos'), async (req, res) => {
  try {
    const ajuste = await obtenerAjustePorId(req.params.id);
    res.json(ajuste);
  } catch (err) {
    console.error(err);
    res.status(404).json({ error: 'Ajuste no encontrado' });
  }
});

router.get('/inventario/movimientos', requierePermiso('puedeVerCostos'), async (req, res) => {
  try {
    const reporte = await detalleMovimientosInventario({
      periodo: req.query.periodo as string | undefined,
      desde: req.query.desde as string | undefined,
      hasta: req.query.hasta as string | undefined,
      productoId: req.query.productoId as string | undefined,
    });
    res.json(reporte);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar movimientos' });
  }
});

router.get('/inventario/antiguedad-stock', requierePermiso('puedeVerCostos'), async (_req, res) => {
  try {
    const reporte = await reporteAntiguedadStock();
    res.json(reporte);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar la antigüedad del stock' });
  }
});
