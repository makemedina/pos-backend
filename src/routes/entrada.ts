// Entrar (unica ruta publica: no pide sesion).
// Se monta en routes/index.ts (despues de pedir sesion, salvo entrada.ts).
import { Router } from 'express';
import { ZONA_HORARIA } from '../utils/fecha';
import {
  loginUsuario,LoginBloqueadoError
} from '../services/auth.service';
import { registrarEvento } from '../services/bitacora.service';
import { ipBloqueada,registrarFalloIp } from '../services/loginLimiter';

export const router = Router();

// ---------- AUTENTICACION (unica ruta publica) ----------

router.post('/auth/login', async (req, res) => {
  const { telefono, pin } = req.body || {};
  const identificador = typeof telefono === 'string' ? telefono.slice(0, 100) : null;
  if (ipBloqueada(req.ip)) {
    await registrarEvento(req, 'login', { resultado: 'bloqueado', detalle: { identificador, motivo: 'ip' } });
    return res.status(429).json({ error: 'Demasiados intentos desde esta red. Espera unos minutos.', code: 'LOGIN_BLOQUEADO' });
  }
  try {
    const resultado = await loginUsuario(telefono, pin);
    await registrarEvento(req, 'login', { usuarioId: resultado.usuario.id });
    // zonaHoraria: el frontend la usa para mostrar fechas en la hora de la
    // sucursal y no en la del dispositivo (un dueño con la Mac en hora del
    // Pacifico veria los gastos de Culiacan un dia antes).
    res.json({ ...resultado, zonaHoraria: ZONA_HORARIA });
  } catch (err) {
    registrarFalloIp(req.ip);
    if (err instanceof LoginBloqueadoError) {
      await registrarEvento(req, 'login', { resultado: 'bloqueado', detalle: { identificador } });
      return res.status(429).json({ error: err.message, code: 'LOGIN_BLOQUEADO' });
    }
    await registrarEvento(req, 'login', { resultado: 'fallo', detalle: { identificador } });
    if ((err as Error).message !== 'Credenciales invalidas') console.error(err);
    res.status(401).json({ error: 'Credenciales invalidas' });
  }
});
