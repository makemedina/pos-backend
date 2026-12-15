// Corte de caja diario.
// Se monta en routes/index.ts (despues de pedir sesion, salvo entrada.ts).
import { Router } from 'express';
import { corteDelDia,guardarCorteCaja,listarCortes,actualizarCorteCaja,eliminarCorteCaja,CorteYaExisteError,CorteCompletadoError,modificarConteoCorte,completarCorte } from '../services/corte.service';
import { fechaLocalDesdeString } from '../utils/fecha';

import { requiereAdmin } from '../middleware/auth';

export const router = Router();

// ---------- CORTE DIARIO ----------

// El vendedor no ve bancos (ni cuanto lleva el sistema, ni lo capturado)
// ni "que tan bien le fue al negocio" (utilidad, inventario, balanza),
// aunque tenga el permiso de ver utilidad. Solo el administrador.
function ocultarBancoSiNoEsAdmin<T extends Record<string, any>>(req: any, dato: T): T {
  if (req.usuario!.rolBase === 'administrador') return dato;
  const {
    saldoBancoSistema, saldoBancoContado, balanzaTotal, balanzaAyer, balanzaEsperada, diferenciaCuadre,
    utilidadDia, gastosDia, valorInventario, bancoEsperado, balanzaSinConteo, ...resto
  } = dato;
  if (resto.corteExistente) {
    const { saldoBancoContado: _b, balanzaTotal: _t, utilidadDia: _u, valorInventario: _v, ...corte } = resto.corteExistente;
    (resto as any).corteExistente = corte;
  }
  return resto as T;
}

function numeroOpcional(valor: unknown): number | null {
  if (valor === null || valor === undefined || valor === '') return null;
  const n = Number(valor);
  return Number.isFinite(n) ? n : null;
}

function ocultarUtilidadSiNoTienePermiso<T extends Record<string, any>>(req: any, dato: T): T {
  const puedeVer = req.usuario!.rolBase === 'administrador' || req.usuario!.permisos?.puedeVerUtilidad;
  if (puedeVer) return dato;
  const { utilidadDia, gastosDia, valorInventario, balanzaTotal, balanzaAyer, balanzaEsperada, diferenciaCuadre, balanzaSinConteo, ...resto } = dato;
  return resto as T;
}

router.get('/corte', async (req, res) => {
  try {
    const fecha = req.query.fecha ? fechaLocalDesdeString(req.query.fecha as string) : new Date();
    const corte = await corteDelDia(fecha, req.usuario!);
    res.json(ocultarBancoSiNoEsAdmin(req, ocultarUtilidadSiNoTienePermiso(req, corte)));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al armar el corte del dia' });
  }
});

router.post('/corte/caja', async (req, res) => {
  try {
    const { efectivoContado, saldoBancoContado, fecha, observacion, efectivoCuadra } = req.body;
    const esAdmin = req.usuario!.rolBase === 'administrador';

    // Casilla obligatoria: el que guarda el corte confirma si el efectivo
    // de la liquidacion cuadra. Si no cuadra, tiene que explicar por que.
    if (typeof efectivoCuadra !== 'boolean') {
      return res.status(400).json({ error: 'Marca si el efectivo de la liquidación cuadra o no.' });
    }
    if (!efectivoCuadra && !String(observacion ?? '').trim()) {
      return res.status(400).json({ error: 'Si el efectivo no cuadra, escribe en la observación por qué.' });
    }

    // Elegir una fecha distinta a "hoy" es para casos especiales (como
    // capturar el punto de partida de ayer al arrancar el sistema) --
    // solo el administrador puede hacerlo.
    if (fecha && req.usuario!.rolBase !== 'administrador') {
      return res.status(403).json({ error: 'Solo un administrador puede capturar un corte con otra fecha.' });
    }

    // registradoPorId ya no viene del body: siempre es quien esta logueado.
    const corte = await guardarCorteCaja(
      req.usuario!.id,
      Number(efectivoContado),
      // El vendedor no captura banco: queda pendiente para el administrador.
      esAdmin ? numeroOpcional(saldoBancoContado) : null,
      fecha ? fechaLocalDesdeString(fecha) : undefined,
      observacion,
      efectivoCuadra,
      req.usuario!.nombre
    );
    res.status(201).json(corte);
  } catch (err) {
    if (err instanceof CorteYaExisteError) {
      return res.status(409).json({ error: err.message, code: 'CORTE_YA_EXISTE' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al guardar el corte de caja' });
  }
});

router.get('/corte/historial', async (req, res) => {
  try {
    const cortes = await listarCortes();
    const resultado = cortes.map((c) => ocultarBancoSiNoEsAdmin(req, ocultarUtilidadSiNoTienePermiso(req, c)));
    res.json(resultado);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar el historico de cortes' });
  }
});

// Editar un corte pasado (corregir el conteo) es sensible -- solo administrador.
router.put('/corte/caja/:id', requiereAdmin, async (req, res) => {
  try {
    const { efectivoContado, saldoBancoContado, observacion } = req.body;
    const corte = await actualizarCorteCaja(
      req.params.id,
      Number(efectivoContado),
      numeroOpcional(saldoBancoContado),
      observacion,
      req.usuario!.nombre
    );
    res.json(corte);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al actualizar el corte de caja' });
  }
});

// Paso 1 (corregir): modificar el conteo de efectivo, la casilla "cuadra"
// y la observacion mientras el administrador no complete el corte.
router.patch('/corte/caja/:id/conteo', async (req, res) => {
  try {
    const { efectivoContado, efectivoCuadra, observacion } = req.body;
    const efectivo = Number(efectivoContado);
    if (!Number.isFinite(efectivo)) return res.status(400).json({ error: 'Escribe el efectivo contado.' });
    if (typeof efectivoCuadra !== 'boolean') {
      return res.status(400).json({ error: 'Marca si el efectivo de la liquidación cuadra o no.' });
    }
    if (!efectivoCuadra && !String(observacion ?? '').trim()) {
      return res.status(400).json({ error: 'Si el efectivo no cuadra, escribe en la observación por qué.' });
    }
    const corte = await modificarConteoCorte(req.params.id, efectivo, efectivoCuadra, String(observacion ?? ''));
    res.json({ id: corte.id });
  } catch (err) {
    if (err instanceof CorteCompletadoError) return res.status(409).json({ error: err.message, code: 'CORTE_COMPLETADO' });
    console.error(err);
    res.status(500).json({ error: 'No se pudo modificar el corte' });
  }
});

// Paso 2: el administrador captura el banco y completa el corte.
router.post('/corte/caja/:id/completar', requiereAdmin, async (req, res) => {
  try {
    const banco = numeroOpcional(req.body?.saldoBancoContado);
    if (banco === null) return res.status(400).json({ error: 'Captura el saldo en banco para completar el corte.' });
    const corte = await completarCorte(req.params.id, banco, req.usuario!.nombre);
    res.json({ id: corte.id });
  } catch (err) {
    if (err instanceof CorteCompletadoError) return res.status(409).json({ error: err.message, code: 'CORTE_COMPLETADO' });
    console.error(err);
    res.status(500).json({ error: 'No se pudo completar el corte' });
  }
});

router.delete('/corte/caja/:id', requiereAdmin, async (req, res) => {
  try {
    await eliminarCorteCaja(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al eliminar el corte de caja' });
  }
});
