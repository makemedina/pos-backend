// Dashboard, analitica de clientes e historial de ventas.
// Se monta en routes/index.ts (despues de pedir sesion, salvo entrada.ts).
import { Router } from 'express';
import { clasificacionClientes,clientesEnRiesgo } from '../services/analitica.service';

import { obtenerDashboard, obtenerUtilidadCliente } from '../services/dashboard.service';
import { listarHistorialVentas } from '../services/historial.service';
import { validarRango, obtenerTablaDinamica } from '../services/tablaDinamica';
import { requierePermiso } from '../middleware/auth';

export const router = Router();

// ---------- DASHBOARD ----------

router.get('/dashboard', requierePermiso('puedeVerUtilidad'), async (req, res) => {
  try {
    const dashboard = await obtenerDashboard({
      periodo: req.query.periodo as string | undefined,
      desde: req.query.desde as string | undefined,
      hasta: req.query.hasta as string | undefined,
    });
    res.json(dashboard);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al cargar el dashboard' });
  }
});

router.get('/dashboard/clientes/:clienteId/utilidad', requierePermiso('puedeVerUtilidad'), async (req, res) => {
  try {
    const detalle = await obtenerUtilidadCliente(String(req.params.clienteId), {
      periodo: req.query.periodo as string | undefined,
      desde: req.query.desde as string | undefined,
      hasta: req.query.hasta as string | undefined,
    });
    if (!detalle) return res.status(404).json({ error: 'Cliente no encontrado' });
    res.json(detalle);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al cargar la utilidad del cliente' });
  }
});

router.get('/analitica/clasificacion-clientes', requierePermiso('puedeVerCarteraGeneral'), async (_req, res) => {
  try {
    res.json(await clasificacionClientes());
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar la clasificación de clientes' });
  }
});

router.get('/analitica/clientes-en-riesgo', requierePermiso('puedeVerCarteraGeneral'), async (_req, res) => {
  try {
    const reporte = await clientesEnRiesgo();
    res.json(reporte);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar la analítica de ventas' });
  }
});

router.get('/historial/ventas', async (req, res) => {
  try {
    const ventas = await listarHistorialVentas(
      {
        periodo: req.query.periodo as string | undefined,
        desde: req.query.desde as string | undefined,
        hasta: req.query.hasta as string | undefined,
        clienteId: req.query.clienteId as string | undefined,
        productoId: req.query.productoId as string | undefined,
        metodoPago: req.query.metodoPago as string | undefined,
        incluirCanceladas: req.query.incluirCanceladas === 'true',
      },
      req.usuario!
    );
    res.json(ventas);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar el historial de ventas' });
  }
});

// ---------- TABLA DINAMICA ----------
// Renglones planos de venta; el telefono suma. Cada vendedor ve solo sus
// ventas (ver veTodasLasVentas). Costo y utilidad los
// quita soloLoVisible segun permisos.
router.get('/reportes/tabla-dinamica', async (req, res) => {
  try {
    const desde = req.query.desde as string | undefined;
    const hasta = req.query.hasta as string | undefined;
    const rango = validarRango(desde, hasta);
    if ('error' in rango) return res.status(400).json({ error: rango.error });
    const renglones = await obtenerTablaDinamica(rango.inicio, rango.fin, req.usuario!);
    res.json({ desde, hasta, renglones });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al cargar la tabla dinámica' });
  }
});
