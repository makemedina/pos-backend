// Depositos a banco (traspaso de efectivo a banco).
// Se monta en routes/index.ts (despues de pedir sesion, salvo entrada.ts).
import { Router } from 'express';
import { CancelacionRequiereAutorizacionError } from '../services/cancelaciones';
import { TipoFotoInvalidoError } from '../services/imagenesR2.service';

import { registrarDeposito,listarDepositos,cancelarDeposito,obtenerDepositoPorId,puedeVerDeposito,subirFotoComprobanteDeposito,descargarFotoComprobanteDeposito,MontoDepositoInvalidoError,DepositoYaCanceladoError } from '../services/depositos.service';
import { BackupNoConfiguradoError } from '../services/backup.service';
import { subidaComprobante } from './comun';

export const router = Router();

// ---------- DEPOSITOS A BANCO (traspaso interno de efectivo a banco) ----------

router.get('/depositos', async (req, res) => {
  try {
    const depositos = await listarDepositos(req.usuario!);
    res.json(depositos);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al listar depositos' });
  }
});

// multipart/form-data: la foto del comprobante es SIEMPRE obligatoria
// para un deposito (a diferencia de gastos/pagos, aqui no depende de un
// metodo de pago -- todo deposito es un traspaso a banco).
router.post('/depositos', subidaComprobante.single('foto'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Falta la foto del comprobante del depósito.', code: 'FOTO_REQUERIDA' });
    }
    const fotoComprobanteKey = await subirFotoComprobanteDeposito(req.file.buffer, req.file.mimetype);
    const deposito = await registrarDeposito(Number(req.body.monto), req.body.notas, req.usuario!.id, fotoComprobanteKey);
    res.status(201).json(deposito);
  } catch (err) {
    if (err instanceof MontoDepositoInvalidoError) {
      return res.status(400).json({ error: err.message, code: 'MONTO_INVALIDO' });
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
    res.status(500).json({ error: 'Error al registrar el deposito' });
  }
});

router.get('/depositos/:id/comprobante', async (req, res) => {
  try {
    const deposito = await obtenerDepositoPorId(req.params.id);
    if (!puedeVerDeposito(deposito, req.usuario!)) {
      return res.status(403).json({ error: 'No tienes permiso para ver este comprobante.' });
    }
    if (!deposito.fotoComprobanteKey) {
      return res.status(404).json({ error: 'Este depósito no tiene foto de comprobante.' });
    }
    const { cuerpo, contentType } = await descargarFotoComprobanteDeposito(deposito.fotoComprobanteKey);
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

router.post('/depositos/:id/cancelar', async (req, res) => {
  try {
    const { telefono, pin } = req.body || {};
    const deposito = await cancelarDeposito(
      req.params.id,
      req.usuario!.id,
      telefono && pin ? { telefono, pin } : undefined
    );
    res.json(deposito);
  } catch (err) {
    if (err instanceof DepositoYaCanceladoError) {
      return res.status(409).json({ error: err.message, code: 'DEPOSITO_YA_CANCELADO' });
    }
    if (err instanceof CancelacionRequiereAutorizacionError) {
      return res.status(403).json({ error: err.message, code: 'REQUIERE_AUTORIZACION', motivo: err.motivo });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al cancelar el deposito' });
  }
});
