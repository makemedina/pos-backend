// Pedidos de clientes (agendados por dia; se convierten en venta al pesar).
// Se monta en routes/index.ts despues de pedir sesion.
import { Router } from 'express';
import { contextoDe, responderSiFaltaAutorizacion } from '../services/autorizacion';
import {
  StockInsuficienteError,
  MotivoBajoCostoFaltanteError,
  ClienteSinCreditoError,
  CargoDomicilioInvalidoError,
} from '../services/ventas.service';
import { SaldoAFavorInsuficienteError } from '../services/saldoAFavor.service';
import {
  listarPedidos,
  catalogoParaPedidos,
  obtenerPedido,
  crearPedido,
  actualizarPedido,
  convertirPedido,
  cancelarPedido,
  PedidoInvalidoError,
  PedidoNoEncontradoError,
  PedidoYaResueltoError,
} from '../services/pedidos.service';

export const router = Router();

// Errores propios del pedido; devuelve true si ya respondio.
function responderErrorPedido(err: unknown, res: import('express').Response) {
  if (err instanceof PedidoInvalidoError) {
    res.status(400).json({ error: err.message, code: 'PEDIDO_INVALIDO' });
    return true;
  }
  if (err instanceof PedidoNoEncontradoError) {
    res.status(404).json({ error: err.message, code: 'PEDIDO_NO_ENCONTRADO' });
    return true;
  }
  if (err instanceof PedidoYaResueltoError) {
    res.status(409).json({ error: err.message, code: 'PEDIDO_YA_RESUELTO' });
    return true;
  }
  return false;
}

router.get('/pedidos', async (req, res) => {
  try {
    const fecha = typeof req.query.fecha === 'string' ? req.query.fecha : undefined;
    const estado = typeof req.query.estado === 'string' ? req.query.estado : undefined;
    res.json(await listarPedidos({ fecha, estado }));
  } catch (err) {
    if (responderErrorPedido(err, res)) return;
    console.error(err);
    res.status(500).json({ error: 'Error al listar los pedidos' });
  }
});

// Antes de /pedidos/:id para que no se tome 'catalogo' como un id.
router.get('/pedidos/catalogo', async (_req, res) => {
  try {
    res.json(await catalogoParaPedidos());
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar el catalogo' });
  }
});

router.get('/pedidos/:id', async (req, res) => {
  try {
    res.json(await obtenerPedido(req.params.id));
  } catch (err) {
    if (responderErrorPedido(err, res)) return;
    console.error(err);
    res.status(500).json({ error: 'Error al consultar el pedido' });
  }
});

router.post('/pedidos', async (req, res) => {
  try {
    res.status(201).json(await crearPedido(req.body || {}, req.usuario!.id));
  } catch (err) {
    if (responderErrorPedido(err, res)) return;
    console.error(err);
    res.status(500).json({ error: 'Error al guardar el pedido' });
  }
});

router.put('/pedidos/:id', async (req, res) => {
  try {
    res.json(await actualizarPedido(req.params.id, req.body || {}));
  } catch (err) {
    if (responderErrorPedido(err, res)) return;
    console.error(err);
    res.status(500).json({ error: 'Error al actualizar el pedido' });
  }
});

// Mismos errores que POST /ventas (la conversion crea una venta normal).
router.post('/pedidos/:id/convertir', async (req, res) => {
  try {
    const resultado = await convertirPedido(req.params.id, {
      ...req.body,
      vendedorId: req.usuario!.id,
      autorizacion: contextoDe(req),
    });
    res.status(201).json(resultado);
  } catch (err) {
    if (responderErrorPedido(err, res)) return;
    if (err instanceof StockInsuficienteError) {
      return res.status(409).json({ error: err.message, code: 'STOCK_INSUFICIENTE' });
    }
    if (err instanceof MotivoBajoCostoFaltanteError) {
      return res.status(400).json({ error: err.message, code: 'MOTIVO_REQUERIDO' });
    }
    if (await responderSiFaltaAutorizacion(res, err)) return;
    if (err instanceof CargoDomicilioInvalidoError) {
      return res.status(400).json({ error: err.message, code: 'CARGO_DOMICILIO_INVALIDO' });
    }
    if (err instanceof ClienteSinCreditoError) {
      return res.status(403).json({ error: err.message, code: 'CLIENTE_SIN_CREDITO' });
    }
    if (err instanceof SaldoAFavorInsuficienteError) {
      return res.status(400).json({ error: err.message, code: 'SALDO_A_FAVOR_INSUFICIENTE' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al convertir el pedido en venta' });
  }
});

router.post('/pedidos/:id/cancelar', async (req, res) => {
  try {
    res.json(await cancelarPedido(req.params.id, req.usuario!.id));
  } catch (err) {
    if (responderErrorPedido(err, res)) return;
    console.error(err);
    res.status(500).json({ error: 'Error al cancelar el pedido' });
  }
});
