// Ventas y cotizaciones.
// Se monta en routes/index.ts (despues de pedir sesion, salvo entrada.ts).
import { Router } from 'express';
import { CancelacionRequiereAutorizacionError } from '../services/cancelaciones';
import {
  crearVenta,
  calcularUtilidadVenta,
  StockInsuficienteError,
  PrecioBajoCostoSinAutorizarError,
  ClienteSinCreditoError,
  CargoDomicilioInvalidoError,
  cancelarVenta,
  VentaYaCanceladaError,
  precioRequiereAutorizacion,
} from '../services/ventas.service';
import { SaldoAFavorInsuficienteError } from '../services/saldoAFavor.service';

import {
  crearCotizacion,
  listarCotizacionesPendientes,
  obtenerCotizacion,
  confirmarCotizacion,
  cancelarCotizacion,
  CotizacionSinItemsError,
  CotizacionYaResueltaError,
} from '../services/cotizaciones.service';
import { obtenerDetalleVenta } from '../services/historial.service';
import { requierePermiso } from '../middleware/auth';

export const router = Router();

// ---------- VENTAS ----------

// Pantalla de venta, para quien no puede ver costos: "este precio necesita
// autorizacion?" -- contesta solo si o no, nunca el costo.
router.post('/ventas/revisar-precio', async (req, res) => {
  const { varianteId, cantidad, precioUnitario } = req.body || {};
  const cant = Number(cantidad);
  const precio = Number(precioUnitario);
  if (typeof varianteId !== 'string' || !Number.isFinite(cant) || cant <= 0 || !Number.isFinite(precio)) {
    return res.status(400).json({ error: 'Faltan el producto, la cantidad o el precio.' });
  }
  try {
    res.json({ bajoCosto: await precioRequiereAutorizacion(varianteId, cant, precio) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'No se pudo revisar el precio.' });
  }
});

router.post('/ventas', async (req, res) => {
  try {
    // vendedorId ya no viene del body: siempre es quien esta logueado.
    const resultado = await crearVenta({ ...req.body, vendedorId: req.usuario!.id });
    res.status(201).json(resultado);
  } catch (err) {
    if (err instanceof StockInsuficienteError) {
      return res.status(409).json({ error: err.message, code: 'STOCK_INSUFICIENTE' });
    }
    if (err instanceof PrecioBajoCostoSinAutorizarError) {
      return res.status(403).json({ error: err.message, code: 'REQUIERE_AUTORIZACION' });
    }
    if (err instanceof CargoDomicilioInvalidoError) {
      return res.status(400).json({ error: err.message, code: 'CARGO_DOMICILIO_INVALIDO' });
    }
    if (err instanceof ClienteSinCreditoError) {
      return res.status(403).json({ error: err.message, code: 'CLIENTE_SIN_CREDITO' });
    }
    if (err instanceof SaldoAFavorInsuficienteError) {
      return res.status(400).json({ error: err.message, code: 'SALDO_A_FAVOR_INSUFICIENTE' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al registrar la venta' });
  }
});

// ---------- COTIZACIONES ----------

router.post('/cotizaciones', async (req, res) => {
  try {
    const cotizacion = await crearCotizacion({ ...req.body, vendedorId: req.usuario!.id });
    res.status(201).json(cotizacion);
  } catch (err) {
    if (err instanceof CotizacionSinItemsError) {
      return res.status(400).json({ error: err.message, code: 'SIN_ITEMS' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al guardar la cotizacion' });
  }
});

router.get('/cotizaciones', async (_req, res) => {
  try {
    const cotizaciones = await listarCotizacionesPendientes();
    res.json(cotizaciones);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al listar cotizaciones' });
  }
});

router.get('/cotizaciones/:id', async (req, res) => {
  try {
    const cotizacion = await obtenerCotizacion(req.params.id);
    res.json(cotizacion);
  } catch (err) {
    console.error(err);
    res.status(404).json({ error: 'Cotizacion no encontrada' });
  }
});

router.post('/cotizaciones/:id/confirmar', async (req, res) => {
  try {
    const resultado = await confirmarCotizacion(req.params.id, { ...req.body, vendedorId: req.usuario!.id });
    res.status(201).json(resultado);
  } catch (err) {
    if (err instanceof CotizacionYaResueltaError) {
      return res.status(409).json({ error: err.message, code: 'COTIZACION_YA_RESUELTA' });
    }
    if (err instanceof StockInsuficienteError) {
      return res.status(409).json({ error: err.message, code: 'STOCK_INSUFICIENTE' });
    }
    if (err instanceof PrecioBajoCostoSinAutorizarError) {
      return res.status(403).json({ error: err.message, code: 'REQUIERE_AUTORIZACION' });
    }
    if (err instanceof CargoDomicilioInvalidoError) {
      return res.status(400).json({ error: err.message, code: 'CARGO_DOMICILIO_INVALIDO' });
    }
    if (err instanceof ClienteSinCreditoError) {
      return res.status(403).json({ error: err.message, code: 'CLIENTE_SIN_CREDITO' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al confirmar la cotizacion' });
  }
});

router.post('/cotizaciones/:id/cancelar', async (req, res) => {
  try {
    const cotizacion = await cancelarCotizacion(req.params.id);
    res.json(cotizacion);
  } catch (err) {
    if (err instanceof CotizacionYaResueltaError) {
      return res.status(409).json({ error: err.message, code: 'COTIZACION_YA_RESUELTA' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al cancelar la cotizacion' });
  }
});

router.get('/ventas/:id/utilidad', requierePermiso('puedeVerUtilidad'), async (req, res) => {
  try {
    const utilidad = await calcularUtilidadVenta(req.params.id);
    res.json(utilidad);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al calcular utilidad' });
  }
});

router.get('/ventas/:id', async (req, res) => {
  try {
    const venta = await obtenerDetalleVenta(req.params.id);
    res.json(venta);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al obtener el detalle de la venta' });
  }
});

// Cancelar una venta regresa el stock y anula el saldo -- es una accion
// sensible (afecta inventario y cartera), solo el administrador puede hacerla.
router.post('/ventas/:id/cancelar', async (req, res) => {
  try {
    const { telefono, pin } = req.body || {};
    const venta = await cancelarVenta(
      req.params.id,
      req.usuario!.id,
      telefono && pin ? { telefono, pin } : undefined
    );
    res.json(venta);
  } catch (err) {
    if (err instanceof VentaYaCanceladaError) {
      return res.status(409).json({ error: err.message, code: 'VENTA_YA_CANCELADA' });
    }
    if (err instanceof CancelacionRequiereAutorizacionError) {
      return res.status(403).json({ error: err.message, code: 'REQUIERE_AUTORIZACION', motivo: err.motivo });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al cancelar la venta' });
  }
});
