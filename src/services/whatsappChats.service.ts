import { prisma } from '../prisma';
import { conexionParaChats, graph } from './whatsappConexion.service';
import { normalizarTelefono } from './metaCapi.service';
import { enviarPush } from './push.service';

// Chats del numero de WhatsApp dado de alta en la API (el de los anuncios
// de "clic a WhatsApp"). Ese numero no funciona en la app del celular: los
// mensajes llegan por el webhook y se contestan desde la pantalla Chats.
//
// Reglas de Meta: se puede escribir libre hasta 24 h despues del ultimo
// mensaje del cliente. Pasado eso solo con plantillas aprobadas (no las
// manejamos todavia).

const VENTANA_MS = 24 * 60 * 60 * 1000;

export class FueraDeVentanaError extends Error {
  constructor() {
    super('Pasaron más de 24 horas desde el último mensaje del cliente. WhatsApp no deja escribirle hasta que él vuelva a escribir.');
  }
}

// ---------- webhook ----------

const ORDEN_ESTADO: Record<string, number> = { sent: 1, delivered: 2, read: 3 };

/** Texto, media y tipo de un mensaje entrante, para guardarlo y mostrarlo. */
function contenido(m: any): { tipo: string; texto: string | null; mediaId?: string; mediaMime?: string; nombreArchivo?: string } {
  const tipo = String(m?.type ?? 'unknown');
  const media = m?.[tipo];
  switch (tipo) {
    case 'text':
      return { tipo, texto: m.text?.body ?? '' };
    case 'image':
    case 'video':
    case 'audio':
    case 'document':
    case 'sticker':
      return {
        tipo,
        texto: media?.caption ?? null,
        mediaId: media?.id,
        mediaMime: media?.mime_type,
        nombreArchivo: media?.filename,
      };
    case 'location': {
      const l = m.location ?? {};
      const lugar = [l.name, l.address].filter(Boolean).join(', ');
      return { tipo, texto: `📍 ${lugar ? lugar + ' — ' : ''}https://maps.google.com/?q=${l.latitude},${l.longitude}` };
    }
    case 'contacts':
      return {
        tipo,
        texto: (m.contacts ?? [])
          .map((c: any) => `👤 ${c.name?.formatted_name ?? ''} ${(c.phones ?? []).map((p: any) => p.phone).join(' ')}`.trim())
          .join('\n'),
      };
    case 'button':
      return { tipo, texto: m.button?.text ?? '' };
    case 'interactive':
      return { tipo, texto: m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? '' };
    case 'reaction':
      return { tipo, texto: m.reaction?.emoji ? `Reaccionó ${m.reaction.emoji}` : 'Quitó su reacción' };
    default:
      return { tipo, texto: 'Mensaje que el sistema todavía no sabe mostrar. Revísalo en el celular del cliente si hace falta.' };
  }
}

function resumen(tipo: string, texto: string | null): string {
  const etiquetas: Record<string, string> = {
    image: '📷 Foto',
    video: '🎥 Video',
    audio: '🎤 Audio',
    document: '📄 Documento',
    sticker: 'Sticker',
  };
  const base = etiquetas[tipo];
  if (base) return texto ? `${base}: ${texto}` : base;
  return (texto ?? '').slice(0, 200);
}

/** Usuarios que reciben el aviso de un chat nuevo: los que tienen notificaciones activas. */
async function avisarChatNuevo(nombre: string, texto: string, chatId: string) {
  const suscritos = await prisma.pushSubscription.findMany({ select: { usuarioId: true }, distinct: ['usuarioId'] });
  await Promise.all(
    suscritos.map((s) =>
      enviarPush(s.usuarioId, { title: `WhatsApp: ${nombre}`, body: texto.slice(0, 120), tag: `chat-${chatId}`, url: '/' }),
    ),
  );
}

/**
 * Guarda lo que trae un webhook para el numero de la API: mensajes nuevos
 * de clientes y cambios de estado (entregado, leido, fallo) de los que
 * mandamos. Lo de otros numeros de la cuenta se ignora.
 */
export async function procesarWebhookChats(cuerpo: any) {
  const conexion = await conexionParaChats();
  if (!conexion) return;

  for (const entrada of cuerpo?.entry ?? []) {
    for (const cambio of entrada?.changes ?? []) {
      const valor = cambio?.value;
      if (cambio?.field !== 'messages' || valor?.metadata?.phone_number_id !== conexion.phoneNumberId) continue;

      const nombres = new Map<string, string>();
      for (const c of valor.contacts ?? []) {
        if (c?.wa_id && c?.profile?.name) nombres.set(String(c.wa_id), String(c.profile.name));
      }

      for (const m of valor.messages ?? []) {
        if (!m?.id || !m?.from) continue;

        // Una reaccion no es un mensaje nuevo: se pega al mensaje que reacciono.
        if (m.type === 'reaction') {
          const objetivo = m.reaction?.message_id;
          if (objetivo) {
            await prisma.mensajeChatWhatsapp.updateMany({
              where: { waId: String(objetivo) },
              data: { reaccionCliente: m.reaction?.emoji || null },
            });
          }
          continue;
        }
        const yaExiste = await prisma.mensajeChatWhatsapp.findUnique({ where: { waId: m.id }, select: { id: true } });
        if (yaExiste) continue;

        const telefono = String(m.from);
        const segundos = Number(m.timestamp);
        const fecha = Number.isFinite(segundos) && segundos > 0 ? new Date(segundos * 1000) : new Date();
        const c = contenido(m);
        const nombre = nombres.get(telefono) ?? null;
        const anuncio = m.referral ? (m.referral.headline || m.referral.body || 'Anuncio') : null;

        const previo = await prisma.chatWhatsapp.findUnique({ where: { telefono }, select: { noLeidos: true } });
        const chat = await prisma.chatWhatsapp.upsert({
          where: { telefono },
          create: {
            telefono,
            nombre,
            ultimoMensajeEn: fecha,
            ultimoEntranteEn: fecha,
            ultimoTexto: resumen(c.tipo, c.texto),
            noLeidos: 1,
            anuncio,
          },
          update: {
            ...(nombre ? { nombre } : {}),
            ...(anuncio ? { anuncio } : {}),
            ultimoMensajeEn: fecha,
            ultimoEntranteEn: fecha,
            ultimoTexto: resumen(c.tipo, c.texto),
            noLeidos: { increment: 1 },
          },
        });
        await prisma.mensajeChatWhatsapp.create({
          data: {
            chatId: chat.id,
            waId: m.id,
            entrante: true,
            tipo: c.tipo,
            texto: anuncio ? `${c.texto ?? ''}${c.texto ? '\n' : ''}(desde el anuncio: ${anuncio})` : c.texto,
            mediaId: c.mediaId ?? null,
            mediaMime: c.mediaMime ?? null,
            nombreArchivo: c.nombreArchivo ?? null,
            contextoWaId: m.context?.id ? String(m.context.id) : null,
            enviadoEn: fecha,
          },
        });

        // Un aviso por chat sin leer, no uno por mensaje.
        if (!previo || previo.noLeidos === 0) {
          avisarChatNuevo(chat.nombre ?? telefono, resumen(c.tipo, c.texto), chat.id).catch((err) =>
            console.error('[whatsapp] aviso push', err?.message ?? err),
          );
        }
      }

      for (const s of valor.statuses ?? []) {
        if (!s?.id || !s?.status) continue;
        const mensaje = await prisma.mensajeChatWhatsapp.findUnique({ where: { waId: s.id }, select: { id: true, estado: true } });
        if (!mensaje) continue;
        if (s.status === 'failed') {
          const e = s.errors?.[0];
          await prisma.mensajeChatWhatsapp.update({
            where: { id: mensaje.id },
            data: { estado: 'failed', error: e ? `${e.title ?? ''} ${e.error_data?.details ?? e.message ?? ''}`.trim() : 'No se entregó' },
          });
        } else if ((ORDEN_ESTADO[s.status] ?? 0) > (ORDEN_ESTADO[mensaje.estado ?? ''] ?? 0)) {
          await prisma.mensajeChatWhatsapp.update({ where: { id: mensaje.id }, data: { estado: s.status } });
        }
      }
    }
  }
}

// ---------- pantalla Chats ----------

/** Cliente registrado con ese telefono (por los ultimos 10 digitos), si hay. */
async function clientesPorTelefono(): Promise<Map<string, { id: string; nombre: string }>> {
  const clientes = await prisma.cliente.findMany({ select: { id: true, nombre: true, telefono: true } });
  const mapa = new Map<string, { id: string; nombre: string }>();
  for (const c of clientes) {
    const t = normalizarTelefono(c.telefono);
    if (t) mapa.set(t, { id: c.id, nombre: c.nombre });
  }
  return mapa;
}

function ventanaAbiertaHasta(ultimoEntranteEn: Date | null): Date | null {
  if (!ultimoEntranteEn) return null;
  const hasta = new Date(ultimoEntranteEn.getTime() + VENTANA_MS);
  return hasta > new Date() ? hasta : null;
}

export async function listarChats() {
  const [chats, clientes] = await Promise.all([
    prisma.chatWhatsapp.findMany({ orderBy: { ultimoMensajeEn: 'desc' }, take: 200 }),
    clientesPorTelefono(),
  ]);
  return chats.map((c) => ({
    id: c.id,
    telefono: c.telefono,
    nombre: c.nombreContacto ?? c.nombre,
    nombrePerfil: c.nombre,
    cliente: clientes.get(normalizarTelefono(c.telefono) ?? '') ?? null,
    ultimoMensajeEn: c.ultimoMensajeEn,
    ultimoTexto: c.ultimoTexto,
    noLeidos: c.noLeidos,
    anuncio: c.anuncio,
    ventanaHasta: ventanaAbiertaHasta(c.ultimoEntranteEn),
  }));
}

export async function totalNoLeidos() {
  const r = await prisma.chatWhatsapp.aggregate({ _sum: { noLeidos: true } });
  return r._sum.noLeidos ?? 0;
}

/** Mensajes del chat (los ultimos 300) y lo marca como leido, tambien en el celular del cliente. */
export async function abrirChat(chatId: string) {
  const chat = await prisma.chatWhatsapp.findUnique({ where: { id: chatId } });
  if (!chat) return null;
  const mensajes = await prisma.mensajeChatWhatsapp.findMany({
    where: { chatId, eliminadoEn: null },
    orderBy: { enviadoEn: 'desc' },
    take: 300,
  });
  mensajes.reverse();

  if (chat.noLeidos > 0) {
    await prisma.chatWhatsapp.update({ where: { id: chatId }, data: { noLeidos: 0 } });
    const ultimoEntrante = [...mensajes].reverse().find((m) => m.entrante && m.waId);
    const conexion = await conexionParaChats();
    if (ultimoEntrante && conexion) {
      graph('POST', `${conexion.phoneNumberId}/messages`, conexion.token, {
        messaging_product: 'whatsapp',
        status: 'read',
        message_id: ultimoEntrante.waId,
      }).catch(() => {}); // la palomita azul es cortesia; si falla no pasa nada
    }
  }

  const cliente = (await clientesPorTelefono()).get(normalizarTelefono(chat.telefono) ?? '') ?? null;
  return {
    chat: {
      id: chat.id,
      telefono: chat.telefono,
      nombre: chat.nombreContacto ?? chat.nombre,
      nombrePerfil: chat.nombre,
      cliente,
      anuncio: chat.anuncio,
      ventanaHasta: ventanaAbiertaHasta(chat.ultimoEntranteEn),
    },
    mensajes: mensajes.map((m) => ({
      id: m.id,
      entrante: m.entrante,
      tipo: m.tipo,
      texto: m.texto,
      mediaId: m.mediaId,
      mediaMime: m.mediaMime,
      nombreArchivo: m.nombreArchivo,
      estado: m.estado,
      error: m.error,
      usuarioNombre: m.usuarioNombre,
      waId: m.waId,
      contextoWaId: m.contextoWaId,
      reaccionCliente: m.reaccionCliente,
      reaccionNegocio: m.reaccionNegocio,
      fijadoEn: m.fijadoEn,
      destacado: m.destacado,
      enviadoEn: m.enviadoEn,
    })),
  };
}

/** Chat listo para escribirle: existe, la ventana de 24 h sigue abierta y hay numero conectado. */
async function chatParaEnviar(chatId: string) {
  const chat = await prisma.chatWhatsapp.findUnique({ where: { id: chatId } });
  if (!chat) return null;
  if (!ventanaAbiertaHasta(chat.ultimoEntranteEn)) throw new FueraDeVentanaError();
  const conexion = await conexionParaChats();
  if (!conexion) throw new Error('No hay un número de WhatsApp conectado.');
  return { chat, conexion };
}

/** wamid del mensaje al que se responde (se recibe el id interno del POS). */
async function contextoDe(chatId: string, respondeA?: string | null) {
  if (!respondeA) return null;
  const citado = await prisma.mensajeChatWhatsapp.findFirst({ where: { id: respondeA, chatId }, select: { waId: true } });
  return citado?.waId ?? null;
}

/** Manda a Meta y guarda el mensaje saliente; deja el chat al dia. */
async function mandarYGuardar(
  chatId: string,
  conexion: { phoneNumberId: string; token: string },
  telefono: string,
  contenido: object,
  registro: { tipo: string; texto: string | null; mediaId?: string; mediaMime?: string; nombreArchivo?: string; contextoWaId: string | null },
  usuario: { id: string; nombre: string },
) {
  const respuesta = await graph('POST', `${conexion.phoneNumberId}/messages`, conexion.token, {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: telefono,
    ...(registro.contextoWaId ? { context: { message_id: registro.contextoWaId } } : {}),
    ...contenido,
  });
  const waId: string | undefined = respuesta?.messages?.[0]?.id;
  const ahora = new Date();
  const [mensaje] = await prisma.$transaction([
    prisma.mensajeChatWhatsapp.create({
      data: {
        chatId,
        waId: waId ?? null,
        entrante: false,
        tipo: registro.tipo,
        texto: registro.texto,
        mediaId: registro.mediaId ?? null,
        mediaMime: registro.mediaMime ?? null,
        nombreArchivo: registro.nombreArchivo ?? null,
        contextoWaId: registro.contextoWaId,
        estado: 'sent',
        usuarioId: usuario.id,
        usuarioNombre: usuario.nombre,
        enviadoEn: ahora,
      },
    }),
    prisma.chatWhatsapp.update({
      where: { id: chatId },
      data: { ultimoMensajeEn: ahora, ultimoTexto: `Tú: ${resumen(registro.tipo, registro.texto)}`.slice(0, 200), noLeidos: 0 },
    }),
  ]);
  return mensaje;
}

export async function enviarTexto(chatId: string, texto: string, usuario: { id: string; nombre: string }, respondeA?: string | null) {
  const listo = await chatParaEnviar(chatId);
  if (!listo) return null;
  const contextoWaId = await contextoDe(chatId, respondeA);
  return mandarYGuardar(
    chatId,
    listo.conexion,
    listo.chat.telefono,
    { type: 'text', text: { body: texto, preview_url: true } },
    { tipo: 'text', texto, contextoWaId },
    usuario,
  );
}

export class ArchivoNoPermitidoError extends Error {}

// Lo que acepta WhatsApp por tipo (tamaño en bytes). Lo que no cabe como
// foto/video se manda como documento, igual que hace la app.
const LIMITES = { image: 5 * 1024 * 1024, video: 16 * 1024 * 1024, audio: 16 * 1024 * 1024, document: 100 * 1024 * 1024 };
const MIMES_AUDIO = ['audio/aac', 'audio/amr', 'audio/mpeg', 'audio/mp4', 'audio/ogg'];

function tipoParaWhatsapp(mime: string, tamano: number, esNotaDeVoz: boolean): 'image' | 'video' | 'audio' | 'document' {
  if ((mime === 'image/jpeg' || mime === 'image/png') && tamano <= LIMITES.image) return 'image';
  if ((mime === 'video/mp4' || mime === 'video/3gpp') && tamano <= LIMITES.video) return 'video';
  if (esNotaDeVoz || MIMES_AUDIO.includes(mime)) {
    if (!MIMES_AUDIO.includes(mime)) throw new ArchivoNoPermitidoError('Este navegador grabó el audio en un formato que WhatsApp no acepta. Prueba desde Chrome o Safari actualizados.');
    if (tamano > LIMITES.audio) throw new ArchivoNoPermitidoError('El audio pesa más de 16 MB.');
    return 'audio';
  }
  if (tamano > LIMITES.document) throw new ArchivoNoPermitidoError('El archivo pesa más de 100 MB.');
  return 'document';
}

/** Sube el archivo a Meta (queda 30 dias) y lo manda: foto, video, audio o documento. */
export async function enviarArchivo(
  chatId: string,
  archivo: { datos: Buffer; mime: string; nombre: string },
  usuario: { id: string; nombre: string },
  opciones: { texto?: string | null; respondeA?: string | null; notaDeVoz?: boolean },
) {
  const listo = await chatParaEnviar(chatId);
  if (!listo) return null;
  // "audio/mp4;codecs=..." -> "audio/mp4"
  const mime = archivo.mime.split(';')[0]!.trim().toLowerCase();
  const tipo = tipoParaWhatsapp(mime, archivo.datos.length, !!opciones.notaDeVoz);

  const form = new FormData();
  form.append('messaging_product', 'whatsapp');
  form.append('type', mime);
  form.append('file', new Blob([new Uint8Array(archivo.datos)], { type: mime }), archivo.nombre);
  const subida = await fetch(`https://graph.facebook.com/${process.env.META_API_VERSION || 'v24.0'}/${listo.conexion.phoneNumberId}/media`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${listo.conexion.token}` },
    body: form,
    signal: AbortSignal.timeout(60_000),
  });
  const datosSubida: any = await subida.json().catch(() => ({}));
  if (!subida.ok || !datosSubida?.id) {
    const e = datosSubida?.error;
    throw new Error(`WhatsApp no aceptó el archivo: ${e?.error_user_msg || e?.message || subida.status}`);
  }
  const mediaId = String(datosSubida.id);

  // El audio no lleva texto; el resto si (pie de foto / nombre del documento).
  const pie = tipo === 'audio' ? null : opciones.texto?.trim() || null;
  const cuerpo: Record<string, unknown> = { id: mediaId };
  if (pie) cuerpo.caption = pie;
  if (tipo === 'document') cuerpo.filename = archivo.nombre;

  const contextoWaId = await contextoDe(chatId, opciones.respondeA);
  return mandarYGuardar(
    chatId,
    listo.conexion,
    listo.chat.telefono,
    { type: tipo, [tipo]: cuerpo },
    { tipo, texto: pie, mediaId, mediaMime: mime, nombreArchivo: tipo === 'document' ? archivo.nombre : undefined, contextoWaId },
    usuario,
  );
}

/** Pone (o quita, con emoji vacio) nuestra reaccion a un mensaje del chat. */
export async function reaccionar(chatId: string, mensajeId: string, emoji: string) {
  const mensaje = await prisma.mensajeChatWhatsapp.findFirst({ where: { id: mensajeId, chatId } });
  if (!mensaje?.waId) return null;
  const listo = await chatParaEnviar(chatId);
  if (!listo) return null;
  await graph('POST', `${listo.conexion.phoneNumberId}/messages`, listo.conexion.token, {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: listo.chat.telefono,
    type: 'reaction',
    reaction: { message_id: mensaje.waId, emoji },
  });
  return prisma.mensajeChatWhatsapp.update({ where: { id: mensaje.id }, data: { reaccionNegocio: emoji || null } });
}

/**
 * Descarga una foto, audio o documento de un mensaje. Solo media que esta
 * en un mensaje guardado: no se usa como proxy abierto a la API de Meta.
 */
export async function descargarMedia(mediaId: string) {
  const mensaje = await prisma.mensajeChatWhatsapp.findFirst({ where: { mediaId }, select: { id: true } });
  if (!mensaje) return null;
  const conexion = await conexionParaChats();
  if (!conexion) return null;
  const info = await graph('GET', mediaId, conexion.token);
  if (!info?.url) return null;
  const archivo = await fetch(info.url, {
    headers: { Authorization: `Bearer ${conexion.token}` },
    signal: AbortSignal.timeout(30_000),
  });
  if (!archivo.ok) throw new Error(`No se pudo descargar el archivo de WhatsApp (${archivo.status}).`);
  return {
    mime: String(info.mime_type || archivo.headers.get('content-type') || 'application/octet-stream'),
    datos: Buffer.from(await archivo.arrayBuffer()),
  };
}


/**
 * Fijar, destacar o eliminar un mensaje. Es solo del lado del POS: la API
 * de WhatsApp no deja borrar ni fijar en el celular del cliente.
 */
export async function marcarMensaje(
  chatId: string,
  mensajeId: string,
  cambios: { fijado?: boolean; destacado?: boolean; eliminado?: boolean },
  usuario: { id: string; nombre: string },
) {
  const mensaje = await prisma.mensajeChatWhatsapp.findFirst({ where: { id: mensajeId, chatId, eliminadoEn: null } });
  if (!mensaje) return null;
  return prisma.mensajeChatWhatsapp.update({
    where: { id: mensaje.id },
    data: {
      ...(cambios.fijado !== undefined ? { fijadoEn: cambios.fijado ? new Date() : null } : {}),
      ...(cambios.destacado !== undefined ? { destacado: cambios.destacado } : {}),
      ...(cambios.eliminado ? { eliminadoEn: new Date(), eliminadoPor: usuario.nombre, fijadoEn: null } : {}),
    },
  });
}

/**
 * Reenvia un mensaje a otro chat. El texto se manda tal cual; fotos, audios
 * y documentos se bajan de Meta y se vuelven a subir (los del cliente no se
 * pueden reenviar por su id).
 */
export async function reenviarMensaje(
  chatId: string,
  mensajeId: string,
  destinoChatId: string,
  usuario: { id: string; nombre: string },
) {
  const mensaje = await prisma.mensajeChatWhatsapp.findFirst({ where: { id: mensajeId, chatId, eliminadoEn: null } });
  if (!mensaje) return null;
  if (mensaje.mediaId) {
    const archivo = await descargarMedia(mensaje.mediaId);
    if (!archivo) throw new Error('El archivo ya no está disponible en WhatsApp (Meta lo guarda 30 días).');
    const extension = archivo.mime.split('/')[1]?.split(';')[0] ?? 'bin';
    return enviarArchivo(
      destinoChatId,
      { datos: archivo.datos, mime: archivo.mime, nombre: mensaje.nombreArchivo ?? `${mensaje.tipo}.${extension}` },
      usuario,
      { texto: mensaje.texto, notaDeVoz: mensaje.tipo === 'audio' },
    );
  }
  if (!mensaje.texto) throw new Error('Ese mensaje no se puede reenviar.');
  return enviarTexto(destinoChatId, mensaje.texto, usuario);
}

// ---------- contactos y conversaciones nuevas ----------

export class TelefonoInvalidoError extends Error {}

/**
 * Telefono como lo manda Meta en los webhooks (wa_id), para no duplicar el
 * chat cuando el contacto conteste. En Mexico llega como 521 + 10 digitos.
 */
export function waIdDesdeTelefono(entrada: string): string {
  const d = entrada.replace(/\D/g, '');
  if (d.length === 10) return `521${d}`;
  if (d.length === 12 && d.startsWith('52')) return `521${d.slice(2)}`;
  if (d.length === 13 && d.startsWith('521')) return d;
  if (d.length >= 11 && d.length <= 15 && !d.startsWith('52')) return d; // otro pais, con su lada
  throw new TelefonoInvalidoError('Escribe el teléfono a 10 dígitos (o con lada de país si es de otro país).');
}

/** Agrega (o renombra) un contacto: queda como chat aunque todavia no haya mensajes. */
export async function agregarContacto(telefono: string, nombre: string) {
  const waId = waIdDesdeTelefono(telefono);
  const limpio = nombre.trim().slice(0, 120) || null;
  const chat = await prisma.chatWhatsapp.upsert({
    where: { telefono: waId },
    create: { telefono: waId, nombreContacto: limpio },
    update: limpio ? { nombreContacto: limpio } : {},
  });
  return { id: chat.id };
}

export async function renombrarChat(chatId: string, nombre: string) {
  const chat = await prisma.chatWhatsapp.findUnique({ where: { id: chatId }, select: { id: true } });
  if (!chat) return null;
  return prisma.chatWhatsapp.update({ where: { id: chatId }, data: { nombreContacto: nombre.trim().slice(0, 120) || null } });
}

// ---------- plantillas (para escribir primero o despues de 24 h) ----------

function variablesDe(texto: string): number {
  const numeros = [...texto.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]));
  return numeros.length ? Math.max(...numeros) : 0;
}

/** Plantillas de la cuenta, con su estado de revision en Meta. */
export async function listarPlantillas() {
  const conexion = await conexionParaChats();
  if (!conexion) throw new Error('No hay un número de WhatsApp conectado.');
  const datos = await graph(
    'GET',
    `${conexion.wabaId}/message_templates?fields=name,language,status,category,components,rejected_reason&limit=200`,
    conexion.token,
  );
  return (datos?.data ?? []).map((t: any) => {
    const componentes: any[] = t.components ?? [];
    const cuerpo = componentes.find((c) => c.type === 'BODY')?.text ?? '';
    const encabezado = componentes.find((c) => c.type === 'HEADER');
    const botones: any[] = componentes.find((c) => c.type === 'BUTTONS')?.buttons ?? [];
    // Solo manejamos plantillas cuyo unico dato variable esta en el cuerpo.
    const soportada =
      (!encabezado || (encabezado.format === 'TEXT' && variablesDe(encabezado.text ?? '') === 0)) &&
      !botones.some((b) => b.type === 'URL' && /\{\{/.test(b.url ?? '')) &&
      !botones.some((b) => b.type === 'COPY_CODE' || b.type === 'OTP' || b.type === 'FLOW');
    return {
      nombre: String(t.name),
      idioma: String(t.language),
      estado: String(t.status),
      categoria: String(t.category),
      encabezado: encabezado?.format === 'TEXT' ? encabezado.text ?? null : null,
      cuerpo,
      pie: componentes.find((c) => c.type === 'FOOTER')?.text ?? null,
      botones: botones.map((b) => String(b.text ?? '')),
      variables: variablesDe(cuerpo),
      soportada,
      motivoRechazo: t.rejected_reason && t.rejected_reason !== 'NONE' ? String(t.rejected_reason) : null,
    };
  });
}

/** Manda a revision de Meta una plantilla de solo texto en espanol (Mexico). */
export async function crearPlantilla(datos: { nombre: string; categoria: string; cuerpo: string; ejemplos: string[] }) {
  const conexion = await conexionParaChats();
  if (!conexion) throw new Error('No hay un número de WhatsApp conectado.');
  const nombre = datos.nombre
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 512);
  if (!nombre) throw new TelefonoInvalidoError('Ponle un nombre a la plantilla.');
  const categoria = datos.categoria === 'UTILITY' ? 'UTILITY' : 'MARKETING';
  const n = variablesDe(datos.cuerpo);
  if (n && datos.ejemplos.slice(0, n).some((e) => !e?.trim())) {
    throw new TelefonoInvalidoError('Escribe un ejemplo para cada dato variable ({{1}}, {{2}}...). Meta los pide para revisarla.');
  }
  const cuerpo: Record<string, unknown> = { type: 'BODY', text: datos.cuerpo.trim() };
  if (n) cuerpo.example = { body_text: [datos.ejemplos.slice(0, n).map((e) => e.trim())] };
  const respuesta = await graph('POST', `${conexion.wabaId}/message_templates`, conexion.token, {
    name: nombre,
    language: 'es_MX',
    category: categoria,
    components: [cuerpo],
  });
  return { id: respuesta?.id, estado: respuesta?.status ?? 'PENDING', nombre };
}

/** Manda una plantilla aprobada: sirve aunque hayan pasado 24 h o nunca haya escrito. */
export async function enviarPlantilla(
  chatId: string,
  plantilla: { nombre: string; idioma: string; parametros: string[] },
  usuario: { id: string; nombre: string },
) {
  const chat = await prisma.chatWhatsapp.findUnique({ where: { id: chatId } });
  if (!chat) return null;
  const conexion = await conexionParaChats();
  if (!conexion) throw new Error('No hay un número de WhatsApp conectado.');
  const lista = await listarPlantillas();
  const elegida = lista.find((t: any) => t.nombre === plantilla.nombre && t.idioma === plantilla.idioma);
  if (!elegida) throw new TelefonoInvalidoError('Esa plantilla ya no existe.');
  if (elegida.estado !== 'APPROVED') throw new TelefonoInvalidoError('Esa plantilla todavía no está aprobada por Meta.');
  if (!elegida.soportada) throw new TelefonoInvalidoError('Esa plantilla lleva imagen o botones con datos; todavía no se puede mandar desde el POS.');
  const parametros = plantilla.parametros.slice(0, elegida.variables).map((p) => p.trim());
  if (parametros.length < elegida.variables || parametros.some((p) => !p)) {
    throw new TelefonoInvalidoError('Llena todos los datos de la plantilla.');
  }
  const texto = [elegida.encabezado, elegida.cuerpo.replace(/\{\{(\d+)\}\}/g, (_: string, i: string) => parametros[Number(i) - 1] ?? ''), elegida.pie]
    .filter(Boolean)
    .join('\n\n');
  return mandarYGuardar(
    chatId,
    conexion,
    chat.telefono,
    {
      type: 'template',
      template: {
        name: elegida.nombre,
        language: { code: elegida.idioma },
        ...(parametros.length ? { components: [{ type: 'body', parameters: parametros.map((t) => ({ type: 'text', text: t })) }] } : {}),
      },
    },
    { tipo: 'template', texto, contextoWaId: null },
    usuario,
  );
}
