// Configuracion del negocio, herramientas de administracion, respaldos y bitacora.
// Se monta en routes/index.ts (despues de pedir sesion, salvo entrada.ts).
import { Router } from 'express';
import { cargarFacturasIniciales } from '../services/compras.service';
import { fechaLocalDesdeString } from '../utils/fecha';
import { registrarEvento,listarBitacora } from '../services/bitacora.service';

import { requiereAdmin } from '../middleware/auth';
import {
  ejecutarReset,
  cargarInventarioInicial,
  corregirEstadosPagoDesincronizados,
  ConfirmacionInvalidaError,
  DependenciaResetInvalidaError,
  type OpcionesReset,
} from '../services/admin.service';
import { obtenerConfiguracion,actualizarConfiguracion } from '../services/configuracion.service';
import { crearBackup,listarBackups,descargarBackup,eliminarBackup,restaurarBackup,BackupNoConfiguradoError } from '../services/backup.service';

export const router = Router();

// ---------- CONFIGURACION (negocio, recibo, impresora) ----------

router.get('/configuracion', async (req, res) => {
  try {
    const config = await obtenerConfiguracion();
    // El saldo del banco solo lo ve el administrador.
    if (req.usuario!.rolBase !== 'administrador') {
      const { saldoBancoActual, ...resto } = config as any;
      return res.json(resto);
    }
    res.json(config);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al obtener la configuracion' });
  }
});

router.put('/configuracion', requiereAdmin, async (req, res) => {
  try {
    const config = await actualizarConfiguracion(req.body);
    await registrarEvento(req, 'configuracion.actualizada', { detalle: { campos: Object.keys(req.body || {}) } });
    res.json(config);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al guardar la configuracion' });
  }
});

// ---------- HERRAMIENTAS DE ADMINISTRACION (uso puntual, no operacion diaria) ----------

router.post('/admin/resetear-transacciones', requiereAdmin, async (req, res) => {
  try {
    const confirmacion = req.body?.confirmacion || '';
    const opciones = (req.body?.opciones || {}) as OpcionesReset;
    if (confirmacion !== 'BORRAR TODO') {
      throw new ConfirmacionInvalidaError();
    }

    // Red de seguridad automatica antes de borrar nada: si los respaldos
    // no estan configurados en este ambiente, se sigue permitiendo el
    // reset (igual que el backup automatico de medianoche lo omite en
    // ese caso), pero se avisa en la respuesta para que el admin lo sepa.
    // Si SI estan configurados pero el respaldo falla por otra razon
    // (pg_dump, R2, etc.), se aborta sin borrar nada -- mejor no arriesgar
    // un borrado sin red de seguridad que fallar aqui.
    let respaldoCreado = false;
    try {
      await crearBackup('pre-reset');
      respaldoCreado = true;
    } catch (err) {
      if (err instanceof BackupNoConfiguradoError) {
        // sin red de seguridad disponible, mismo criterio que el cron
      } else {
        console.error('[reset] Fallo el respaldo previo, se aborta sin borrar nada:', err);
        const detalle = err instanceof Error ? err.message : String(err);
        return res.status(500).json({ error: `No se pudo crear el respaldo previo, no se borró nada: ${detalle}` });
      }
    }

    await ejecutarReset(confirmacion, opciones);
    await registrarEvento(req, 'admin.reset_transacciones', { detalle: { opciones, respaldoCreado } as any });
    res.json({ ok: true, respaldoCreado });
  } catch (err) {
    if (err instanceof ConfirmacionInvalidaError) {
      return res.status(400).json({ error: err.message, code: 'CONFIRMACION_INVALIDA' });
    }
    if (err instanceof DependenciaResetInvalidaError) {
      return res.status(400).json({ error: err.message, code: 'DEPENDENCIA_INVALIDA' });
    }
    console.error('[reset] Fallo el borrado:', err);
    const detalle = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: `Error al resetear los datos: ${detalle}` });
  }
});

router.post('/admin/cargar-inventario-inicial', requiereAdmin, async (req, res) => {
  try {
    const { filas, fecha } = req.body;
    if (!Array.isArray(filas) || filas.length === 0) {
      return res.status(400).json({ error: 'Manda al menos una fila.' });
    }
    const resultado = await cargarInventarioInicial(filas, fecha ? fechaLocalDesdeString(fecha) : undefined);
    res.status(201).json(resultado);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al cargar el inventario inicial' });
  }
});

router.post('/admin/cargar-facturas-iniciales', requiereAdmin, async (req, res) => {
  try {
    const { filas, fecha } = req.body;
    if (!Array.isArray(filas) || filas.length === 0) {
      return res.status(400).json({ error: 'Manda al menos una fila.' });
    }
    const resultado = await cargarFacturasIniciales(filas, fecha ? fechaLocalDesdeString(fecha) : undefined);
    res.status(201).json(resultado);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al cargar las facturas iniciales' });
  }
});

router.post('/admin/corregir-estados-pago', requiereAdmin, async (_req, res) => {
  try {
    const resultado = await corregirEstadosPagoDesincronizados();
    res.json(resultado);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al corregir los estados de pago' });
  }
});

// ---------- RESPALDOS (pg_dump completo, subido a Cloudflare R2) ----------

router.post('/admin/backups', requiereAdmin, async (req, res) => {
  try {
    const info = await crearBackup('manual');
    await registrarEvento(req, 'backup.creado', { objetivo: info.key });
    res.status(201).json(info);
  } catch (err) {
    if (err instanceof BackupNoConfiguradoError) {
      return res.status(503).json({ error: err.message, code: 'BACKUP_NO_CONFIGURADO' });
    }
    console.error('[backup] Fallo al crear:', err);
    res.status(500).json({ error: (err as Error).message || 'Error al crear el respaldo' });
  }
});

router.get('/admin/backups', requiereAdmin, async (_req, res) => {
  try {
    const lista = await listarBackups();
    res.json(lista);
  } catch (err) {
    if (err instanceof BackupNoConfiguradoError) {
      return res.status(503).json({ error: err.message, code: 'BACKUP_NO_CONFIGURADO' });
    }
    console.error('[backup] Fallo al listar:', err);
    res.status(500).json({ error: (err as Error).message || 'Error al listar los respaldos' });
  }
});

router.get('/admin/backups/descargar', requiereAdmin, async (req, res) => {
  try {
    const key = req.query.key as string;
    if (!key) return res.status(400).json({ error: 'Falta el respaldo a descargar.' });
    const stream = await descargarBackup(key);
    await registrarEvento(req, 'backup.descargado', { objetivo: key });
    const nombreArchivo = (key.split('/').pop() || 'respaldo').replace(/[^\w.\-]/g, '_');
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${nombreArchivo}"`);
    stream.pipe(res);
  } catch (err) {
    if (err instanceof BackupNoConfiguradoError) {
      return res.status(503).json({ error: err.message, code: 'BACKUP_NO_CONFIGURADO' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al descargar el respaldo' });
  }
});

router.delete('/admin/backups', requiereAdmin, async (req, res) => {
  try {
    const key = req.query.key as string;
    if (!key) return res.status(400).json({ error: 'Falta el respaldo a eliminar.' });
    await eliminarBackup(key);
    await registrarEvento(req, 'backup.eliminado', { objetivo: key });
    res.status(204).send();
  } catch (err) {
    if (err instanceof BackupNoConfiguradoError) {
      return res.status(503).json({ error: err.message, code: 'BACKUP_NO_CONFIGURADO' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al eliminar el respaldo' });
  }
});

// Restaurar reemplaza TODA la base de datos con lo que traiga el
// respaldo elegido -- por eso exige la misma confirmacion explicita por
// escrito que ya se usa para "reiniciar transacciones", y crea un
// respaldo de seguridad "pre-restauracion" automaticamente antes de
// tocar nada (ver backup.service.ts).
router.post('/admin/backups/restaurar', requiereAdmin, async (req, res) => {
  try {
    const { key, confirmacion } = req.body || {};
    if (!key) return res.status(400).json({ error: 'Falta el respaldo a restaurar.' });
    if (confirmacion !== 'RESTAURAR') {
      return res.status(400).json({ error: 'Escribe RESTAURAR para confirmar.', code: 'CONFIRMACION_INVALIDA' });
    }
    await registrarEvento(req, 'backup.restauracion_iniciada', { objetivo: key });
    await restaurarBackup(key);
    // La restauracion reemplaza la base completa (incluida esta bitacora),
    // asi que el evento final se escribe despues, ya sobre la base restaurada.
    await registrarEvento(req, 'backup.restaurado', { objetivo: key });
    res.json({ ok: true });
  } catch (err) {
    if (err instanceof BackupNoConfiguradoError) {
      return res.status(503).json({ error: err.message, code: 'BACKUP_NO_CONFIGURADO' });
    }
    console.error(err);
    res.status(500).json({ error: (err as Error).message || 'Error al restaurar el respaldo' });
  }
});

// Bitacora de seguridad (solo administrador, solo lectura).
router.get('/admin/bitacora', requiereAdmin, async (req, res) => {
  try {
    const desde = req.query.desde ? new Date(String(req.query.desde)) : undefined;
    res.json(
      await listarBitacora({
        desde: desde && !isNaN(desde.getTime()) ? desde : undefined,
        evento: req.query.evento ? String(req.query.evento) : undefined,
        usuarioId: req.query.usuarioId ? String(req.query.usuarioId) : undefined,
        limite: req.query.limite ? Number(req.query.limite) : undefined,
      })
    );
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar la bitacora' });
  }
});
