// Conexion de WhatsApp (admin) y Chats.
// Se monta en routes/index.ts (despues de pedir sesion, salvo entrada.ts).
import { Router } from 'express';
import multer from 'multer';

import { requiereAdmin } from '../middleware/auth';
import { obtenerEstadoWhatsapp,conectarWhatsapp,conectarConToken,completarConexion,WhatsappNoConfiguradoError,estadoNumero,registrarNumero } from '../services/whatsappConexion.service';
import { listarChats,totalNoLeidos,abrirChat,enviarTexto,enviarArchivo,reaccionar,marcarMensaje,reenviarMensaje,descargarMedia,agregarContacto,renombrarChat,listarPlantillas,crearPlantilla,enviarPlantilla,FueraDeVentanaError,ArchivoNoPermitidoError,TelefonoInvalidoError } from '../services/whatsappChats.service';

// Fotos, videos, audios y documentos que se mandan por WhatsApp desde Chats.
const subidaWhatsapp = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });

export const router = Router();

// ---------- CONEXION DE WHATSAPP (solo administradores) ----------

router.get('/admin/whatsapp', requiereAdmin, async (_req, res) => {
  try {
    res.json(await obtenerEstadoWhatsapp());
  } catch (err) {
    console.error('[whatsapp] estado', err);
    res.status(500).json({ error: 'No se pudo consultar la conexion de WhatsApp.' });
  }
});

router.post('/admin/whatsapp/conectar', requiereAdmin, async (req, res) => {
  const { codigo, wabaId, phoneNumberId } = req.body ?? {};
  const id = (valor: unknown) => (/^\d+$/.test(String(valor ?? '')) ? String(valor) : undefined);
  if (typeof codigo !== 'string' || !codigo) {
    return res.status(400).json({ error: 'Falta el codigo de autorizacion de Meta.' });
  }
  try {
    res.json(await conectarWhatsapp(codigo, id(wabaId), id(phoneNumberId)));
  } catch (err) {
    if (err instanceof WhatsappNoConfiguradoError) return res.status(503).json({ error: err.message });
    console.error('[whatsapp] conectar', err);
    res.status(502).json({ error: (err as Error).message || 'Meta rechazo la conexion.' });
  }
});

router.post('/admin/whatsapp/conectar-token', requiereAdmin, async (req, res) => {
  const { token, wabaId, phoneNumberId } = req.body ?? {};
  const limpio = typeof token === 'string' ? token.trim() : '';
  if (!/^[A-Za-z0-9]{50,}$/.test(limpio)) {
    return res.status(400).json({ error: 'Pega el token completo del usuario del sistema.' });
  }
  const id = (valor: unknown) => (/^\d+$/.test(String(valor ?? '').trim()) ? String(valor).trim() : undefined);
  try {
    res.json(await conectarConToken(limpio, id(wabaId), id(phoneNumberId)));
  } catch (err) {
    if (err instanceof WhatsappNoConfiguradoError) return res.status(503).json({ error: err.message });
    // El mensaje nunca incluye el token: solo rutas de Graph y textos de Meta.
    console.error('[whatsapp] conectar con token', (err as Error).message);
    res.status(502).json({ error: (err as Error).message || 'Meta rechazo la conexion.' });
  }
});

router.get('/admin/whatsapp/numero', requiereAdmin, async (_req, res) => {
  try {
    res.json(await estadoNumero());
  } catch (err) {
    res.status(502).json({ error: (err as Error).message });
  }
});

router.post('/admin/whatsapp/registrar', requiereAdmin, async (req, res) => {
  const pin = String(req.body?.pin ?? '');
  if (!/^\d{6}$/.test(pin)) return res.status(400).json({ error: 'El PIN debe ser de 6 números.' });
  try {
    res.json(await registrarNumero(pin));
  } catch (err) {
    console.error('[whatsapp] registrar numero', (err as Error).message);
    res.status(502).json({ error: (err as Error).message });
  }
});

// ---------- CHATS DE WHATSAPP (numero de los anuncios) ----------

router.get('/whatsapp/chats', async (_req, res) => {
  try {
    res.json(await listarChats());
  } catch (err) {
    console.error('[whatsapp] chats', err);
    res.status(500).json({ error: 'No se pudieron cargar los chats.' });
  }
});

router.post('/whatsapp/contactos', async (req, res) => {
  const telefono = typeof req.body?.telefono === 'string' ? req.body.telefono : '';
  const nombre = typeof req.body?.nombre === 'string' ? req.body.nombre : '';
  try {
    res.json(await agregarContacto(telefono, nombre));
  } catch (err) {
    if (err instanceof TelefonoInvalidoError) return res.status(400).json({ error: err.message });
    console.error('[whatsapp] agregar contacto', err);
    res.status(500).json({ error: 'No se pudo guardar el contacto.' });
  }
});

router.patch('/whatsapp/chats/:id', async (req, res) => {
  const nombre = typeof req.body?.nombre === 'string' ? req.body.nombre : '';
  try {
    const chat = await renombrarChat(req.params.id, nombre);
    if (!chat) return res.status(404).json({ error: 'No existe ese chat.' });
    res.json({ ok: true });
  } catch (err) {
    console.error('[whatsapp] renombrar', err);
    res.status(500).json({ error: 'No se pudo guardar el nombre.' });
  }
});

router.get('/whatsapp/plantillas', async (_req, res) => {
  try {
    res.json(await listarPlantillas());
  } catch (err) {
    console.error('[whatsapp] plantillas', (err as Error).message);
    res.status(502).json({ error: (err as Error).message || 'No se pudieron cargar las plantillas.' });
  }
});

router.post('/whatsapp/plantillas', requiereAdmin, async (req, res) => {
  const { nombre, categoria, cuerpo, ejemplos } = req.body ?? {};
  if (typeof cuerpo !== 'string' || !cuerpo.trim()) return res.status(400).json({ error: 'Escribe el texto de la plantilla.' });
  if (cuerpo.length > 1024) return res.status(400).json({ error: 'El texto es demasiado largo (máximo 1024).' });
  try {
    res.json(
      await crearPlantilla({
        nombre: String(nombre ?? ''),
        categoria: String(categoria ?? ''),
        cuerpo,
        ejemplos: Array.isArray(ejemplos) ? ejemplos.map(String) : [],
      }),
    );
  } catch (err) {
    if (err instanceof TelefonoInvalidoError) return res.status(400).json({ error: err.message });
    console.error('[whatsapp] crear plantilla', (err as Error).message);
    res.status(502).json({ error: (err as Error).message || 'Meta no aceptó la plantilla.' });
  }
});

router.post('/whatsapp/chats/:id/plantilla', async (req, res) => {
  const { nombre, idioma, parametros } = req.body ?? {};
  if (typeof nombre !== 'string' || typeof idioma !== 'string') return res.status(400).json({ error: 'Elige una plantilla.' });
  try {
    const mensaje = await enviarPlantilla(
      req.params.id,
      { nombre, idioma, parametros: Array.isArray(parametros) ? parametros.map(String) : [] },
      { id: req.usuario!.id, nombre: req.usuario!.nombre },
    );
    if (!mensaje) return res.status(404).json({ error: 'No existe ese chat.' });
    res.json(mensaje);
  } catch (err) {
    if (err instanceof TelefonoInvalidoError) return res.status(400).json({ error: err.message });
    console.error('[whatsapp] enviar plantilla', (err as Error).message);
    res.status(502).json({ error: (err as Error).message || 'WhatsApp no aceptó la plantilla.' });
  }
});

router.get('/whatsapp/no-leidos', async (_req, res) => {
  try {
    res.json({ total: await totalNoLeidos() });
  } catch {
    res.json({ total: 0 });
  }
});

router.get('/whatsapp/chats/:id', async (req, res) => {
  try {
    const chat = await abrirChat(req.params.id);
    if (!chat) return res.status(404).json({ error: 'No existe ese chat.' });
    res.json(chat);
  } catch (err) {
    console.error('[whatsapp] abrir chat', err);
    res.status(500).json({ error: 'No se pudo abrir el chat.' });
  }
});

router.post('/whatsapp/chats/:id/mensajes', async (req, res) => {
  const texto = typeof req.body?.texto === 'string' ? req.body.texto.trim() : '';
  if (!texto) return res.status(400).json({ error: 'Escribe el mensaje.' });
  if (texto.length > 4096) return res.status(400).json({ error: 'El mensaje es demasiado largo (máximo 4096 letras).' });
  try {
    const respondeA = typeof req.body?.respondeA === 'string' ? req.body.respondeA : null;
    const mensaje = await enviarTexto(req.params.id, texto, { id: req.usuario!.id, nombre: req.usuario!.nombre }, respondeA);
    if (!mensaje) return res.status(404).json({ error: 'No existe ese chat.' });
    res.json(mensaje);
  } catch (err) {
    if (err instanceof FueraDeVentanaError) return res.status(409).json({ error: err.message, code: 'FUERA_DE_VENTANA' });
    console.error('[whatsapp] enviar', (err as Error).message);
    res.status(502).json({ error: (err as Error).message || 'WhatsApp no aceptó el mensaje.' });
  }
});

router.post('/whatsapp/chats/:id/archivo', (req, res, next) => {
  subidaWhatsapp.single('archivo')(req, res, (err: any) => {
    if (err?.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'El archivo pesa más de 25 MB.' });
    if (err) return next(err);
    next();
  });
}, async (req, res) => {
  const archivo = req.file;
  if (!archivo) return res.status(400).json({ error: 'Falta el archivo.' });
  const texto = typeof req.body?.texto === 'string' ? req.body.texto.slice(0, 1024) : null;
  try {
    const mensaje = await enviarArchivo(
      req.params.id,
      { datos: archivo.buffer, mime: archivo.mimetype || 'application/octet-stream', nombre: archivo.originalname || 'archivo' },
      { id: req.usuario!.id, nombre: req.usuario!.nombre },
      { texto, respondeA: typeof req.body?.respondeA === 'string' ? req.body.respondeA : null, notaDeVoz: req.body?.notaDeVoz === '1' },
    );
    if (!mensaje) return res.status(404).json({ error: 'No existe ese chat.' });
    res.json(mensaje);
  } catch (err) {
    if (err instanceof FueraDeVentanaError) return res.status(409).json({ error: err.message, code: 'FUERA_DE_VENTANA' });
    if (err instanceof ArchivoNoPermitidoError) return res.status(400).json({ error: err.message });
    console.error('[whatsapp] enviar archivo', (err as Error).message);
    res.status(502).json({ error: (err as Error).message || 'WhatsApp no aceptó el archivo.' });
  }
});

router.patch('/whatsapp/chats/:id/mensajes/:mensajeId', async (req, res) => {
  const cuerpo = req.body ?? {};
  const bool = (v: unknown) => (typeof v === 'boolean' ? v : undefined);
  try {
    const mensaje = await marcarMensaje(
      req.params.id,
      req.params.mensajeId,
      { fijado: bool(cuerpo.fijado), destacado: bool(cuerpo.destacado), eliminado: cuerpo.eliminado === true },
      { id: req.usuario!.id, nombre: req.usuario!.nombre },
    );
    if (!mensaje) return res.status(404).json({ error: 'No se encontró el mensaje.' });
    res.json({ ok: true });
  } catch (err) {
    console.error('[whatsapp] marcar mensaje', err);
    res.status(500).json({ error: 'No se pudo guardar el cambio.' });
  }
});

router.post('/whatsapp/chats/:id/mensajes/:mensajeId/reenviar', async (req, res) => {
  const destino = typeof req.body?.destinoChatId === 'string' ? req.body.destinoChatId : '';
  if (!destino) return res.status(400).json({ error: 'Elige a qué chat reenviarlo.' });
  try {
    const mensaje = await reenviarMensaje(req.params.id, req.params.mensajeId, destino, { id: req.usuario!.id, nombre: req.usuario!.nombre });
    if (!mensaje) return res.status(404).json({ error: 'No se encontró el mensaje o el chat.' });
    res.json({ ok: true });
  } catch (err) {
    if (err instanceof FueraDeVentanaError) return res.status(409).json({ error: err.message, code: 'FUERA_DE_VENTANA' });
    if (err instanceof ArchivoNoPermitidoError) return res.status(400).json({ error: err.message });
    console.error('[whatsapp] reenviar', (err as Error).message);
    res.status(502).json({ error: (err as Error).message || 'WhatsApp no aceptó el reenvío.' });
  }
});

router.post('/whatsapp/chats/:id/mensajes/:mensajeId/reaccion', async (req, res) => {
  const emoji = typeof req.body?.emoji === 'string' ? req.body.emoji.slice(0, 16) : '';
  try {
    const mensaje = await reaccionar(req.params.id, req.params.mensajeId, emoji);
    if (!mensaje) return res.status(404).json({ error: 'No se encontró el mensaje.' });
    res.json({ ok: true });
  } catch (err) {
    if (err instanceof FueraDeVentanaError) return res.status(409).json({ error: err.message, code: 'FUERA_DE_VENTANA' });
    console.error('[whatsapp] reaccion', (err as Error).message);
    res.status(502).json({ error: (err as Error).message || 'WhatsApp no aceptó la reacción.' });
  }
});

router.get('/whatsapp/media/:mediaId', async (req, res) => {
  if (!/^\d+$/.test(req.params.mediaId)) return res.status(400).json({ error: 'Archivo no válido.' });
  try {
    const archivo = await descargarMedia(req.params.mediaId);
    if (!archivo) return res.status(404).json({ error: 'No se encontró el archivo.' });
    res.setHeader('Content-Type', archivo.mime);
    res.send(archivo.datos);
  } catch (err) {
    console.error('[whatsapp] media', (err as Error).message);
    res.status(502).json({ error: 'No se pudo descargar el archivo.' });
  }
});

router.post('/admin/whatsapp/completar', requiereAdmin, async (_req, res) => {
  try {
    const estado = await completarConexion();
    if (!estado) return res.status(404).json({ error: 'Todavia no hay un numero conectado.' });
    res.json(estado);
  } catch (err) {
    console.error('[whatsapp] completar', err);
    res.status(502).json({ error: (err as Error).message });
  }
});
