// Entrar (unica ruta publica: no pide sesion).
// Se monta en routes/index.ts (despues de pedir sesion, salvo entrada.ts).
import { Router } from 'express';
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
    res.json(resultado);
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
