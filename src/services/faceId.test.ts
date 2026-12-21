import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import express from 'express';
import bcrypt from 'bcrypt';
import { createHash, createPrivateKey, createSign, generateKeyPairSync, randomBytes, type KeyObject } from 'crypto';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import { _vaciarRetos } from './retosFaceId';

// Base de datos en memoria: solo lo que Face ID, el login y la baja/cambio de
// PIN tocan. La verificacion de WebAuthn es la de verdad (sin simular la libreria).
const db = vi.hoisted(() => ({
  usuarios: [] as any[],
  credenciales: [] as any[],
  sesiones: [] as any[],
  bitacora: [] as any[],
}));

vi.mock('../prisma', () => {
  const coincide = (fila: any, where: any) =>
    Object.entries(where ?? {}).every(([k, v]) => fila[k] === v);
  const prisma = {
    usuario: {
      findUnique: async ({ where }: any) => db.usuarios.find((u) => coincide(u, where)) ?? null,
      update: async ({ where, data }: any) => {
        const u = db.usuarios.find((x) => coincide(x, where));
        Object.assign(u, data);
        return u;
      },
    },
    credencialFaceId: {
      findUnique: async ({ where, include }: any) => {
        const c = db.credenciales.find((x) => coincide(x, where));
        if (!c) return null;
        return include?.usuario ? { ...c, usuario: db.usuarios.find((u) => u.id === c.usuarioId) } : c;
      },
      findMany: async ({ where }: any) => db.credenciales.filter((c) => coincide(c, where)),
      create: async ({ data }: any) => {
        if (db.credenciales.some((c) => c.credencialId === data.credencialId)) throw Object.assign(new Error('unique'), { code: 'P2002' });
        const fila = { id: `c${db.credenciales.length + 1}-${randomBytes(3).toString('hex')}`, creadaEn: new Date(), ultimoUsoEn: null, ...data };
        db.credenciales.push(fila);
        return fila;
      },
      update: async ({ where, data }: any) => {
        const c = db.credenciales.find((x) => coincide(x, where));
        Object.assign(c, data);
        return c;
      },
      deleteMany: async ({ where }: any) => {
        const borrar = db.credenciales.filter((c) => coincide(c, where));
        db.credenciales = db.credenciales.filter((c) => !borrar.includes(c));
        return { count: borrar.length };
      },
    },
    sesion: {
      create: async ({ data }: any) => {
        db.sesiones.push(data);
        return data;
      },
      deleteMany: async ({ where }: any) => {
        const antes = db.sesiones.length;
        db.sesiones = db.sesiones.filter((s) => s.usuarioId !== where.usuarioId);
        return { count: antes - db.sesiones.length };
      },
    },
    bitacoraSeguridad: {
      create: async ({ data }: any) => {
        db.bitacora.push(data);
        return data;
      },
    },
  };
  return { prisma };
});

// ---------- Autenticador de software ----------

const ORIGEN = 'https://ventas.mrcarnes.com';
const RP_ID = 'ventas.mrcarnes.com';
const b64u = (b: Buffer) => b.toString('base64url');
const sha256 = (b: Buffer | string) => createHash('sha256').update(b).digest();

// CBOR minimo: enteros, bytes, texto y mapas, lo justo para una llave COSE y una attestation 'none'.
function cabeza(tipo: number, n: number): Buffer {
  if (n < 24) return Buffer.from([(tipo << 5) | n]);
  if (n < 256) return Buffer.from([(tipo << 5) | 24, n]);
  return Buffer.from([(tipo << 5) | 25, n >> 8, n & 255]);
}
type Cbor = number | Buffer | string | Map<Cbor, Cbor>;
function cbor(x: Cbor): Buffer {
  if (typeof x === 'number') return x >= 0 ? cabeza(0, x) : cabeza(1, -1 - x);
  if (typeof x === 'string') return Buffer.concat([cabeza(3, Buffer.byteLength(x)), Buffer.from(x)]);
  if (Buffer.isBuffer(x)) return Buffer.concat([cabeza(2, x.length), x]);
  return Buffer.concat([cabeza(5, x.size), ...[...x].flatMap(([k, v]) => [cbor(k), cbor(v)])]);
}

const UP = 0x01;
const UV = 0x04;
const AT = 0x40;

class Autenticador {
  privada: KeyObject;
  publicaCose: Buffer;
  credId = randomBytes(32);
  contador = 0;

  constructor() {
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    this.privada = createPrivateKey(privateKey.export({ type: 'pkcs8', format: 'pem' }));
    const jwk = publicKey.export({ format: 'jwk' });
    this.publicaCose = cbor(
      new Map<Cbor, Cbor>([
        [1, 2], [3, -7], [-1, 1],
        [-2, Buffer.from(jwk.x!, 'base64url')],
        [-3, Buffer.from(jwk.y!, 'base64url')],
      ])
    );
  }

  /** Respuesta de navigator.credentials.create() con attestation 'none'. */
  registrar(o: { challenge: string; origen?: string; rpID?: string; flags?: number }) {
    const flags = o.flags ?? UP | UV | AT;
    const idLen = Buffer.alloc(2);
    idLen.writeUInt16BE(this.credId.length);
    const authData = Buffer.concat([
      sha256(o.rpID ?? RP_ID), Buffer.from([flags]), Buffer.alloc(4), Buffer.alloc(16), idLen, this.credId, this.publicaCose,
    ]);
    const clientDataJSON = Buffer.from(JSON.stringify({ type: 'webauthn.create', challenge: o.challenge, origin: o.origen ?? ORIGEN, crossOrigin: false }));
    const attestationObject = cbor(new Map<Cbor, Cbor>([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData]]));
    return {
      id: b64u(this.credId), rawId: b64u(this.credId), type: 'public-key', clientExtensionResults: {},
      response: { clientDataJSON: b64u(clientDataJSON), attestationObject: b64u(attestationObject), transports: ['internal'] },
    };
  }

  /** Respuesta de navigator.credentials.get(). */
  firmar(o: { challenge: string; origen?: string; rpID?: string; flags?: number; userHandle?: string; credId?: Buffer }) {
    const flags = o.flags ?? UP | UV;
    const contador = Buffer.alloc(4);
    contador.writeUInt32BE(++this.contador);
    const authData = Buffer.concat([sha256(o.rpID ?? RP_ID), Buffer.from([flags]), contador]);
    const clientDataJSON = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: o.challenge, origin: o.origen ?? ORIGEN, crossOrigin: false }));
    const firma = createSign('sha256').update(Buffer.concat([authData, sha256(clientDataJSON)])).sign(this.privada);
    const id = b64u(o.credId ?? this.credId);
    return {
      id, rawId: id, type: 'public-key', clientExtensionResults: {},
      response: {
        clientDataJSON: b64u(clientDataJSON), authenticatorData: b64u(authData), signature: b64u(firma),
        ...(o.userHandle ? { userHandle: o.userHandle } : {}),
      },
    };
  }
}

// ---------- Servidor de prueba con las rutas de verdad ----------

let server: Server;
let base: string;

beforeAll(async () => {
  process.env.ALLOWED_ORIGINS = `${ORIGEN},http://localhost:5173`;
  const { router: entrada } = await import('../routes/entrada');
  const { router: faceId } = await import('../routes/faceId');
  const { router: usuarios } = await import('../routes/usuarios');
  const app = express();
  app.use(express.json());
  app.use(entrada);
  // Sesion fingida: quien pregunta se elige con el header x-usuario (como requireAuth, pero sin base).
  app.use((req, res, next) => {
    const u = db.usuarios.find((x) => x.id === req.get('x-usuario'));
    if (!u) return res.status(401).json({ error: 'No autenticado' });
    req.usuario = { id: u.id, nombre: u.nombre, telefono: u.telefono, rolBase: u.rolBase, permisos: null };
    next();
  });
  app.use(faceId, usuarios);
  server = await new Promise((ok) => {
    const s = app.listen(0, () => ok(s));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.close();
});

beforeEach(async () => {
  _vaciarRetos();
  const pin = await bcrypt.hash('1234', 4);
  db.credenciales = [];
  db.sesiones = [];
  db.bitacora = [];
  db.usuarios = [
    { id: 'u1', nombre: 'Ana', telefono: '6671110001', pin, rolBase: 'vendedor', activo: true, permisos: null },
    { id: 'u2', nombre: 'Beto', telefono: '6671110002', pin, rolBase: 'vendedor', activo: true, permisos: null },
    { id: 'u3', nombre: 'Cata', telefono: '6671110003', pin, rolBase: 'vendedor', activo: true, permisos: null },
    { id: 'adm', nombre: 'Dueno', telefono: '6671110009', pin, rolBase: 'administrador', activo: true, permisos: null },
  ];
});

async function pedir(metodo: string, ruta: string, o: { usuario?: string; origen?: string | null; cuerpo?: unknown } = {}) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (o.usuario) headers['x-usuario'] = o.usuario;
  const origen = o.origen === undefined ? ORIGEN : o.origen;
  if (origen) headers.origin = origen;
  const res = await fetch(base + ruta, {
    method: metodo,
    headers,
    body: o.cuerpo === undefined ? undefined : JSON.stringify(o.cuerpo),
  });
  const texto = await res.text();
  return { status: res.status, json: texto ? JSON.parse(texto) : null, texto };
}

/** Activa Face ID completo (PIN, opciones, registro) para un usuario. */
async function activar(usuario: string, aut: Autenticador, extra: { dispositivo?: string } = {}) {
  const op = await pedir('POST', '/auth/faceid/activar/opciones', { usuario, cuerpo: { pin: '1234' } });
  expect(op.status).toBe(200);
  const res = await pedir('POST', '/auth/faceid/activar', {
    usuario,
    cuerpo: { respuesta: aut.registrar({ challenge: op.json.challenge }), ...extra },
  });
  return { op, res };
}

async function entrar(aut: Autenticador, o: Parameters<Autenticador['firmar']>[0] extends infer T ? Partial<T> : never = {}) {
  const op = await pedir('POST', '/auth/faceid/entrar/opciones', { cuerpo: {} });
  expect(op.status).toBe(200);
  return pedir('POST', '/auth/faceid/entrar', { cuerpo: { respuesta: aut.firmar({ challenge: op.json.challenge, ...o }) } });
}

describe('Face ID: activar y entrar', () => {
  it('activa con PIN y despues entra, con la misma forma que el login', async () => {
    const aut = new Autenticador();
    const { op, res } = await activar('u1', aut, { dispositivo: '  iPhone de Ana  ' });
    expect(op.json.rp).toEqual({ name: 'Mr Carnes', id: RP_ID });
    expect(op.json.user.name).toBe('6671110001');
    expect(op.json.user.displayName).toBe('Ana');
    expect(op.json.authenticatorSelection).toMatchObject({ residentKey: 'required', userVerification: 'required', authenticatorAttachment: 'platform' });
    expect(res.status).toBe(201);
    expect(Object.keys(res.json).sort()).toEqual(['creadaEn', 'dispositivo', 'id', 'ultimoUsoEn']);
    expect(res.json.dispositivo).toBe('iPhone de Ana');
    // Solo se guarda la llave publica, atada al dominio donde se registro.
    expect(db.credenciales[0]).toMatchObject({ usuarioId: 'u1', dominio: RP_ID, dispositivo: 'iPhone de Ana' });

    const lista = await pedir('GET', '/auth/faceid', { usuario: 'u1' });
    expect(lista.json).toHaveLength(1);
    expect((await pedir('GET', '/auth/faceid', { usuario: 'u2' })).json).toEqual([]);

    const op2 = await pedir('POST', '/auth/faceid/entrar/opciones', { cuerpo: {} });
    expect(op2.json.allowCredentials ?? []).toEqual([]);
    expect(op2.json.userVerification).toBe('required');

    const ok = await entrar(aut, { userHandle: b64u(Buffer.from('u1')) });
    expect(ok.status).toBe(200);
    expect(typeof ok.json.token).toBe('string');
    expect(Object.keys(ok.json).sort()).toEqual(['token', 'usuario', 'zonaHoraria']);
    expect(Object.keys(ok.json.usuario).sort()).toEqual(['id', 'nombre', 'permisos', 'rolBase', 'telefono']);
    expect(ok.json.usuario).toMatchObject({ id: 'u1', nombre: 'Ana', telefono: '6671110001', rolBase: 'vendedor' });
    expect(ok.texto).not.toContain('pin');
    // La sesion queda guardada con el hash del token, como en el login con PIN.
    expect(db.sesiones).toHaveLength(1);
    expect(db.sesiones[0].token).toBe(sha256(ok.json.token).toString('hex'));
    expect(db.credenciales[0].contador).toBe(1n);
    expect(db.credenciales[0].ultimoUsoEn).toBeInstanceOf(Date);
    expect(db.bitacora.at(-1)).toMatchObject({ evento: 'login', resultado: 'ok', usuarioId: 'u1', detalle: { metodo: 'faceid' } });
  });

  it('PIN malo: 403 (nunca 401) y se bloquea tras varios fallos', async () => {
    for (let i = 0; i < 5; i++) {
      const r = await pedir('POST', '/auth/faceid/activar/opciones', { usuario: 'u3', cuerpo: { pin: '0000' } });
      expect(r.status).toBe(403);
      expect(r.json).toEqual({ error: 'PIN incorrecto.', code: 'PIN_INCORRECTO' });
    }
    const bloqueado = await pedir('POST', '/auth/faceid/activar/opciones', { usuario: 'u3', cuerpo: { pin: '1234' } });
    expect(bloqueado.status).toBe(429);
    expect(bloqueado.json.code).toBe('LOGIN_BLOQUEADO');
  });

  it('un reto reutilizado se rechaza', async () => {
    const aut = new Autenticador();
    await activar('u1', aut);
    const op = await pedir('POST', '/auth/faceid/entrar/opciones', { cuerpo: {} });
    const respuesta = aut.firmar({ challenge: op.json.challenge });
    expect((await pedir('POST', '/auth/faceid/entrar', { cuerpo: { respuesta } })).status).toBe(200);
    const otra = await pedir('POST', '/auth/faceid/entrar', { cuerpo: { respuesta } });
    expect(otra.status).toBe(400);
    expect(otra.json.code).toBe('FACEID_RETO_VENCIDO');
    expect(db.sesiones).toHaveLength(1);
  });

  it('el reto de activar de un usuario no sirve a otro', async () => {
    const aut = new Autenticador();
    const op = await pedir('POST', '/auth/faceid/activar/opciones', { usuario: 'u1', cuerpo: { pin: '1234' } });
    const respuesta = aut.registrar({ challenge: op.json.challenge });
    const robado = await pedir('POST', '/auth/faceid/activar', { usuario: 'u2', cuerpo: { respuesta } });
    expect(robado.status).toBe(400);
    expect(robado.json.code).toBe('FACEID_RETO_VENCIDO');
    expect(db.credenciales).toHaveLength(0);
    // Y el reto se quemo: ya ni su dueno lo puede usar.
    const dueno = await pedir('POST', '/auth/faceid/activar', { usuario: 'u1', cuerpo: { respuesta } });
    expect(dueno.status).toBe(400);
  });

  it('un reto de entrar no sirve para activar', async () => {
    const aut = new Autenticador();
    const op = await pedir('POST', '/auth/faceid/entrar/opciones', { cuerpo: {} });
    const r = await pedir('POST', '/auth/faceid/activar', { usuario: 'u1', cuerpo: { respuesta: aut.registrar({ challenge: op.json.challenge }) } });
    expect(r.status).toBe(400);
    expect(db.credenciales).toHaveLength(0);
  });

  it('origen no permitido se rechaza', async () => {
    const malo = await pedir('POST', '/auth/faceid/entrar/opciones', { origen: 'https://malo.example.com', cuerpo: {} });
    expect(malo.status).toBe(400);
    expect(malo.json.error).toBe('Origen no permitido.');
    const sin = await pedir('POST', '/auth/faceid/entrar/opciones', { origen: null, cuerpo: {} });
    expect(sin.status).toBe(400);
    const activarMalo = await pedir('POST', '/auth/faceid/activar/opciones', { usuario: 'u1', origen: 'https://malo.example.com', cuerpo: { pin: '1234' } });
    expect(activarMalo.status).toBe(400);

    // Un reto pedido en un origen no vale en otro, aunque los dos sean permitidos.
    const aut = new Autenticador();
    await activar('u1', aut);
    const op = await pedir('POST', '/auth/faceid/entrar/opciones', { cuerpo: {} });
    const r = await pedir('POST', '/auth/faceid/entrar', {
      origen: 'http://localhost:5173',
      cuerpo: { respuesta: aut.firmar({ challenge: op.json.challenge, origen: 'http://localhost:5173' }) },
    });
    expect(r.status).not.toBe(200);
    expect(db.sesiones).toHaveLength(0);

    // Origen del header permitido pero firmado para otro sitio (phishing): no entra.
    const op2 = await pedir('POST', '/auth/faceid/entrar/opciones', { cuerpo: {} });
    const phishing = await pedir('POST', '/auth/faceid/entrar', {
      cuerpo: { respuesta: aut.firmar({ challenge: op2.json.challenge, origen: 'https://malo.example.com' }) },
    });
    expect(phishing.status).toBe(401);
    expect(phishing.json.code).toBe('FACEID_INVALIDO');
  });

  it('sin verificacion de usuario (UV apagado) se rechaza, al activar y al entrar', async () => {
    const aut = new Autenticador();
    const op = await pedir('POST', '/auth/faceid/activar/opciones', { usuario: 'u1', cuerpo: { pin: '1234' } });
    const sinUv = await pedir('POST', '/auth/faceid/activar', { usuario: 'u1', cuerpo: { respuesta: aut.registrar({ challenge: op.json.challenge, flags: UP | AT }) } });
    expect(sinUv.status).toBe(400);
    expect(sinUv.json).toEqual({ error: 'No se pudo verificar Face ID.', code: 'FACEID_INVALIDO' });
    expect(db.credenciales).toHaveLength(0);

    await activar('u1', aut);
    const r = await entrar(aut, { flags: UP });
    expect(r.status).toBe(401);
    expect(r.json).toEqual({ error: 'No se pudo verificar Face ID.', code: 'FACEID_INVALIDO' });
    expect(db.sesiones).toHaveLength(0);
    expect(db.bitacora.at(-1)).toMatchObject({ evento: 'login', resultado: 'fallo', detalle: { metodo: 'faceid' } });
  });

  it('una firma de otra llave se rechaza', async () => {
    const dueno = new Autenticador();
    const impostor = new Autenticador();
    await activar('u1', dueno);
    const r = await entrar(impostor, { credId: dueno.credId });
    expect(r.status).toBe(401);
    expect(r.json.code).toBe('FACEID_INVALIDO');
    expect(db.sesiones).toHaveLength(0);
  });

  it('un usuario inactivo no entra', async () => {
    const aut = new Autenticador();
    await activar('u1', aut);
    db.usuarios[0].activo = false;
    const r = await entrar(aut);
    expect(r.status).toBe(401);
    expect(r.json).toEqual({
      error: 'Face ID ya no está activo para este dispositivo. Entra con tu PIN y actívalo de nuevo.',
      code: 'FACEID_NO_ACTIVO',
    });
  });

  it('una credencial borrada da FACEID_NO_ACTIVO', async () => {
    const aut = new Autenticador();
    const { res } = await activar('u1', aut);
    expect((await pedir('DELETE', `/auth/faceid/${res.json.id}`, { usuario: 'u1' })).status).toBe(204);
    const r = await entrar(aut);
    expect(r.status).toBe(401);
    expect(r.json.code).toBe('FACEID_NO_ACTIVO');
    expect(db.bitacora.some((b) => b.evento === 'faceid.eliminado')).toBe(true);
  });

  it('no se puede activar dos veces la misma credencial (409)', async () => {
    const aut = new Autenticador();
    await activar('u1', aut);
    // excludeCredentials ya la excluye en el telefono; aqui se fuerza el servidor.
    const { res } = await activar('u2', aut);
    expect(res.status).toBe(409);
  });
});

describe('Face ID: gestion', () => {
  it('no se puede borrar la credencial de otro', async () => {
    const aut = new Autenticador();
    const { res } = await activar('u1', aut);
    const intento = await pedir('DELETE', `/auth/faceid/${res.json.id}`, { usuario: 'u2' });
    expect(intento.status).toBe(404);
    expect(db.credenciales).toHaveLength(1);
    expect((await pedir('DELETE', `/auth/faceid/${res.json.id}`, { usuario: 'u1' })).status).toBe(204);
    expect(db.credenciales).toHaveLength(0);
  });

  it('cambiar el PIN borra todas las credenciales de ese usuario (y solo las suyas)', async () => {
    await activar('u1', new Autenticador());
    await activar('u1', new Autenticador());
    await activar('u2', new Autenticador());
    const r = await pedir('PUT', '/usuarios/u1/pin', { usuario: 'u1', cuerpo: { pin: '5678' } });
    expect(r.status).toBe(200);
    expect(db.credenciales.map((c) => c.usuarioId)).toEqual(['u2']);
    expect(db.bitacora.at(-1)).toMatchObject({ evento: 'usuario.pin_cambiado', detalle: { faceIdBorrados: 2 } });
  });

  it('dar de baja a un usuario borra sus credenciales', async () => {
    const aut = new Autenticador();
    await activar('u1', aut);
    const r = await pedir('PUT', '/usuarios/u1/activo', { usuario: 'adm', cuerpo: { activo: false } });
    expect(r.status).toBe(200);
    expect(db.credenciales).toHaveLength(0);
    expect(db.bitacora.at(-1)).toMatchObject({ evento: 'usuario.desactivado', detalle: { faceIdBorrados: 1 } });
  });
});

describe('Face ID: entrada basura da 400, no 500', () => {
  it('entrar', async () => {
    for (const cuerpo of [{}, { respuesta: 'x' }, { respuesta: [] }, { respuesta: { id: 5 } }, { respuesta: { id: 'a', rawId: 'a', type: 'public-key', response: {} } }]) {
      const r = await pedir('POST', '/auth/faceid/entrar', { cuerpo });
      expect(r.status).toBe(400);
    }
    const sinCuerpo = await pedir('POST', '/auth/faceid/entrar', {});
    expect(sinCuerpo.status).toBe(400);
  });

  it('entrar con texto que no es una firma real da 401 controlado, no 500', async () => {
    await activar('u1', new Autenticador());
    const aut = new Autenticador();
    const op = await pedir('POST', '/auth/faceid/entrar/opciones', { cuerpo: {} });
    const respuesta = aut.firmar({ challenge: op.json.challenge });
    const id = db.credenciales[0].credencialId;
    const r = await pedir('POST', '/auth/faceid/entrar', {
      cuerpo: { respuesta: { ...respuesta, id, rawId: id, response: { clientDataJSON: '%%%', authenticatorData: '!!', signature: '??' } } },
    });
    expect(r.status).toBe(401);
    expect(r.json.code).toBe('FACEID_INVALIDO');
  });

  it('activar', async () => {
    for (const cuerpo of [{}, { respuesta: 'x' }, { respuesta: { id: 'a' } }, { respuesta: { id: 'a', rawId: 'a', type: 'public-key', response: { clientDataJSON: 'a', attestationObject: 'a', transports: 5 } } }]) {
      const r = await pedir('POST', '/auth/faceid/activar', { usuario: 'u1', cuerpo });
      expect(r.status).toBe(400);
    }
    const aut = new Autenticador();
    const op = await pedir('POST', '/auth/faceid/activar/opciones', { usuario: 'u1', cuerpo: { pin: '1234' } });
    const malDispositivo = await pedir('POST', '/auth/faceid/activar', {
      usuario: 'u1',
      cuerpo: { respuesta: aut.registrar({ challenge: op.json.challenge }), dispositivo: { x: 1 } },
    });
    expect(malDispositivo.status).toBe(400);
  });

  it('opciones de activar sin PIN o con PIN que no es texto', async () => {
    for (const cuerpo of [{}, { pin: 1234 }, { pin: '' }, { pin: { a: 1 } }]) {
      const r = await pedir('POST', '/auth/faceid/activar/opciones', { usuario: 'u1', cuerpo });
      expect(r.status).toBe(400);
    }
  });

  it('el dispositivo se recorta a 60 caracteres y por defecto es "Dispositivo"', async () => {
    const { res } = await activar('u1', new Autenticador(), { dispositivo: 'x'.repeat(100) });
    expect(res.json.dispositivo).toHaveLength(60);
    const { res: res2 } = await activar('u1', new Autenticador());
    expect(res2.json.dispositivo).toBe('Dispositivo');
  });
});
