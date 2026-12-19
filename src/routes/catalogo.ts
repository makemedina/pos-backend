// Catalogo de productos y variantes.
// Se monta en routes/index.ts (despues de pedir sesion, salvo entrada.ts).
import { listarCatalogo,buscarVariantes,crearVarianteRapida,buscarProductos,variantesDeProducto,listarProductosGestion,historialVariante,actualizarProducto,NombreProductoInvalidoError,NombreProductoDuplicadoError,actualizarMarcaVariante,MarcaInvalidaError,MarcaDuplicadaError,VarianteNoEncontradaError,VarianteInvalidaError,VarianteDuplicadaError } from '../services/catalogo.service';
import { Router } from 'express';

import { requierePermiso } from '../middleware/auth';

export const router = Router();

// ---------- CATALOGO ----------

router.get('/catalogo', async (_req, res) => {
  try {
    const catalogo = await listarCatalogo();
    res.json(catalogo);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar el catalogo' });
  }
});

router.get('/catalogo/buscar', async (req, res) => {
  try {
    const query = (req.query.q as string) || '';
    const variantes = await buscarVariantes(query);
    res.json(variantes);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al buscar productos' });
  }
});

router.post('/catalogo/variantes', requierePermiso('puedeRegistrarCompras'), async (req, res) => {
  try {
    const { nombreProducto, marca, precioVenta } = req.body;
    const variante = await crearVarianteRapida(nombreProducto, marca, precioVenta);
    res.status(201).json(variante);
  } catch (err) {
    if (err instanceof VarianteInvalidaError) {
      return res.status(400).json({ error: err.message, code: 'VARIANTE_INVALIDA' });
    }
    if (err instanceof VarianteDuplicadaError) {
      return res.status(409).json({ error: err.message, code: 'VARIANTE_DUPLICADA' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al crear la variante' });
  }
});

router.get('/catalogo/productos', async (req, res) => {
  try {
    const query = (req.query.q as string) || '';
    const productos = await buscarProductos(query);
    res.json(productos);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al buscar productos' });
  }
});

router.get('/catalogo/productos/:id/variantes', async (req, res) => {
  try {
    const variantes = await variantesDeProducto(req.params.id);
    res.json(variantes);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al buscar variantes del producto' });
  }
});

router.put('/catalogo/productos/:id', requierePermiso('puedeRegistrarCompras'), async (req, res) => {
  try {
    const producto = await actualizarProducto(req.params.id, req.body.nombre);
    res.json(producto);
  } catch (err) {
    if (err instanceof NombreProductoInvalidoError) {
      return res.status(400).json({ error: err.message, code: 'NOMBRE_INVALIDO' });
    }
    if (err instanceof NombreProductoDuplicadoError) {
      return res.status(409).json({ error: err.message, code: 'NOMBRE_DUPLICADO' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al actualizar el producto' });
  }
});

router.put('/catalogo/variantes/:id', requierePermiso('puedeRegistrarCompras'), async (req, res) => {
  try {
    const variante = await actualizarMarcaVariante(req.params.id, req.body.marca);
    res.json(variante);
  } catch (err) {
    if (err instanceof MarcaInvalidaError) {
      return res.status(400).json({ error: err.message, code: 'MARCA_INVALIDA' });
    }
    if (err instanceof MarcaDuplicadaError) {
      return res.status(409).json({ error: err.message, code: 'MARCA_DUPLICADA' });
    }
    if (err instanceof VarianteNoEncontradaError) {
      return res.status(404).json({ error: err.message, code: 'VARIANTE_NO_ENCONTRADA' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al actualizar la marca' });
  }
});

router.get('/catalogo/gestion', requierePermiso('puedeVerCostos'), async (_req, res) => {
  try {
    const productos = await listarProductosGestion();
    res.json(productos);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al listar productos' });
  }
});

router.get('/catalogo/variantes/:id/historial', requierePermiso('puedeVerCostos'), async (req, res) => {
  try {
    const historial = await historialVariante(req.params.id);
    res.json(historial);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al obtener el historial del producto' });
  }
});
