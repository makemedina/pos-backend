// Correcciones de captura (cambiar el producto o costo de un renglon ya registrado).
// Se monta en routes/index.ts (despues de pedir sesion, salvo entrada.ts).
import { Router } from 'express';
import { registrarEvento } from '../services/bitacora.service';
import { corregirRenglonCompra,corregirRenglonVenta,AutorizacionCorreccionInvalidaError,CorreccionInvalidaError,StockInsuficienteCorreccionError } from '../services/correcciones.service';

import { requierePermiso } from '../middleware/auth';

export const router = Router();

// ---------- CORRECCIONES DE CAPTURA ----------
// Cambiar el producto (o el costo, en compras) de un renglon ya registrado
// sin cancelar. Siempre con telefono+PIN de un administrador.

function responderErrorCorreccion(res: any, err: unknown, accion: string) {
  if (err instanceof AutorizacionCorreccionInvalidaError) {
    return res.status(403).json({ error: err.message, code: 'REQUIERE_AUTORIZACION' });
  }
  if (err instanceof StockInsuficienteCorreccionError) {
    return res.status(409).json({ error: err.message, code: 'STOCK_INSUFICIENTE' });
  }
  if (err instanceof CorreccionInvalidaError) {
    return res.status(400).json({ error: err.message, code: 'CORRECCION_INVALIDA' });
  }
  if ((err as any)?.code === 'P2025') {
    return res.status(404).json({ error: 'No se encontró lo que se quiere corregir.' });
  }
  console.error(err);
  return res.status(500).json({ error: `Error al corregir ${accion}` });
}

router.post('/compras/:id/renglones/:loteId/corregir', requierePermiso('puedeRegistrarCompras'), async (req, res) => {
  try {
    const { varianteId, costoUnitario, telefono, pin } = req.body || {};
    const detalle = await corregirRenglonCompra({
      compraId: req.params.id,
      loteId: req.params.loteId,
      varianteId: varianteId || undefined,
      costoUnitario: costoUnitario === undefined || costoUnitario === null || costoUnitario === '' ? undefined : Number(costoUnitario),
      solicitadoPorId: req.usuario!.id,
      autorizacion: telefono && pin ? { telefono, pin } : undefined,
    });
    await registrarEvento(req, 'compra.corregida', { objetivo: req.params.id, detalle });
    res.json(detalle);
  } catch (err) {
    responderErrorCorreccion(res, err, 'la compra');
  }
});

router.post('/ventas/:id/renglones/:itemId/corregir', async (req, res) => {
  try {
    const { varianteId, telefono, pin } = req.body || {};
    if (!varianteId) return res.status(400).json({ error: 'Falta el producto correcto.' });
    const detalle = await corregirRenglonVenta({
      ventaId: req.params.id,
      ventaItemId: req.params.itemId,
      varianteId,
      solicitadoPorId: req.usuario!.id,
      autorizacion: telefono && pin ? { telefono, pin } : undefined,
    });
    await registrarEvento(req, 'venta.corregida', { objetivo: req.params.id, detalle });
    res.json(detalle);
  } catch (err) {
    responderErrorCorreccion(res, err, 'la nota');
  }
});
