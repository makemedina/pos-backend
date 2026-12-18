// Tarjeta de credito del negocio: lo que se debe y los pagos a la tarjeta.
// Solo administrador. Se monta en routes/index.ts (despues de pedir sesion).
import { Router } from 'express';
import { contextoDe, responderSiFaltaAutorizacion } from '../services/autorizacion';
import { TipoFotoInvalidoError } from '../services/imagenesR2.service';
import { BackupNoConfiguradoError } from '../services/backup.service';
import { SaldoBancoInsuficienteError } from '../services/configuracion.service';
import { registrarEvento } from '../services/bitacora.service';
import { requiereAdmin } from '../middleware/auth';
import { subidaComprobante } from './comun';
import {
  resumenTarjetaCredito,
  registrarPagoTarjeta,
  cancelarPagoTarjeta,
  obtenerPagoTarjetaPorId,
  subirFotoComprobantePagoTarjeta,
  descargarFotoComprobantePagoTarjeta,
  MontoPagoTarjetaInvalidoError,
  PagoMayorQueDeudaError,
  PagoTarjetaYaCanceladoError,
} from '../services/tarjetaCredito.service';

export const router = Router();

router.get('/tarjeta-credito', requiereAdmin, async (_req, res) => {
  try {
    res.json(await resumenTarjetaCredito());
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar la tarjeta de crédito' });
  }
});

// multipart/form-data: monto, notas y la foto del comprobante (obligatoria).
router.post('/tarjeta-credito/pagos', requiereAdmin, subidaComprobante.single('foto'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Falta la foto del comprobante del pago.', code: 'FOTO_REQUERIDA' });
    }
    const fotoComprobanteKey = await subirFotoComprobantePagoTarjeta(req.file.buffer, req.file.mimetype);
    const pago = await registrarPagoTarjeta(Number(req.body.monto), req.body.notas, req.usuario!.id, fotoComprobanteKey);
    await registrarEvento(req, 'tarjeta_credito.pago_registrado', {
      objetivo: pago.id,
      detalle: { monto: Number(pago.monto) },
    });
    res.status(201).json(pago);
  } catch (err) {
    if (err instanceof MontoPagoTarjetaInvalidoError) {
      return res.status(400).json({ error: err.message, code: 'MONTO_INVALIDO' });
    }
    if (err instanceof PagoMayorQueDeudaError) {
      return res.status(400).json({ error: err.message, code: 'PAGO_MAYOR_QUE_DEUDA' });
    }
    if (err instanceof SaldoBancoInsuficienteError) {
      return res.status(400).json({ error: err.message, code: 'SALDO_BANCO_INSUFICIENTE' });
    }
    if (err instanceof TipoFotoInvalidoError) {
      return res.status(400).json({ error: err.message, code: 'FOTO_INVALIDA' });
    }
    if (err instanceof BackupNoConfiguradoError) {
      return res.status(500).json({
        error: 'El almacenamiento de fotos de comprobante no esta configurado. Avisa al administrador del sistema.',
        code: 'ALMACENAMIENTO_NO_CONFIGURADO',
      });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al registrar el pago de la tarjeta' });
  }
});

router.get('/tarjeta-credito/pagos/:id/comprobante', requiereAdmin, async (req, res) => {
  try {
    const pago = await obtenerPagoTarjetaPorId(req.params.id);
    if (!pago.fotoComprobanteKey) {
      return res.status(404).json({ error: 'Este pago no tiene foto de comprobante.' });
    }
    const { cuerpo, contentType } = await descargarFotoComprobantePagoTarjeta(pago.fotoComprobanteKey);
    if (contentType) res.setHeader('Content-Type', contentType);
    (cuerpo as any).pipe(res);
  } catch (err) {
    if (err instanceof BackupNoConfiguradoError) {
      return res.status(500).json({
        error: 'El almacenamiento de fotos de comprobante no esta configurado. Avisa al administrador del sistema.',
        code: 'ALMACENAMIENTO_NO_CONFIGURADO',
      });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al obtener el comprobante' });
  }
});

router.post('/tarjeta-credito/pagos/:id/cancelar', requiereAdmin, async (req, res) => {
  try {
    const pago = await cancelarPagoTarjeta(req.params.id, req.usuario!.id, contextoDe(req));
    await registrarEvento(req, 'tarjeta_credito.pago_cancelado', {
      objetivo: pago.id,
      detalle: { monto: Number(pago.monto) },
    });
    res.json(pago);
  } catch (err) {
    if (err instanceof PagoTarjetaYaCanceladoError) {
      return res.status(409).json({ error: err.message, code: 'PAGO_TARJETA_YA_CANCELADO' });
    }
    if (await responderSiFaltaAutorizacion(res, err)) return;
    console.error(err);
    res.status(500).json({ error: 'Error al cancelar el pago de la tarjeta' });
  }
});
