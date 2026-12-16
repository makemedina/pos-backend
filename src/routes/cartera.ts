// Cartera: cobranza y pagos de clientes.
// Se monta en routes/index.ts (despues de pedir sesion, salvo entrada.ts).
import { Router } from 'express';
import { contextoDe, responderSiFaltaAutorizacion } from '../services/autorizacion';
import { SaldoAFavorInsuficienteError } from '../services/saldoAFavor.service';
import {
  resumenCarteraClientes,
  resumenCarteraVencida,
  cambiarNotaVencida,
  notasAntiguas,
  notasClienteCredito,
  registrarPagoVenta,
  registrarPagoMultiNota,
  pagosVenta,
  cancelarPagoVenta,
  pagosClienteAgrupados,
  cancelarGrupoPago,
  obtenerComprobantePagoPorGrupo,
  obtenerPagoVentaPorId,
  pagosSinComprobante,
  obtenerVendedorDeVenta,
  adjuntarComprobanteAPagos,
  validarPagoParaCambiarFoto,
  reemplazarComprobantePago,
  PagoSinFotoParaCambiarError,
  PagoNoEncontradoParaCambiarError,
  subirFotoComprobantePago,
  descargarFotoComprobantePago,
  MontoPagoInvalidoError,
  PagoYaCanceladoError,
  ComprobantePagoNoEncontradoError,
  ComprobantePagoRequeridoError,
} from '../services/cartera.service';
import { TipoFotoInvalidoError } from '../services/imagenesR2.service';

import { listarPagosRecibidos } from '../services/historial.service';
import { requierePermiso, requiereAdmin } from '../middleware/auth';
import { BackupNoConfiguradoError } from '../services/backup.service';
import { subidaComprobante } from './comun';
import { prisma } from '../prisma';

export const router = Router();

// ---------- CARTERA ----------

// Detalle de cobranza: pagos de clientes recibidos en un periodo, con la
// nota a la que se aplico cada uno.
router.get('/cobranza/pagos', requierePermiso('puedeVerCarteraGeneral'), async (req, res) => {
  try {
    const pagos = await listarPagosRecibidos({
      periodo: req.query.periodo as string | undefined,
      desde: req.query.desde as string | undefined,
      hasta: req.query.hasta as string | undefined,
      clienteId: req.query.clienteId as string | undefined,
      metodoPago: req.query.metodoPago as string | undefined,
      incluirCancelados: req.query.incluirCancelados === 'true',
    });
    res.json(pagos);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar los pagos recibidos' });
  }
});

router.get('/cartera/clientes', requierePermiso('puedeVerCarteraGeneral'), async (_req, res) => {
  try {
    const resumen = await resumenCarteraClientes();
    res.json(resumen);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar cartera de clientes' });
  }
});

router.get('/cartera/vencida', requierePermiso('puedeVerCarteraGeneral'), async (_req, res) => {
  try {
    res.json(await resumenCarteraVencida());
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar la cartera vencida' });
  }
});

// Sacar una nota de cartera vencida a mano ({ vencida: false }) o
// regresarla ({ vencida: true }).
router.patch('/cartera/notas/:ventaId/vencida', requierePermiso('puedeVerCarteraGeneral'), async (req, res) => {
  try {
    if (typeof req.body?.vencida !== 'boolean') return res.status(400).json({ error: 'Falta indicar si la nota va o no en vencida' });
    res.json(await cambiarNotaVencida(req.params.ventaId, req.body.vencida));
  } catch (err: any) {
    if (err?.message === 'NOTA_NO_ENCONTRADA') return res.status(404).json({ error: 'No se encontró la nota' });
    if (err?.message === 'NOTA_NO_VENCIDA') return res.status(400).json({ error: 'Esta nota no tiene más de 1 año ni es saldo heredado' });
    console.error(err);
    res.status(500).json({ error: 'No se pudo cambiar la nota' });
  }
});

router.get('/cartera/notas-antiguas', requierePermiso('puedeVerCarteraGeneral'), async (_req, res) => {
  try {
    const notas = await notasAntiguas();
    res.json(notas);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar notas antiguas' });
  }
});

router.get('/cartera/clientes/:clienteId/notas', requierePermiso('puedeVerCarteraGeneral'), async (req, res) => {
  try {
    const incluirPagadas = req.query.incluirPagadas === 'true';
    const notas = await notasClienteCredito(req.params.clienteId, incluirPagadas);
    res.json(notas);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar las notas del cliente' });
  }
});

// multipart/form-data: "asignaciones"/"pagos" viajan como texto JSON, mas
// un archivo "foto" opcional -- solo obligatorio si alguno de los pagos
// es por transferencia (ver registrarPagoMultiNota).
router.post('/cartera/clientes/:clienteId/pagos', requierePermiso('puedeRegistrarPagos'), subidaComprobante.single('foto'), async (req, res) => {
  try {
    const asignacionesCrudo = typeof req.body.asignaciones === 'string' ? JSON.parse(req.body.asignaciones) : req.body.asignaciones;
    const pagosCrudo = typeof req.body.pagos === 'string' ? JSON.parse(req.body.pagos) : req.body.pagos;
    const { metodoPago } = req.body;
    if (!Array.isArray(asignacionesCrudo) || asignacionesCrudo.length === 0) {
      return res.status(400).json({ error: 'Debes enviar al menos una asignacion de pago', code: 'MONTO_INVALIDO' });
    }
    const asignacionesNormalizadas = asignacionesCrudo.map((a: any) => ({
      ventaId: String(a.ventaId),
      monto: Number(a.monto),
    }));
    // Compatibilidad: acepta tanto {metodoPago} (un solo metodo para todo
    // el pago) como {pagos: [{monto, metodoPago}, ...]} (repartido).
    const pagosNormalizados: { monto: number; metodoPago: string; fotoComprobanteKey?: string }[] = Array.isArray(pagosCrudo)
      ? pagosCrudo.map((p: any) => ({ monto: Number(p.monto), metodoPago: p.metodoPago }))
      : [{ monto: asignacionesNormalizadas.reduce((acc, a) => acc + a.monto, 0), metodoPago }];

    // Ver comentario equivalente en POST /ventas/:id/pagos -- no subir si
    // ningun pago repartido en realidad es por transferencia.
    if (req.file && pagosNormalizados.some((p) => p.metodoPago === 'transferencia' && p.monto > 0)) {
      const fotoComprobanteKey = await subirFotoComprobantePago(req.file.buffer, req.file.mimetype);
      for (const p of pagosNormalizados) {
        if (p.metodoPago === 'transferencia') p.fotoComprobanteKey = fotoComprobanteKey;
      }
    }

    const resultado = await registrarPagoMultiNota(
      req.params.clienteId,
      asignacionesNormalizadas,
      pagosNormalizados,
      req.usuario!.id
    );
    res.status(201).json(resultado);
  } catch (err) {
    if (err instanceof MontoPagoInvalidoError) {
      return res.status(400).json({ error: err.message, code: 'MONTO_INVALIDO' });
    }
    if (err instanceof SaldoAFavorInsuficienteError) {
      return res.status(400).json({ error: err.message, code: 'SALDO_A_FAVOR_INSUFICIENTE' });
    }
    if (err instanceof ComprobantePagoRequeridoError) {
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
    console.error(err);
    res.status(500).json({ error: 'Error al registrar el pago repartido entre notas' });
  }
});

router.get('/cartera/comprobante-pago/:grupoPagoId', requierePermiso('puedeVerCarteraGeneral'), async (req, res) => {
  try {
    const comprobante = await obtenerComprobantePagoPorGrupo(req.params.grupoPagoId);
    res.json(comprobante);
  } catch (err) {
    if (err instanceof ComprobantePagoNoEncontradoError) {
      return res.status(404).json({ error: err.message, code: 'COMPROBANTE_NO_ENCONTRADO' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al reconstruir el comprobante' });
  }
});

router.get('/cartera/clientes/:clienteId/pagos', requierePermiso('puedeVerCarteraGeneral'), async (req, res) => {
  try {
    const grupos = await pagosClienteAgrupados(req.params.clienteId);
    res.json(grupos);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar los pagos del cliente' });
  }
});

router.post('/cartera/grupos-pago/:grupoKey/cancelar', requierePermiso('puedeRegistrarPagos'), async (req, res) => {
  try {
    const resultado = await cancelarGrupoPago(
      req.params.grupoKey,
      req.usuario!.id,
      contextoDe(req)
    );
    res.json(resultado);
  } catch (err) {
    if (err instanceof PagoYaCanceladoError) {
      return res.status(409).json({ error: err.message, code: 'PAGO_YA_CANCELADO' });
    }
    if (await responderSiFaltaAutorizacion(res, err)) return;
    console.error(err);
    res.status(500).json({ error: 'Error al cancelar el pago' });
  }
});

router.get('/ventas/:id/pagos', requierePermiso('puedeVerCarteraGeneral'), async (req, res) => {
  try {
    const pagos = await pagosVenta(req.params.id);
    res.json(pagos);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar los pagos de la venta' });
  }
});

// multipart/form-data: "pagos" viaja como texto JSON (multer no parsea
// JSON en el body), mas un archivo "foto" opcional -- solo obligatorio
// si alguno de los pagos es por transferencia (ver registrarPagoVenta).
router.post('/ventas/:id/pagos', requierePermiso('puedeRegistrarPagos'), subidaComprobante.single('foto'), async (req, res) => {
  try {
    // Compatibilidad: acepta tanto {monto, metodoPago} (un solo metodo)
    // como {pagos: [{monto, metodoPago}, ...]} (repartido en varios), y
    // "pagos" como JSON ya parseado (fetch normal) o como string (FormData).
    const pagosCrudo = typeof req.body.pagos === 'string' ? JSON.parse(req.body.pagos) : req.body.pagos;
    const pagos: { monto: number; metodoPago: string; fotoComprobanteKey?: string }[] = Array.isArray(pagosCrudo)
      ? pagosCrudo.map((p: any) => ({ monto: Number(p.monto), metodoPago: p.metodoPago }))
      : [{ monto: Number(req.body.monto), metodoPago: req.body.metodoPago }];

    // Solo se sube la foto si en verdad hace falta -- un archivo que haya
    // quedado seleccionado en el formulario de una transferencia que
    // luego se puso en $0 no debe subirse ni bloquear un pago 100% en
    // efectivo (ni gastar una subida a R2 de balde).
    if (req.file && pagos.some((p) => p.metodoPago === 'transferencia' && p.monto > 0)) {
      const fotoComprobanteKey = await subirFotoComprobantePago(req.file.buffer, req.file.mimetype);
      for (const p of pagos) {
        if (p.metodoPago === 'transferencia') p.fotoComprobanteKey = fotoComprobanteKey;
      }
    }

    const pago = await registrarPagoVenta(req.params.id, pagos, req.usuario!.id);
    res.status(201).json(pago);
  } catch (err) {
    if (err instanceof MontoPagoInvalidoError) {
      return res.status(400).json({ error: err.message, code: 'MONTO_INVALIDO' });
    }
    if (err instanceof SaldoAFavorInsuficienteError) {
      return res.status(400).json({ error: err.message, code: 'SALDO_A_FAVOR_INSUFICIENTE' });
    }
    if (err instanceof ComprobantePagoRequeridoError) {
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
    console.error(err);
    res.status(500).json({ error: 'Error al registrar el pago de la venta' });
  }
});

// Foto del comprobante de una transferencia cobrada AL HACER LA VENTA: el
// cobro se guarda como siempre (JSON, funciona sin conexion) y despues se
// sube la foto aparte. Solo la puede subir quien hizo la venta o quien
// puede registrar pagos, y solo a pagos que todavia no tienen foto.
router.post('/ventas/:id/comprobante-transferencia', subidaComprobante.single('foto'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Falta la foto del comprobante.', code: 'FOTO_REQUERIDA' });
    const venta = await obtenerVendedorDeVenta(req.params.id);
    if (!venta) return res.status(404).json({ error: 'No se encontró la nota.' });
    const usuario = req.usuario!;
    const puede = usuario.rolBase === 'administrador' || usuario.permisos?.puedeRegistrarPagos || venta.vendedorId === usuario.id;
    if (!puede) return res.status(403).json({ error: 'No tienes permiso para hacer esto' });

    const pagos = await pagosSinComprobante({ ventaId: req.params.id });
    if (pagos.length === 0) {
      return res.status(409).json({ error: 'Esta nota no tiene pagos por transferencia sin foto.', code: 'SIN_PAGOS_SIN_FOTO' });
    }
    const key = await subirFotoComprobantePago(req.file.buffer, req.file.mimetype);
    const actualizados = await adjuntarComprobanteAPagos(pagos.map((p) => p.id), key);
    res.json({ actualizados });
  } catch (err) {
    responderErrorFotoPago(res, err);
  }
});

// Agregar despues la foto a un pago por transferencia que no la tiene
// (ventas sin conexion, o de antes de pedir la foto en el cobro).
router.post('/ventas/pagos/:pagoId/comprobante', requierePermiso('puedeRegistrarPagos'), subidaComprobante.single('foto'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Falta la foto del comprobante.', code: 'FOTO_REQUERIDA' });
    const pagos = await pagosSinComprobante({ pagoId: req.params.pagoId });
    if (pagos.length === 0) {
      return res.status(409).json({ error: 'Este pago ya tiene foto o no es una transferencia vigente.', code: 'SIN_PAGOS_SIN_FOTO' });
    }
    const key = await subirFotoComprobantePago(req.file.buffer, req.file.mimetype);
    const actualizados = await adjuntarComprobanteAPagos(pagos.map((p) => p.id), key);
    res.json({ actualizados });
  } catch (err) {
    responderErrorFotoPago(res, err);
  }
});

// Cambiar la foto de un pago por transferencia que ya tiene una. Solo admin.
// Se valida antes de subir para no dejar en R2 una foto que no se usa. La
// foto vieja se queda en R2 como respaldo.
router.put('/ventas/pagos/:pagoId/comprobante', requiereAdmin, subidaComprobante.single('foto'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Falta la foto del comprobante.', code: 'FOTO_REQUERIDA' });
    const pagoId = req.params.pagoId;
    await validarPagoParaCambiarFoto(pagoId);
    const key = await subirFotoComprobantePago(req.file.buffer, req.file.mimetype);
    const { actualizados, keyAnterior } = await reemplazarComprobantePago(pagoId, key, req.usuario!.id);
    console.log('[foto pago cambiada]', { pagoId, admin: req.usuario!.nombre, keyAnterior, actualizados });
    res.json({ actualizados });
  } catch (err) {
    if (err instanceof PagoNoEncontradoParaCambiarError) return res.status(404).json({ error: err.message });
    if (err instanceof PagoSinFotoParaCambiarError) {
      return res.status(409).json({ error: err.message, code: 'PAGO_SIN_FOTO_PARA_CAMBIAR' });
    }
    responderErrorFotoPago(res, err);
  }
});

function responderErrorFotoPago(res: any, err: unknown) {
  if (err instanceof BackupNoConfiguradoError) {
    return res.status(500).json({
      error: 'El almacenamiento de fotos de comprobante no esta configurado. Avisa al administrador del sistema.',
      code: 'ALMACENAMIENTO_NO_CONFIGURADO',
    });
  }
  if ((err as any)?.code === 'P2025') return res.status(404).json({ error: 'No se encontró el pago.' });
  console.error(err);
  return res.status(500).json({ error: 'Error al guardar la foto del comprobante' });
}

router.get('/ventas/pagos/:pagoId/comprobante', requierePermiso('puedeVerCarteraGeneral'), async (req, res) => {
  try {
    const pago = await obtenerPagoVentaPorId(req.params.pagoId);
    if (!pago.fotoComprobanteKey) {
      return res.status(404).json({ error: 'Este pago no tiene foto de comprobante.' });
    }
    const { cuerpo, contentType } = await descargarFotoComprobantePago(pago.fotoComprobanteKey);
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

// Foto anterior de un cambio de foto (solo admin). No choca con
// /ventas/pagos/:pagoId/comprobante: tiene otra cantidad de segmentos.
router.get('/ventas/pagos/cambios-foto/:cambioId/foto-anterior', requiereAdmin, async (req, res) => {
  try {
    const cambio = await prisma.cambioFotoPago.findUnique({ where: { id: req.params.cambioId } });
    if (!cambio) return res.status(404).json({ error: 'No se encontró el cambio de foto.' });
    const { cuerpo, contentType } = await descargarFotoComprobantePago(cambio.keyAnterior);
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
    res.status(500).json({ error: 'Error al obtener la foto anterior' });
  }
});

router.post('/ventas/:ventaId/pagos/:pagoId/cancelar', requierePermiso('puedeRegistrarPagos'), async (req, res) => {
  try {
    const pago = await cancelarPagoVenta(
      req.params.pagoId,
      req.usuario!.id,
      contextoDe(req)
    );
    res.json(pago);
  } catch (err) {
    if (err instanceof PagoYaCanceladoError) {
      return res.status(409).json({ error: err.message, code: 'PAGO_YA_CANCELADO' });
    }
    if (await responderSiFaltaAutorizacion(res, err)) return;
    console.error(err);
    res.status(500).json({ error: 'Error al cancelar el pago' });
  }
});
