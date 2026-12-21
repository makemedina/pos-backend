// Sesion (salir, quien soy) y usuarios.
// Se monta en routes/index.ts (despues de pedir sesion, salvo entrada.ts).
import { Router } from 'express';
import { ZONA_HORARIA } from '../utils/fecha';
import {
  actualizarPermisosUsuario,
  cambiarPinUsuario,
  actualizarUsuario,
  crearUsuario,
  listarUsuarios,cerrarSesion,PinInvalidoError,
  DatosUsuarioInvalidosError,
  revocarSesionesUsuario
} from '../services/auth.service';
import { registrarEvento } from '../services/bitacora.service';
import { borrarFaceIdDeUsuario } from '../services/faceId.service';

import { requiereAdmin } from '../middleware/auth';

export const router = Router();

router.post('/auth/logout', async (req, res) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (token) await cerrarSesion(token);
  await registrarEvento(req, 'logout');
  res.status(204).send();
});

// Usado al abrir la app con un token guardado (ej. localStorage en el
// celular/PWA): valida que la sesion siga viva y regresa el usuario con
// sus permisos actuales, sin que el usuario tenga que volver a
// escribir telefono/PIN. requireAuth (linea arriba) ya rechaza con 401
// si el token no existe o expiro.
router.get('/auth/me', async (req, res) => {
  // zonaHoraria: el frontend la usa para mostrar fechas en la hora de la
  // sucursal y no en la del dispositivo.
  res.json({ usuario: req.usuario, zonaHoraria: ZONA_HORARIA });
});

// ---------- USUARIOS (solo administrador) ----------

router.get('/usuarios', requiereAdmin, async (_req, res) => {
  try {
    const usuarios = await listarUsuarios();
    res.json(usuarios);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al listar usuarios' });
  }
});

router.post('/usuarios', requiereAdmin, async (req, res) => {
  try {
    const { nombre, telefono, pin, rolBase } = req.body || {};
    const usuario = await crearUsuario({ nombre, telefono, pin, rolBase });
    await registrarEvento(req, 'usuario.creado', { objetivo: usuario.id, detalle: { rolBase: usuario.rolBase } });
    res.status(201).json(usuario);
  } catch (err) {
    if (err instanceof PinInvalidoError || err instanceof DatosUsuarioInvalidosError) {
      return res.status(400).json({ error: err.message });
    }
    if ((err as any)?.code === 'P2002') {
      return res.status(409).json({ error: 'Ya existe un usuario con ese telefono.' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al crear el usuario' });
  }
});

// Un usuario puede cambiar su propio PIN; para cambiar el de otro
// se necesita ser administrador.
router.put('/usuarios/:id/pin', async (req, res) => {
  try {
    const esUnoMismo = req.usuario!.id === req.params.id;
    if (!esUnoMismo && req.usuario!.rolBase !== 'administrador') {
      return res.status(403).json({ error: 'Solo puedes cambiar tu propio PIN' });
    }
    const usuario = await cambiarPinUsuario(req.params.id, req.body?.pin);
    // Un PIN nuevo invalida todas las demas sesiones de ese usuario (si
    // alguien mas conocia el PIN anterior, queda fuera).
    const header = req.headers.authorization || '';
    const tokenActual = esUnoMismo && header.startsWith('Bearer ') ? header.slice(7) : null;
    const sesionesCerradas = await revocarSesionesUsuario(req.params.id, tokenActual);
    // Lo mismo con Face ID: un PIN nuevo deja sin efecto los dispositivos
    // activados con el anterior (hay que volver a activarlos con el PIN nuevo).
    const faceIdBorrados = await borrarFaceIdDeUsuario(req.params.id);
    await registrarEvento(req, 'usuario.pin_cambiado', { objetivo: req.params.id, detalle: { sesionesCerradas, faceIdBorrados } });
    res.json(usuario);
  } catch (err) {
    if (err instanceof PinInvalidoError) return res.status(400).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: 'Error al cambiar el PIN' });
  }
});

router.put('/usuarios/:id', async (req, res) => {
  try {
    const esUnoMismo = req.usuario!.id === req.params.id;
    if (!esUnoMismo && req.usuario!.rolBase !== 'administrador') {
      return res.status(403).json({ error: 'Solo puedes editar tus propios datos' });
    }
    const { nombre, telefono } = req.body || {};
    const usuario = await actualizarUsuario(req.params.id, { nombre, telefono });
    await registrarEvento(req, 'usuario.actualizado', { objetivo: req.params.id, detalle: { nombre, telefono } });
    res.json(usuario);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al actualizar el usuario' });
  }
});

// Baja / reactivacion de un usuario (offboarding). Al desactivar se
// cierran todas sus sesiones al instante.
router.put('/usuarios/:id/activo', requiereAdmin, async (req, res) => {
  try {
    const activo = req.body?.activo;
    if (typeof activo !== 'boolean') return res.status(400).json({ error: 'Falta "activo" (true/false).' });
    if (!activo && req.params.id === req.usuario!.id) {
      return res.status(400).json({ error: 'No puedes desactivar tu propio usuario.' });
    }
    const usuario = await actualizarUsuario(req.params.id, { activo });
    const sesionesCerradas = activo ? 0 : await revocarSesionesUsuario(req.params.id);
    // Y sus dispositivos de Face ID: si lo reactivan, tendra que activarlos de nuevo.
    const faceIdBorrados = activo ? 0 : await borrarFaceIdDeUsuario(req.params.id);
    await registrarEvento(req, activo ? 'usuario.reactivado' : 'usuario.desactivado', {
      objetivo: req.params.id,
      detalle: { sesionesCerradas, faceIdBorrados },
    });
    res.json(usuario);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al cambiar el estado del usuario' });
  }
});

router.put('/usuarios/:id/permisos', requiereAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    const permisos = await actualizarPermisosUsuario(req.params.id, {
      puedeVerCostos: !!b.puedeVerCostos,
      puedeRegistrarCompras: !!b.puedeRegistrarCompras,
      puedeVerUtilidad: !!b.puedeVerUtilidad,
      puedeVerCarteraGeneral: !!b.puedeVerCarteraGeneral,
      puedeVerGastosTodos: !!b.puedeVerGastosTodos,
      puedeAutorizar: !!b.puedeAutorizar,
      puedeRegistrarPagos: !!b.puedeRegistrarPagos,
    });
    await registrarEvento(req, 'usuario.permisos_cambiados', { objetivo: req.params.id, detalle: b });
    const { pin: _pin, ...usuarioSinPin } = (permisos as any).usuario ?? {};
    res.json({ ...permisos, usuario: usuarioSinPin });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al actualizar permisos' });
  }
});
