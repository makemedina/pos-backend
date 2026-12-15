// Proveedores y sus costos.
// Se monta en routes/index.ts (despues de pedir sesion, salvo entrada.ts).
import { buscarProveedores,crearProveedorRapido,importarProveedores,listarProveedores,actualizarProveedor,eliminarProveedor,ProveedorConInformacionLigadaError } from '../services/proveedores.service';
import { listarCostosProveedor,guardarCostoProveedor,eliminarCostoProveedor,ultimoCostoCompra,tablaPreciosProveedores } from '../services/costosProveedor.service';
import { Router } from 'express';

import { requiereAdmin,requierePermiso } from '../middleware/auth';

export const router = Router();

// ---------- PROVEEDORES ----------

router.get('/proveedores', async (req, res) => {
  try {
    const query = (req.query.q as string) || '';
    const proveedores = await buscarProveedores(query);
    res.json(proveedores);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al buscar proveedores' });
  }
});

router.get('/proveedores/todos', async (req, res) => {
  try {
    const proveedores = await listarProveedores();
    res.json(proveedores);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al listar los proveedores' });
  }
});

router.post('/proveedores', requierePermiso('puedeRegistrarCompras'), async (req, res) => {
  try {
    const { nombre, telefono } = req.body;
    const proveedor = await crearProveedorRapido(nombre, telefono);
    res.status(201).json(proveedor);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al crear el proveedor' });
  }
});

router.put('/proveedores/:id', requierePermiso('puedeRegistrarCompras'), async (req, res) => {
  try {
    const { nombre, telefono } = req.body;
    const proveedor = await actualizarProveedor(req.params.id, { nombre, telefono });
    res.json(proveedor);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al actualizar el proveedor' });
  }
});

router.delete('/proveedores/:id', requiereAdmin, async (req, res) => {
  try {
    await eliminarProveedor(req.params.id);
    res.status(204).send();
  } catch (err) {
    if (err instanceof ProveedorConInformacionLigadaError) {
      return res.status(409).json({ error: err.message, code: 'TIENE_INFORMACION_LIGADA' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al eliminar el proveedor' });
  }
});

router.post('/proveedores/importar', async (req, res) => {
  try {
    const { nombres } = req.body;
    if (!Array.isArray(nombres) || nombres.length === 0) {
      return res.status(400).json({ error: 'Manda al menos un nombre para importar.' });
    }
    const resultado = await importarProveedores(nombres);
    res.status(201).json(resultado);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al importar los proveedores' });
  }
});

router.get('/costos-proveedores/tabla', requierePermiso('puedeVerCostos'), async (_req, res) => {
  try {
    res.json(await tablaPreciosProveedores());
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al armar la tabla de precios' });
  }
});

router.get('/proveedores/:id/costos', requierePermiso('puedeVerCostos'), async (req, res) => {
  try {
    const costos = await listarCostosProveedor(req.params.id);
    res.json(costos);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al listar los costos del proveedor' });
  }
});

router.get('/proveedores/:id/costos/:varianteId/ultima-compra', requierePermiso('puedeVerCostos'), async (req, res) => {
  try {
    const ultimo = await ultimoCostoCompra(req.params.id, req.params.varianteId);
    res.json(ultimo);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar el ultimo costo de compra' });
  }
});

router.put('/proveedores/:id/costos/:varianteId', requierePermiso('puedeVerCostos'), async (req, res) => {
  try {
    const { costo } = req.body;
    if (typeof costo !== 'number' || costo <= 0) {
      return res.status(400).json({ error: 'El costo debe ser un número mayor a cero.' });
    }
    const registro = await guardarCostoProveedor(req.params.id, req.params.varianteId, costo);
    res.json(registro);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al guardar el costo' });
  }
});

router.delete('/proveedores/:id/costos/:varianteId', requierePermiso('puedeVerCostos'), async (req, res) => {
  try {
    await eliminarCostoProveedor(req.params.id, req.params.varianteId);
    res.status(204).send();
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al eliminar el costo' });
  }
});
