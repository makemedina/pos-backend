// Compras a proveedores y sus pagos.
// Se monta en routes/index.ts (despues de pedir sesion, salvo entrada.ts).
import { Router } from 'express';
import { crearCompra,registrarPagoCompra,registrarPagoMultiCompra,facturasPendientes,pagosCompra,cancelarPagoCompra,pagosProveedorAgrupados,cancelarGrupoPagoCompra,obtenerDetalleCompra,listarHistorialCompras,cancelarCompra,corregirCompraAContadoCredito,proveedoresConSaldoAFavor,SaldoAFavorProveedorInsuficienteError,SaldoAFavorProveedorYaUsadoError,subirFotoFacturaCompra,descargarFotoFacturaCompra,CompraYaCanceladaError,CompraConMercanciaVendidaError,AutorizacionCancelacionInvalidaError as AutorizacionCancelacionCompraInvalidaError,MontoPagoCompraInvalidoError,CompraNoEsDeHoyError,CorteYaHechoError,PagoCompraYaCanceladoError,AutorizacionCancelacionPagoCompraInvalidaError,ComprobantePagoCompraRequeridoError,obtenerPagoCompraPorId } from '../services/compras.service';
import {
  subirFotoComprobantePago,
  descargarFotoComprobantePago
} from '../services/cartera.service';
import { TipoFotoInvalidoError } from '../services/imagenesR2.service';

import { requierePermiso } from '../middleware/auth';
import { SaldoBancoInsuficienteError } from '../services/configuracion.service';
import { BackupNoConfiguradoError } from '../services/backup.service';
import { subidaComprobante } from './comun';

export const router = Router();

// ---------- COMPRAS ----------

// multipart/form-data: los campos escalares de la compra vienen como
// texto normal (req.body, gracias a multer), "items" viaja como un
// string JSON (arreglo), y "foto" es la foto de la factura, obligatoria
// para una compra capturada normalmente.
router.post('/compras', requierePermiso('puedeRegistrarCompras'), subidaComprobante.single('foto'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Falta la foto de la factura.', code: 'FOTO_REQUERIDA' });
    }
    const fotoFacturaKey = await subirFotoFacturaCompra(req.file.buffer, req.file.mimetype);
    const items = typeof req.body.items === 'string' ? JSON.parse(req.body.items) : req.body.items;
    const compra = await crearCompra({
      proveedorId: req.body.proveedorId,
      numeroFactura: req.body.numeroFactura || undefined,
      fechaVencimiento: req.body.fechaVencimiento ? new Date(req.body.fechaVencimiento) : undefined,
      items,
      pagoInicial: req.body.pagoInicial !== undefined ? Number(req.body.pagoInicial) : undefined,
      metodoPagoInicial: req.body.metodoPagoInicial || undefined,
      registradoPorId: req.usuario!.id,
      fotoFacturaKey,
    });
    res.status(201).json(compra);
  } catch (err) {
    if (err instanceof SaldoBancoInsuficienteError) {
      return res.status(400).json({ error: err.message, code: 'SALDO_BANCO_INSUFICIENTE' });
    }
    if (err instanceof TipoFotoInvalidoError) {
      return res.status(400).json({ error: err.message, code: 'FOTO_INVALIDA' });
    }
    if (err instanceof BackupNoConfiguradoError) {
      return res.status(500).json({
        error: 'El almacenamiento de fotos de factura no esta configurado. Avisa al administrador del sistema.',
        code: 'ALMACENAMIENTO_NO_CONFIGURADO',
      });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al registrar la compra' });
  }
});

router.get('/compras/:id/factura', requierePermiso('puedeVerCostos'), async (req, res) => {
  try {
    const compra = await obtenerDetalleCompra(req.params.id);
    if (!compra.fotoFacturaKey) {
      return res.status(404).json({ error: 'Esta compra no tiene foto de factura.' });
    }
    const { cuerpo, contentType } = await descargarFotoFacturaCompra(compra.fotoFacturaKey);
    if (contentType) res.setHeader('Content-Type', contentType);
    (cuerpo as any).pipe(res);
  } catch (err) {
    if (err instanceof BackupNoConfiguradoError) {
      return res.status(500).json({
        error: 'El almacenamiento de fotos de factura no esta configurado. Avisa al administrador del sistema.',
        code: 'ALMACENAMIENTO_NO_CONFIGURADO',
      });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al obtener la factura' });
  }
});

// Los pagos a proveedor son multipart/form-data: los campos viajan como
// texto (las asignaciones como JSON) mas el archivo "foto" del
// comprobante, que es obligatorio en todos los pagos.
function errorComprobantePagoCompra(err: unknown, res: any) {
  if (err instanceof ComprobantePagoCompraRequeridoError) {
    return res.status(400).json({ error: err.message, code: 'FOTO_REQUERIDA' });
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
  return null;
}

router.post('/compras/:id/pagos', requierePermiso('puedeRegistrarCompras'), subidaComprobante.single('foto'), async (req, res) => {
  try {
    const { monto, metodoPago } = req.body;
    const fotoComprobanteKey = req.file
      ? await subirFotoComprobantePago(req.file.buffer, req.file.mimetype)
      : undefined;
    const compra = await registrarPagoCompra(req.params.id, Number(monto), metodoPago, req.usuario!.id, fotoComprobanteKey);
    res.status(201).json(compra);
  } catch (err) {
    if (errorComprobantePagoCompra(err, res)) return;
    if (err instanceof MontoPagoCompraInvalidoError || err instanceof SaldoAFavorProveedorInsuficienteError) {
      return res.status(400).json({ error: err.message, code: 'MONTO_INVALIDO' });
    }
    if (err instanceof SaldoBancoInsuficienteError) {
      return res.status(400).json({ error: err.message, code: 'SALDO_BANCO_INSUFICIENTE' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al registrar el pago' });
  }
});

router.post('/proveedores/:id/pagos', requierePermiso('puedeRegistrarCompras'), subidaComprobante.single('foto'), async (req, res) => {
  try {
    const { metodoPago } = req.body;
    const asignaciones = typeof req.body.asignaciones === 'string' ? JSON.parse(req.body.asignaciones) : req.body.asignaciones;
    if (!Array.isArray(asignaciones) || asignaciones.length === 0) {
      return res.status(400).json({ error: 'Debes enviar al menos una asignacion de pago', code: 'MONTO_INVALIDO' });
    }
    const asignacionesNormalizadas = asignaciones.map((a: any) => ({
      compraId: String(a.compraId),
      monto: Number(a.monto),
    }));
    const fotoComprobanteKey = req.file
      ? await subirFotoComprobantePago(req.file.buffer, req.file.mimetype)
      : undefined;
    const montoEntregado =
      req.body.montoEntregado !== undefined && req.body.montoEntregado !== '' ? Number(req.body.montoEntregado) : undefined;
    const resultado = await registrarPagoMultiCompra(
      req.params.id,
      asignacionesNormalizadas,
      metodoPago,
      req.usuario!.id,
      fotoComprobanteKey,
      montoEntregado,
      req.body.usarSaldoAFavor === 'true'
    );
    res.status(201).json(resultado);
  } catch (err) {
    if (errorComprobantePagoCompra(err, res)) return;
    if (err instanceof MontoPagoCompraInvalidoError || err instanceof SaldoAFavorProveedorInsuficienteError) {
      return res.status(400).json({ error: err.message, code: 'MONTO_INVALIDO' });
    }
    if (err instanceof SaldoBancoInsuficienteError) {
      return res.status(400).json({ error: err.message, code: 'SALDO_BANCO_INSUFICIENTE' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al registrar el pago repartido entre facturas' });
  }
});

router.get('/compras/pendientes', requierePermiso('puedeVerCarteraGeneral'), async (_req, res) => {
  try {
    const pendientes = await facturasPendientes();
    res.json(pendientes);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar facturas pendientes' });
  }
});

router.get('/proveedores/saldos-a-favor', requierePermiso('puedeVerCarteraGeneral'), async (_req, res) => {
  try {
    res.json(await proveedoresConSaldoAFavor());
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar los saldos a favor de proveedores' });
  }
});

router.get('/compras/historial', requierePermiso('puedeVerCostos'), async (req, res) => {
  try {
    const compras = await listarHistorialCompras({
      periodo: req.query.periodo as string | undefined,
      desde: req.query.desde as string | undefined,
      hasta: req.query.hasta as string | undefined,
      proveedorId: req.query.proveedorId as string | undefined,
      estadoPago: req.query.estadoPago as string | undefined,
      productoId: req.query.productoId as string | undefined,
    });
    res.json(compras);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar el historial de compras' });
  }
});

router.get('/compras/:id', requierePermiso('puedeVerCostos'), async (req, res) => {
  try {
    const compra = await obtenerDetalleCompra(req.params.id);
    res.json(compra);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al obtener el detalle de la compra' });
  }
});

router.post('/compras/:id/cancelar', async (req, res) => {
  try {
    const { telefono, pin } = req.body || {};
    const compra = await cancelarCompra(
      req.params.id,
      req.usuario!.id,
      telefono && pin ? { telefono, pin } : undefined
    );
    res.json(compra);
  } catch (err) {
    if (err instanceof CompraYaCanceladaError) {
      return res.status(409).json({ error: err.message, code: 'COMPRA_YA_CANCELADA' });
    }
    if (err instanceof CompraConMercanciaVendidaError) {
      return res.status(409).json({ error: err.message, code: 'MERCANCIA_YA_VENDIDA' });
    }
    if (err instanceof AutorizacionCancelacionCompraInvalidaError) {
      return res.status(403).json({ error: err.message, code: 'REQUIERE_AUTORIZACION' });
    }
    if (err instanceof SaldoAFavorProveedorYaUsadoError) {
      return res.status(409).json({ error: err.message, code: 'SALDO_FAVOR_YA_USADO' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al cancelar la compra' });
  }
});

router.post('/compras/:id/corregir-a-credito', requierePermiso('puedeRegistrarCompras'), async (req, res) => {
  try {
    const compra = await corregirCompraAContadoCredito(req.params.id);
    res.json(compra);
  } catch (err) {
    if (err instanceof CompraYaCanceladaError) {
      return res.status(409).json({ error: err.message, code: 'COMPRA_YA_CANCELADA' });
    }
    if (err instanceof CompraNoEsDeHoyError) {
      return res.status(409).json({ error: err.message, code: 'COMPRA_NO_ES_DE_HOY' });
    }
    if (err instanceof CorteYaHechoError) {
      return res.status(409).json({ error: err.message, code: 'CORTE_YA_HECHO' });
    }
    if (err instanceof SaldoAFavorProveedorYaUsadoError) {
      return res.status(409).json({ error: err.message, code: 'SALDO_FAVOR_YA_USADO' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al corregir la compra' });
  }
});

router.get('/compras/:id/pagos', requierePermiso('puedeVerCarteraGeneral'), async (req, res) => {
  try {
    const pagos = await pagosCompra(req.params.id);
    res.json(pagos);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar los pagos de la compra' });
  }
});

router.get('/compras/pagos/:pagoId/comprobante', requierePermiso('puedeVerCarteraGeneral'), async (req, res) => {
  try {
    const pago = await obtenerPagoCompraPorId(req.params.pagoId);
    if (!pago.fotoComprobanteKey) {
      return res.status(404).json({ error: 'Este pago no tiene foto de comprobante.' });
    }
    const { cuerpo, contentType } = await descargarFotoComprobantePago(pago.fotoComprobanteKey);
    if (contentType) res.setHeader('Content-Type', contentType);
    (cuerpo as any).pipe(res);
  } catch (err) {
    if (errorComprobantePagoCompra(err, res)) return;
    console.error(err);
    res.status(500).json({ error: 'Error al obtener el comprobante' });
  }
});

router.get('/proveedores/:proveedorId/pagos', requierePermiso('puedeVerCarteraGeneral'), async (req, res) => {
  try {
    const grupos = await pagosProveedorAgrupados(req.params.proveedorId);
    res.json(grupos);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar los pagos del proveedor' });
  }
});

router.post('/compras/grupos-pago/:grupoKey/cancelar', requierePermiso('puedeRegistrarCompras'), async (req, res) => {
  try {
    const { telefono, pin } = req.body || {};
    const resultado = await cancelarGrupoPagoCompra(
      req.params.grupoKey,
      req.usuario!.id,
      telefono && pin ? { telefono, pin } : undefined
    );
    res.json(resultado);
  } catch (err) {
    if (err instanceof PagoCompraYaCanceladoError) {
      return res.status(409).json({ error: err.message, code: 'PAGO_YA_CANCELADO' });
    }
    if (err instanceof AutorizacionCancelacionPagoCompraInvalidaError) {
      return res.status(403).json({ error: err.message, code: 'REQUIERE_AUTORIZACION' });
    }
    if (err instanceof SaldoAFavorProveedorYaUsadoError) {
      return res.status(409).json({ error: err.message, code: 'SALDO_FAVOR_YA_USADO' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al cancelar el pago' });
  }
});

router.post('/compras/:compraId/pagos/:pagoId/cancelar', requierePermiso('puedeRegistrarCompras'), async (req, res) => {
  try {
    const { telefono, pin } = req.body || {};
    const pago = await cancelarPagoCompra(
      req.params.pagoId,
      req.usuario!.id,
      telefono && pin ? { telefono, pin } : undefined
    );
    res.json(pago);
  } catch (err) {
    if (err instanceof PagoCompraYaCanceladoError) {
      return res.status(409).json({ error: err.message, code: 'PAGO_YA_CANCELADO' });
    }
    if (err instanceof AutorizacionCancelacionPagoCompraInvalidaError) {
      return res.status(403).json({ error: err.message, code: 'REQUIERE_AUTORIZACION' });
    }
    if (err instanceof SaldoAFavorProveedorYaUsadoError) {
      return res.status(409).json({ error: err.message, code: 'SALDO_FAVOR_YA_USADO' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al cancelar el pago' });
  }
});
