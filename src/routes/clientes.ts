// Clientes.
// Se monta en routes/index.ts (despues de pedir sesion, salvo entrada.ts).
import { Router } from 'express';
import { TIPOS_CLIENTE } from '../services/analitica.service';
import { saldoAFavorDisponible } from '../services/saldoAFavor.service';
import { fechaLocalDesdeString } from '../utils/fecha';
import {
  buscarClientes,
  crearClienteRapido,
  telefonoClienteValido,
  MENSAJE_TELEFONO_INVALIDO,
  crearCliente,
  importarClientes,
  cargarSaldosIniciales,
  migrarSaldoInicialANotas,
  listarClientesConSaldo,
  obtenerClienteDetalle,
  actualizarCliente,
  eliminarCliente,
  ClienteConInformacionLigadaError,
  ventasDeCliente,
  movimientosDeCliente,
  ultimosPreciosCliente,
  actualizarDiasLlamadaCliente,
  listarNotasCliente,
  agregarNotaCliente,
  eliminarNotaCliente,
  NotaClienteAjenaError,
  listarLlamadasDeHoy,
  actualizarLlamadaCliente,
} from '../services/clientes.service';

import { requiereAdmin } from '../middleware/auth';

export const router = Router();

// ---------- CLIENTES ----------

router.get('/clientes', async (req, res) => {
  try {
    const query = (req.query.q as string) || '';
    const clientes = await buscarClientes(query);
    res.json(clientes);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al buscar clientes' });
  }
});

// IMPORTANTE: esta ruta debe ir ANTES que '/clientes/:id', si no Express
// interpretaria "todos" como si fuera un id.
router.get('/clientes/todos', async (req, res) => {
  try {
    const filtro = (req.query.filtro as 'todos' | 'conDeuda' | 'sinDeuda') || 'todos';
    const clientes = await listarClientesConSaldo(filtro);
    res.json(clientes);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al listar clientes' });
  }
});

router.post('/clientes', async (req, res) => {
  try {
    const {
      nombre,
      telefono,
      nombreContacto,
      origen,
      calle,
      colonia,
      ciudad,
      estado,
      codigoPostal,
      calleEntrega,
      coloniaEntrega,
      ciudadEntrega,
      estadoEntrega,
      codigoPostalEntrega,
      googleMapsUrl,
      notas,
    } = req.body;
    const telefonoValido = telefonoClienteValido(telefono);
    if (!telefonoValido) {
      return res.status(400).json({ error: MENSAJE_TELEFONO_INVALIDO });
    }
    const tieneDatosExtra = calle || colonia || ciudad || estado || codigoPostal || nombreContacto || googleMapsUrl || notas;
    const cliente = tieneDatosExtra
      ? await crearCliente({
          nombre,
          telefono: telefonoValido,
          nombreContacto,
          origen,
          calle,
          colonia,
          ciudad,
          estado,
          codigoPostal,
          calleEntrega,
          coloniaEntrega,
          ciudadEntrega,
          estadoEntrega,
          codigoPostalEntrega,
          googleMapsUrl,
          notas,
        })
      : await crearClienteRapido(nombre, telefonoValido, origen);
    res.status(201).json(cliente);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al crear el cliente' });
  }
});

router.post('/clientes/importar', async (req, res) => {
  try {
    const { nombres } = req.body;
    if (!Array.isArray(nombres) || nombres.length === 0) {
      return res.status(400).json({ error: 'Manda al menos un nombre para importar.' });
    }
    const resultado = await importarClientes(nombres);
    res.status(201).json(resultado);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al importar los clientes' });
  }
});

router.post('/clientes/saldos-iniciales', requiereAdmin, async (req, res) => {
  try {
    const { filas, fecha } = req.body;
    if (!Array.isArray(filas) || filas.length === 0) {
      return res.status(400).json({ error: 'Manda al menos una fila.' });
    }
    const resultado = await cargarSaldosIniciales(filas, req.usuario!.id, fecha ? fechaLocalDesdeString(fecha) : undefined);
    res.status(201).json(resultado);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al cargar los saldos iniciales' });
  }
});

router.post('/clientes/migrar-saldo-inicial', requiereAdmin, async (req, res) => {
  try {
    const { fecha } = req.body;
    const resultado = await migrarSaldoInicialANotas(req.usuario!.id, fecha ? fechaLocalDesdeString(fecha) : undefined);
    res.status(201).json(resultado);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al migrar los saldos iniciales' });
  }
});

router.get('/clientes/:id', async (req, res) => {
  try {
    const cliente = await obtenerClienteDetalle(req.params.id);
    res.json(cliente);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al obtener el cliente' });
  }
});

router.put('/clientes/:id', async (req, res) => {
  try {
    const {
      nombre,
      telefono,
      nombreContacto,
      origen,
      calle,
      colonia,
      ciudad,
      estado,
      codigoPostal,
      calleEntrega,
      coloniaEntrega,
      ciudadEntrega,
      estadoEntrega,
      codigoPostalEntrega,
      googleMapsUrl,
      notas,
      permiteVentaCredito,
      tipo,
    } = req.body;
    if (tipo !== undefined && tipo !== null && tipo !== '' && !TIPOS_CLIENTE.includes(tipo)) {
      return res.status(400).json({ error: 'Tipo de cliente no válido' });
    }
    // Si viene el telefono (la pantalla de edicion siempre lo manda), tiene
    // que ser valido -- asi los clientes viejos sin telefono se corrigen la
    // proxima vez que alguien los edite.
    let telefonoValido: string | undefined;
    if (telefono !== undefined) {
      telefonoValido = telefonoClienteValido(telefono) ?? undefined;
      if (!telefonoValido) {
        return res.status(400).json({ error: MENSAJE_TELEFONO_INVALIDO });
      }
    }
    const datos: any = {
      nombre,
      nombreContacto,
      telefono: telefonoValido,
      origen: origen || undefined,
      calle,
      colonia,
      ciudad,
      estado,
      codigoPostal,
      calleEntrega,
      coloniaEntrega,
      ciudadEntrega,
      estadoEntrega,
      codigoPostalEntrega,
      googleMapsUrl,
      notas,
      // '' o null = volver a "sin clasificar"; undefined = no se toca.
      tipo: tipo === undefined ? undefined : tipo || null,
    };
    // El switch de credito solo lo puede cambiar un administrador, sin
    // importar lo que venga en el body si quien llama no lo es.
    if (permiteVentaCredito !== undefined && req.usuario!.rolBase === 'administrador') {
      datos.permiteVentaCredito = permiteVentaCredito;
    }
    const cliente = await actualizarCliente(req.params.id, datos);
    res.json(cliente);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al actualizar el cliente' });
  }
});

router.get('/clientes/:id/notas', async (req, res) => {
  try {
    res.json(await listarNotasCliente(req.params.id));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al cargar las notas del cliente' });
  }
});

router.post('/clientes/:id/notas', async (req, res) => {
  try {
    const texto = typeof req.body.texto === 'string' ? req.body.texto.trim() : '';
    if (!texto) {
      return res.status(400).json({ error: 'Escribe la nota antes de guardarla.' });
    }
    res.status(201).json(await agregarNotaCliente(req.params.id, texto, req.usuario!.id));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al guardar la nota' });
  }
});

router.delete('/clientes/notas/:notaId', async (req, res) => {
  try {
    await eliminarNotaCliente(req.params.notaId, req.usuario!.id, req.usuario!.rolBase === 'administrador');
    res.status(204).end();
  } catch (err) {
    if (err instanceof NotaClienteAjenaError) {
      return res.status(403).json({ error: err.message });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al borrar la nota' });
  }
});

router.put('/clientes/:id/dias-llamada', async (req, res) => {
  try {
    const { dias } = req.body;
    if (!Array.isArray(dias)) {
      return res.status(400).json({ error: 'dias debe ser una lista de numeros' });
    }
    const diasLlamada = await actualizarDiasLlamadaCliente(req.params.id, dias);
    res.json({ diasLlamada });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al guardar los dias de llamada' });
  }
});

router.get('/clientes/llamadas/hoy', async (_req, res) => {
  try {
    const llamadas = await listarLlamadasDeHoy();
    res.json(llamadas);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar las llamadas de hoy' });
  }
});

router.post('/clientes/:id/llamadas/hoy', async (req, res) => {
  try {
    const { hecha, notas, hizoPedido } = req.body;
    const datos: { hecha?: boolean; notas?: string; hizoPedido?: boolean } = {};
    if (hecha !== undefined) datos.hecha = !!hecha;
    if (notas !== undefined) datos.notas = String(notas);
    if (hizoPedido !== undefined) datos.hizoPedido = !!hizoPedido;
    await actualizarLlamadaCliente(req.params.id, datos, req.usuario!.id);
    res.status(204).send();
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al registrar la llamada' });
  }
});

router.delete('/clientes/:id', requiereAdmin, async (req, res) => {
  try {
    await eliminarCliente(req.params.id);
    res.status(204).send();
  } catch (err) {
    if (err instanceof ClienteConInformacionLigadaError) {
      return res.status(409).json({ error: err.message, code: 'TIENE_INFORMACION_LIGADA' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al eliminar el cliente' });
  }
});

router.get('/clientes/:id/ventas', async (req, res) => {
  try {
    const ventas = await ventasDeCliente(req.params.id);
    res.json(ventas);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al obtener las ventas del cliente' });
  }
});

router.get('/clientes/:id/movimientos', async (req, res) => {
  try {
    const movimientos = await movimientosDeCliente(req.params.id);
    res.json(movimientos);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al obtener los movimientos del cliente' });
  }
});

router.get('/clientes/:id/ultimos-precios', async (req, res) => {
  try {
    const precios = await ultimosPreciosCliente(req.params.id);
    res.json(precios);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al obtener los ultimos precios del cliente' });
  }
});

router.get('/clientes/:id/saldo-a-favor', async (req, res) => {
  try {
    const disponible = await saldoAFavorDisponible(req.params.id);
    res.json({ disponible });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar el saldo a favor del cliente' });
  }
});
