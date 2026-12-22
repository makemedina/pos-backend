// Gastos y automoviles.
// Se monta en routes/index.ts (despues de pedir sesion, salvo entrada.ts).
import { Router } from 'express';
import { contextoDe, responderSiFaltaAutorizacion } from '../services/autorizacion';
import { fechaLocalDesdeString } from '../utils/fecha';
import {
  crearCategoriaGasto,
  actualizarCategoriaGasto,
  listarAutomoviles,
  crearAutomovil,
  actualizarAutomovil,
  AutomovilRequeridoError,
  USOS_AUTOMOVIL,
  crearGasto,
  actualizarGasto,
  listarCategoriasGasto,
  listarGastos,
  cancelarGasto,
  GastoYaCanceladoError,
  subirFotoComprobanteGasto,
  descargarFotoComprobanteGasto,
  obtenerGastoPorId,
  puedeVerGasto,
  proveedoresUsadosEnGastos,
  KilometrajeGastoError,
  MetodoPagoInvalidoError,
  validarMetodoPago,
} from '../services/gastos.service';
import { TipoFotoInvalidoError, subirImagenR2 } from '../services/imagenesR2.service';
import { KilometrajeMenorError } from '../services/mantenimiento.service';

import { requiereAdmin } from '../middleware/auth';
import { SaldoBancoInsuficienteError } from '../services/configuracion.service';
import { BackupNoConfiguradoError } from '../services/backup.service';
import { subidaComprobante } from './comun';

export const router = Router();

// ---------- GASTOS ----------

router.get('/gastos/categorias', async (_req, res) => {
  try {
    const categorias = await listarCategoriasGasto();
    res.json(categorias);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al listar categorias de gasto' });
  }
});

router.post('/gastos/categorias', async (req, res) => {
  try {
    const categoria = await crearCategoriaGasto(req.body.nombre, req.body.departamento);
    res.status(201).json(categoria);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al crear la categoria' });
  }
});

router.put('/gastos/categorias/:id', requiereAdmin, async (req, res) => {
  try {
    const { nombre, departamento, activa, usoAutomovil } = req.body;
    if (nombre !== undefined && (typeof nombre !== 'string' || !nombre.trim())) {
      return res.status(400).json({ error: 'El nombre de la subcategoría no puede ir vacío.' });
    }
    if (departamento !== undefined && (typeof departamento !== 'string' || !departamento.trim())) {
      return res.status(400).json({ error: 'Elige una categoría.' });
    }
    if (activa !== undefined && typeof activa !== 'boolean') {
      return res.status(400).json({ error: 'Valor inválido para activa.' });
    }
    if (usoAutomovil !== undefined && !USOS_AUTOMOVIL.includes(usoAutomovil)) {
      return res.status(400).json({ error: 'Valor inválido para usoAutomovil.' });
    }
    const categoria = await actualizarCategoriaGasto(String(req.params.id), {
      nombre: nombre?.trim(),
      departamento: departamento?.trim(),
      activa,
      usoAutomovil,
    });
    res.json(categoria);
  } catch (err: any) {
    if (err?.code === 'P2025') {
      return res.status(404).json({ error: 'Esa subcategoría ya no existe.' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al actualizar la subcategoría' });
  }
});

// Automoviles: cualquiera los lista (para elegir al registrar un gasto de
// transporte); solo el administrador los agrega o edita.
router.get('/automoviles', async (_req, res) => {
  try {
    res.json(await listarAutomoviles());
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al listar automóviles' });
  }
});

router.post('/automoviles', requiereAdmin, async (req, res) => {
  try {
    const { nombre, placas, sinOdometro } = req.body || {};
    if (typeof nombre !== 'string' || !nombre.trim()) {
      return res.status(400).json({ error: 'Escribe el nombre del automóvil.' });
    }
    const automovil = await crearAutomovil(
      nombre.trim(),
      typeof placas === 'string' ? placas.trim() : undefined,
      sinOdometro === true
    );
    res.status(201).json(automovil);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al agregar el automóvil' });
  }
});

router.put('/automoviles/:id', requiereAdmin, async (req, res) => {
  try {
    const { nombre, placas, activo, sinOdometro } = req.body || {};
    if (nombre !== undefined && (typeof nombre !== 'string' || !nombre.trim())) {
      return res.status(400).json({ error: 'El nombre del automóvil no puede ir vacío.' });
    }
    if (activo !== undefined && typeof activo !== 'boolean') {
      return res.status(400).json({ error: 'Valor inválido para activo.' });
    }
    if (sinOdometro !== undefined && typeof sinOdometro !== 'boolean') {
      return res.status(400).json({ error: 'Valor inválido para sinOdometro.' });
    }
    const automovil = await actualizarAutomovil(String(req.params.id), {
      nombre: nombre?.trim(),
      placas: typeof placas === 'string' ? placas.trim() : placas === null ? null : undefined,
      activo,
      sinOdometro,
    });
    res.json(automovil);
  } catch (err: any) {
    if (err?.code === 'P2025') {
      return res.status(404).json({ error: 'Ese automóvil ya no existe.' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al actualizar el automóvil' });
  }
});

// Sugerencias del buscador de proveedor al capturar un gasto.
router.get('/gastos/proveedores-usados', async (_req, res) => {
  try {
    res.json(await proveedoresUsadosEnGastos());
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al listar los proveedores usados en gastos' });
  }
});

router.get('/gastos', async (req, res) => {
  try {
    const { periodo, desde, hasta, categoriaId, proveedorId, metodoPago, automovilId } = req.query;
    const gastos = await listarGastos(req.usuario!, {
      periodo: periodo as string | undefined,
      desde: desde as string | undefined,
      hasta: hasta as string | undefined,
      categoriaId: categoriaId as string | undefined,
      proveedorId: proveedorId as string | undefined,
      metodoPago: metodoPago as string | undefined,
      automovilId: automovilId as string | undefined,
    });
    res.json(gastos);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al listar gastos' });
  }
});

// multipart/form-data: los campos del gasto vienen como texto normal
// (req.body, gracias a multer) mas el archivo "foto" -- la foto del
// comprobante es obligatoria para registrar un gasto.
// Campos: "foto" (comprobante, obligatoria) y "fotoKilometraje" (odometro; la
// exige la subcategoria, ej. Gasolina, y se valida en el servicio).
router.post(
  '/gastos',
  subidaComprobante.fields([
    { name: 'foto', maxCount: 1 },
    { name: 'fotoKilometraje', maxCount: 1 },
  ]),
  async (req, res) => {
  try {
    // Antes de subir fotos: si la forma de pago no es valida no se sube nada.
    validarMetodoPago(req.body.metodoPago);
    if (!req.body.proveedorId) {
      return res.status(400).json({ error: 'Elige el proveedor del gasto.', code: 'PROVEEDOR_REQUERIDO' });
    }
    const archivos = (req.files || {}) as Record<string, Express.Multer.File[] | undefined>;
    const fotoComprobante = archivos.foto?.[0];
    const fotoKm = archivos.fotoKilometraje?.[0];
    if (!fotoComprobante) {
      return res.status(400).json({ error: 'Falta la foto del comprobante.', code: 'FOTO_REQUERIDA' });
    }
    const fotoComprobanteKey = await subirFotoComprobanteGasto(fotoComprobante.buffer, fotoComprobante.mimetype);
    const fotoKilometrajeKey = fotoKm ? await subirImagenR2(fotoKm.buffer, fotoKm.mimetype, 'kilometraje-gasolina/') : null;
    // registradoPorId ya no viene del body: siempre es quien esta logueado.
    // Solo el administrador puede elegir un dia distinto de hoy (fecha en
    // que se aplica el gasto) -- a cualquier otro usuario se le ignora
    // ese campo aunque lo mande, y el gasto queda con la fecha de hoy.
    const esAdmin = req.usuario!.rolBase === 'administrador';
    const { gasto, corteRecalculado } = await crearGasto({
      categoriaId: req.body.categoriaId,
      proveedorId: req.body.proveedorId,
      automovilId: req.body.automovilId || undefined,
      concepto: req.body.concepto,
      monto: Number(req.body.monto),
      metodoPago: req.body.metodoPago,
      registradoPorId: req.usuario!.id,
      fotoComprobanteKey,
      kilometraje: req.body.kilometraje,
      fotoKilometrajeKey,
      ...(esAdmin && req.body.fecha ? { fecha: fechaLocalDesdeString(req.body.fecha) } : {}),
    });
    res.status(201).json({ ...gasto, corteRecalculado });
  } catch (err) {
    if (err instanceof MetodoPagoInvalidoError) {
      return res.status(400).json({ error: err.message, code: 'METODO_PAGO_INVALIDO' });
    }
    if (err instanceof KilometrajeGastoError) {
      return res.status(400).json({ error: err.message, code: err.code });
    }
    if (err instanceof KilometrajeMenorError) {
      return res.status(400).json({ error: err.message, code: 'KILOMETRAJE_MENOR' });
    }
    if (err instanceof SaldoBancoInsuficienteError) {
      return res.status(400).json({ error: err.message, code: 'SALDO_BANCO_INSUFICIENTE' });
    }
    if (err instanceof AutomovilRequeridoError) {
      return res.status(400).json({ error: err.message, code: 'AUTOMOVIL_REQUERIDO' });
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
    res.status(500).json({ error: 'Error al registrar el gasto' });
  }
  },
);

router.get('/gastos/:id/comprobante', async (req, res) => {
  try {
    const gasto = await obtenerGastoPorId(req.params.id);
    if (!puedeVerGasto(gasto, req.usuario!)) {
      return res.status(403).json({ error: 'No tienes permiso para ver este comprobante.' });
    }
    if (!gasto.fotoComprobanteKey) {
      return res.status(404).json({ error: 'Este gasto no tiene foto de comprobante.' });
    }
    const { cuerpo, contentType } = await descargarFotoComprobanteGasto(gasto.fotoComprobanteKey);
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

// Editar un gasto ya registrado (concepto, monto, categoria, proveedor,
// metodo de pago y/o la fecha en que se aplica) es solo para
// administradores -- cualquier otro usuario solo puede cancelarlo.
router.put('/gastos/:id', requiereAdmin, async (req, res) => {
  try {
    const { categoriaId, proveedorId, automovilId, concepto, monto, metodoPago, fecha, kilometraje } = req.body || {};
    if (proveedorId !== undefined && !proveedorId) {
      return res.status(400).json({ error: 'El proveedor del gasto es obligatorio.', code: 'PROVEEDOR_REQUERIDO' });
    }
    const { gasto, cortesRecalculados } = await actualizarGasto(req.params.id, {
      ...(categoriaId !== undefined ? { categoriaId } : {}),
      ...(proveedorId !== undefined ? { proveedorId: proveedorId || null } : {}),
      ...(automovilId !== undefined ? { automovilId: automovilId || null } : {}),
      ...(concepto !== undefined ? { concepto } : {}),
      ...(monto !== undefined ? { monto: Number(monto) } : {}),
      ...(metodoPago !== undefined ? { metodoPago } : {}),
      ...(fecha !== undefined ? { fecha: fechaLocalDesdeString(fecha) } : {}),
      ...(kilometraje !== undefined ? { kilometraje: kilometraje === '' || kilometraje === null ? null : kilometraje } : {}),
    });
    res.json({ ...gasto, cortesRecalculados });
  } catch (err) {
    if (err instanceof MetodoPagoInvalidoError) {
      return res.status(400).json({ error: err.message, code: 'METODO_PAGO_INVALIDO' });
    }
    if (err instanceof AutomovilRequeridoError) {
      return res.status(400).json({ error: err.message, code: 'AUTOMOVIL_REQUERIDO' });
    }
    if (err instanceof KilometrajeGastoError) {
      return res.status(400).json({ error: err.message, code: err.code });
    }
    if (err instanceof KilometrajeMenorError) {
      return res.status(400).json({ error: err.message, code: 'KILOMETRAJE_MENOR' });
    }
    if (err instanceof GastoYaCanceladoError) {
      return res.status(409).json({ error: err.message, code: 'GASTO_YA_CANCELADO' });
    }
    if (err instanceof SaldoBancoInsuficienteError) {
      return res.status(400).json({ error: err.message, code: 'SALDO_BANCO_INSUFICIENTE' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al editar el gasto' });
  }
});

router.post('/gastos/:id/cancelar', async (req, res) => {
  try {
    const { gasto, corteRecalculado } = await cancelarGasto(
      req.params.id,
      req.usuario!.id,
      contextoDe(req)
    );
    res.json({ ...gasto, corteRecalculado });
  } catch (err) {
    if (err instanceof GastoYaCanceladoError) {
      return res.status(409).json({ error: err.message, code: 'GASTO_YA_CANCELADO' });
    }
    if (await responderSiFaltaAutorizacion(res, err)) return;
    console.error(err);
    res.status(500).json({ error: 'Error al cancelar el gasto' });
  }
});
