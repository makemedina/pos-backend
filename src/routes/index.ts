import { listarCatalogo, buscarVariantes, crearVarianteRapida, buscarProductos, variantesDeProducto, listarProductosGestion, historialVariante, actualizarProducto, NombreProductoInvalidoError, NombreProductoDuplicadoError, actualizarMarcaVariante, MarcaInvalidaError, MarcaDuplicadaError, VarianteNoEncontradaError } from '../services/catalogo.service';
import { buscarProveedores, crearProveedorRapido, importarProveedores, listarProveedores, actualizarProveedor, eliminarProveedor, ProveedorConInformacionLigadaError } from '../services/proveedores.service';
import { listarCostosProveedor, guardarCostoProveedor, eliminarCostoProveedor, ultimoCostoCompra, tablaPreciosProveedores } from '../services/costosProveedor.service';
import { Router } from 'express';
import {
  crearVenta,
  calcularUtilidadVenta,
  StockInsuficienteError,
  PrecioBajoCostoSinAutorizarError,
  ClienteSinCreditoError,
  CargoDomicilioInvalidoError,
  cancelarVenta,
  VentaYaCanceladaError,
  AutorizacionCancelacionInvalidaError,
} from '../services/ventas.service';
import { crearCompra, registrarPagoCompra, registrarPagoMultiCompra, facturasPendientes, pagosCompra, cancelarPagoCompra, pagosProveedorAgrupados, cancelarGrupoPagoCompra, obtenerDetalleCompra, listarHistorialCompras, cancelarCompra, cargarFacturasIniciales, corregirCompraAContadoCredito, proveedoresConSaldoAFavor, SaldoAFavorProveedorInsuficienteError, SaldoAFavorProveedorYaUsadoError, subirFotoFacturaCompra, descargarFotoFacturaCompra, CompraYaCanceladaError, CompraConMercanciaVendidaError, AutorizacionCancelacionInvalidaError as AutorizacionCancelacionCompraInvalidaError, MontoPagoCompraInvalidoError, CompraNoEsDeHoyError, CorteYaHechoError, PagoCompraYaCanceladoError, AutorizacionCancelacionPagoCompraInvalidaError, ComprobantePagoCompraRequeridoError, obtenerPagoCompraPorId } from '../services/compras.service';
import { crearAjusteInventario, movimientosInventario, detalleMovimientosInventario, lotesDeVariante, reporteAntiguedadStock, obtenerAjustePorId, AutorizacionInvalidaError, StockInsuficienteParaAjusteError } from '../services/inventario.service';
import { clasificacionClientes, clientesEnRiesgo, TIPOS_CLIENTE } from '../services/analitica.service';
import { saldoAFavorDisponible, SaldoAFavorInsuficienteError } from '../services/saldoAFavor.service';
import { corteDelDia, guardarCorteCaja, listarCortes, actualizarCorteCaja, eliminarCorteCaja, CorteYaExisteError, CorteCompletadoError, modificarConteoCorte, completarCorte } from '../services/corte.service';
import { fechaLocalDesdeString } from '../utils/fecha';
import {
  listarProspectos,
  prospectosPorContactarHoy,
  obtenerProspecto,
  crearProspecto,
  actualizarProspecto,
  agregarNotaProspecto,
  eliminarNotaProspecto,
  convertirProspectoEnCliente,
  eliminarProspecto,
  DatoProspectoInvalidoError,
  NotaProspectoAjenaError,
  ProspectoYaConvertidoError,
  type DatosProspecto,
} from '../services/prospectos.service';
import {
  listarPendientes,
  listarPendientesDeHoy,
  crearPendiente,
  actualizarPendiente,
  eliminarPendiente,
} from '../services/pendientes.service';
import {
  obtenerVapidPublicKey,
  guardarSuscripcionPush,
  eliminarSuscripcionPush,
} from '../services/push.service';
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
import {
  actualizarPermisosUsuario,
  cambiarPinUsuario,
  actualizarUsuario,
  crearUsuario,
  listarUsuarios,
  loginUsuario,
  cerrarSesion,
  LoginBloqueadoError,
  PinInvalidoError,
  DatosUsuarioInvalidosError,
  revocarSesionesUsuario,
} from '../services/auth.service';
import { registrarEvento, listarBitacora } from '../services/bitacora.service';
import { corregirRenglonCompra, corregirRenglonVenta, AutorizacionCorreccionInvalidaError, CorreccionInvalidaError, StockInsuficienteCorreccionError } from '../services/correcciones.service';
import { ipBloqueada, registrarFalloIp } from '../services/loginLimiter';
import {
  resumenCarteraClientes,
  resumenCarteraVencida,
  cambiarNotaVencida,
  notasAntiguas,
  notasClienteCredito,
  registrarPagoVenta,
  registrarPagoMultiNota,
  pagosVenta,
  cancelarPagoVenta,
  pagosClienteAgrupados,
  cancelarGrupoPago,
  obtenerComprobantePagoPorGrupo,
  obtenerPagoVentaPorId,
  pagosSinComprobante,
  obtenerVendedorDeVenta,
  adjuntarComprobanteAPagos,
  subirFotoComprobantePago,
  descargarFotoComprobantePago,
  MontoPagoInvalidoError,
  PagoYaCanceladoError,
  AutorizacionCancelacionPagoInvalidaError,
  ComprobantePagoNoEncontradoError,
  ComprobantePagoRequeridoError,
} from '../services/cartera.service';
import multer from 'multer';
import {
  crearCategoriaGasto,
  actualizarCategoriaGasto,
  listarAutomoviles,
  crearAutomovil,
  actualizarAutomovil,
  AutomovilRequeridoError,
  USOS_AUTOMOVIL,
  crearGasto,
  actualizarGasto,
  listarCategoriasGasto,
  listarGastos,
  cancelarGasto,
  GastoYaCanceladoError,
  AutorizacionCancelacionGastoInvalidaError,
  subirFotoComprobanteGasto,
  descargarFotoComprobanteGasto,
  obtenerGastoPorId,
  puedeVerGasto,
  proveedoresUsadosEnGastos,
} from '../services/gastos.service';
import { TipoFotoInvalidoError } from '../services/imagenesR2.service';

const subidaComprobante = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024 } });
// Fotos, videos, audios y documentos que se mandan por WhatsApp desde Chats.
const subidaWhatsapp = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });
import { registrarDeposito, listarDepositos, cancelarDeposito, obtenerDepositoPorId, puedeVerDeposito, subirFotoComprobanteDeposito, descargarFotoComprobanteDeposito, MontoDepositoInvalidoError, DepositoYaCanceladoError, AutorizacionCancelacionDepositoInvalidaError } from '../services/depositos.service';
import {
  crearCotizacion,
  listarCotizacionesPendientes,
  obtenerCotizacion,
  confirmarCotizacion,
  cancelarCotizacion,
  CotizacionSinItemsError,
  CotizacionYaResueltaError,
} from '../services/cotizaciones.service';
import { obtenerDashboard } from '../services/dashboard.service';
import { listarHistorialVentas, obtenerDetalleVenta, listarPagosRecibidos } from '../services/historial.service';
import { requireAuth, requiereAdmin, requierePermiso } from '../middleware/auth';
import {
  ejecutarReset,
  cargarInventarioInicial,
  corregirEstadosPagoDesincronizados,
  ConfirmacionInvalidaError,
  DependenciaResetInvalidaError,
  type OpcionesReset,
} from '../services/admin.service';
import { obtenerConfiguracion, actualizarConfiguracion, SaldoBancoInsuficienteError } from '../services/configuracion.service';
import { crearBackup, listarBackups, descargarBackup, eliminarBackup, restaurarBackup, BackupNoConfiguradoError } from '../services/backup.service';
import { obtenerEstadoWhatsapp, conectarWhatsapp, conectarConToken, completarConexion, WhatsappNoConfiguradoError, estadoNumero, registrarNumero } from '../services/whatsappConexion.service';
import { listarChats, totalNoLeidos, abrirChat, enviarTexto, enviarArchivo, reaccionar, marcarMensaje, reenviarMensaje, descargarMedia, agregarContacto, renombrarChat, listarPlantillas, crearPlantilla, enviarPlantilla, FueraDeVentanaError, ArchivoNoPermitidoError, TelefonoInvalidoError } from '../services/whatsappChats.service';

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

// A partir de aqui, TODAS las rutas exigen un token de sesion valido.
// Antes no habia ningun middleware: cualquiera podia llamar cualquier
// endpoint (incluido cambiar permisos o el PIN de otro usuario) sin
// autenticarse.
router.use(requireAuth);

// ---------- CONFIGURACION (negocio, recibo, impresora) ----------

router.get('/configuracion', async (req, res) => {
  try {
    const config = await obtenerConfiguracion();
    // El saldo del banco solo lo ve el administrador.
    if (req.usuario!.rolBase !== 'administrador') {
      const { saldoBancoActual, ...resto } = config as any;
      return res.json(resto);
    }
    res.json(config);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al obtener la configuracion' });
  }
});

router.put('/configuracion', requiereAdmin, async (req, res) => {
  try {
    const config = await actualizarConfiguracion(req.body);
    await registrarEvento(req, 'configuracion.actualizada', { detalle: { campos: Object.keys(req.body || {}) } });
    res.json(config);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al guardar la configuracion' });
  }
});

// ---------- HERRAMIENTAS DE ADMINISTRACION (uso puntual, no operacion diaria) ----------

router.post('/admin/resetear-transacciones', requiereAdmin, async (req, res) => {
  try {
    const confirmacion = req.body?.confirmacion || '';
    const opciones = (req.body?.opciones || {}) as OpcionesReset;
    if (confirmacion !== 'BORRAR TODO') {
      throw new ConfirmacionInvalidaError();
    }

    // Red de seguridad automatica antes de borrar nada: si los respaldos
    // no estan configurados en este ambiente, se sigue permitiendo el
    // reset (igual que el backup automatico de medianoche lo omite en
    // ese caso), pero se avisa en la respuesta para que el admin lo sepa.
    // Si SI estan configurados pero el respaldo falla por otra razon
    // (pg_dump, R2, etc.), se aborta sin borrar nada -- mejor no arriesgar
    // un borrado sin red de seguridad que fallar aqui.
    let respaldoCreado = false;
    try {
      await crearBackup('pre-reset');
      respaldoCreado = true;
    } catch (err) {
      if (err instanceof BackupNoConfiguradoError) {
        // sin red de seguridad disponible, mismo criterio que el cron
      } else {
        console.error('[reset] Fallo el respaldo previo, se aborta sin borrar nada:', err);
        const detalle = err instanceof Error ? err.message : String(err);
        return res.status(500).json({ error: `No se pudo crear el respaldo previo, no se borró nada: ${detalle}` });
      }
    }

    await ejecutarReset(confirmacion, opciones);
    await registrarEvento(req, 'admin.reset_transacciones', { detalle: { opciones, respaldoCreado } as any });
    res.json({ ok: true, respaldoCreado });
  } catch (err) {
    if (err instanceof ConfirmacionInvalidaError) {
      return res.status(400).json({ error: err.message, code: 'CONFIRMACION_INVALIDA' });
    }
    if (err instanceof DependenciaResetInvalidaError) {
      return res.status(400).json({ error: err.message, code: 'DEPENDENCIA_INVALIDA' });
    }
    console.error('[reset] Fallo el borrado:', err);
    const detalle = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: `Error al resetear los datos: ${detalle}` });
  }
});

router.post('/admin/cargar-inventario-inicial', requiereAdmin, async (req, res) => {
  try {
    const { filas, fecha } = req.body;
    if (!Array.isArray(filas) || filas.length === 0) {
      return res.status(400).json({ error: 'Manda al menos una fila.' });
    }
    const resultado = await cargarInventarioInicial(filas, fecha ? fechaLocalDesdeString(fecha) : undefined);
    res.status(201).json(resultado);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al cargar el inventario inicial' });
  }
});

router.post('/admin/cargar-facturas-iniciales', requiereAdmin, async (req, res) => {
  try {
    const { filas, fecha } = req.body;
    if (!Array.isArray(filas) || filas.length === 0) {
      return res.status(400).json({ error: 'Manda al menos una fila.' });
    }
    const resultado = await cargarFacturasIniciales(filas, fecha ? fechaLocalDesdeString(fecha) : undefined);
    res.status(201).json(resultado);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al cargar las facturas iniciales' });
  }
});

router.post('/admin/corregir-estados-pago', requiereAdmin, async (_req, res) => {
  try {
    const resultado = await corregirEstadosPagoDesincronizados();
    res.json(resultado);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al corregir los estados de pago' });
  }
});

// ---------- RESPALDOS (pg_dump completo, subido a Cloudflare R2) ----------

router.post('/admin/backups', requiereAdmin, async (req, res) => {
  try {
    const info = await crearBackup('manual');
    await registrarEvento(req, 'backup.creado', { objetivo: info.key });
    res.status(201).json(info);
  } catch (err) {
    if (err instanceof BackupNoConfiguradoError) {
      return res.status(503).json({ error: err.message, code: 'BACKUP_NO_CONFIGURADO' });
    }
    console.error('[backup] Fallo al crear:', err);
    res.status(500).json({ error: (err as Error).message || 'Error al crear el respaldo' });
  }
});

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

router.get('/admin/backups', requiereAdmin, async (_req, res) => {
  try {
    const lista = await listarBackups();
    res.json(lista);
  } catch (err) {
    if (err instanceof BackupNoConfiguradoError) {
      return res.status(503).json({ error: err.message, code: 'BACKUP_NO_CONFIGURADO' });
    }
    console.error('[backup] Fallo al listar:', err);
    res.status(500).json({ error: (err as Error).message || 'Error al listar los respaldos' });
  }
});

router.get('/admin/backups/descargar', requiereAdmin, async (req, res) => {
  try {
    const key = req.query.key as string;
    if (!key) return res.status(400).json({ error: 'Falta el respaldo a descargar.' });
    const stream = await descargarBackup(key);
    await registrarEvento(req, 'backup.descargado', { objetivo: key });
    const nombreArchivo = (key.split('/').pop() || 'respaldo').replace(/[^\w.\-]/g, '_');
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${nombreArchivo}"`);
    stream.pipe(res);
  } catch (err) {
    if (err instanceof BackupNoConfiguradoError) {
      return res.status(503).json({ error: err.message, code: 'BACKUP_NO_CONFIGURADO' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al descargar el respaldo' });
  }
});

router.delete('/admin/backups', requiereAdmin, async (req, res) => {
  try {
    const key = req.query.key as string;
    if (!key) return res.status(400).json({ error: 'Falta el respaldo a eliminar.' });
    await eliminarBackup(key);
    await registrarEvento(req, 'backup.eliminado', { objetivo: key });
    res.status(204).send();
  } catch (err) {
    if (err instanceof BackupNoConfiguradoError) {
      return res.status(503).json({ error: err.message, code: 'BACKUP_NO_CONFIGURADO' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al eliminar el respaldo' });
  }
});

// Restaurar reemplaza TODA la base de datos con lo que traiga el
// respaldo elegido -- por eso exige la misma confirmacion explicita por
// escrito que ya se usa para "reiniciar transacciones", y crea un
// respaldo de seguridad "pre-restauracion" automaticamente antes de
// tocar nada (ver backup.service.ts).
router.post('/admin/backups/restaurar', requiereAdmin, async (req, res) => {
  try {
    const { key, confirmacion } = req.body || {};
    if (!key) return res.status(400).json({ error: 'Falta el respaldo a restaurar.' });
    if (confirmacion !== 'RESTAURAR') {
      return res.status(400).json({ error: 'Escribe RESTAURAR para confirmar.', code: 'CONFIRMACION_INVALIDA' });
    }
    await registrarEvento(req, 'backup.restauracion_iniciada', { objetivo: key });
    await restaurarBackup(key);
    // La restauracion reemplaza la base completa (incluida esta bitacora),
    // asi que el evento final se escribe despues, ya sobre la base restaurada.
    await registrarEvento(req, 'backup.restaurado', { objetivo: key });
    res.json({ ok: true });
  } catch (err) {
    if (err instanceof BackupNoConfiguradoError) {
      return res.status(503).json({ error: err.message, code: 'BACKUP_NO_CONFIGURADO' });
    }
    console.error(err);
    res.status(500).json({ error: (err as Error).message || 'Error al restaurar el respaldo' });
  }
});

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
  res.json({ usuario: req.usuario });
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
    await registrarEvento(req, 'usuario.pin_cambiado', { objetivo: req.params.id, detalle: { sesionesCerradas } });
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
    await registrarEvento(req, activo ? 'usuario.reactivado' : 'usuario.desactivado', {
      objetivo: req.params.id,
      detalle: { sesionesCerradas },
    });
    res.json(usuario);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al cambiar el estado del usuario' });
  }
});

// Bitacora de seguridad (solo administrador, solo lectura).
router.get('/admin/bitacora', requiereAdmin, async (req, res) => {
  try {
    const desde = req.query.desde ? new Date(String(req.query.desde)) : undefined;
    res.json(
      await listarBitacora({
        desde: desde && !isNaN(desde.getTime()) ? desde : undefined,
        evento: req.query.evento ? String(req.query.evento) : undefined,
        usuarioId: req.query.usuarioId ? String(req.query.usuarioId) : undefined,
        limite: req.query.limite ? Number(req.query.limite) : undefined,
      })
    );
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar la bitacora' });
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

// ---------- GASTOS ----------

router.get('/gastos/categorias', async (_req, res) => {
  try {
    const categorias = await listarCategoriasGasto();
    res.json(categorias);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al listar categorias de gasto' });
  }
});

router.post('/gastos/categorias', async (req, res) => {
  try {
    const categoria = await crearCategoriaGasto(req.body.nombre, req.body.departamento);
    res.status(201).json(categoria);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al crear la categoria' });
  }
});

router.put('/gastos/categorias/:id', requiereAdmin, async (req, res) => {
  try {
    const { nombre, departamento, activa, usoAutomovil } = req.body;
    if (nombre !== undefined && (typeof nombre !== 'string' || !nombre.trim())) {
      return res.status(400).json({ error: 'El nombre de la subcategoría no puede ir vacío.' });
    }
    if (departamento !== undefined && (typeof departamento !== 'string' || !departamento.trim())) {
      return res.status(400).json({ error: 'Elige una categoría.' });
    }
    if (activa !== undefined && typeof activa !== 'boolean') {
      return res.status(400).json({ error: 'Valor inválido para activa.' });
    }
    if (usoAutomovil !== undefined && !USOS_AUTOMOVIL.includes(usoAutomovil)) {
      return res.status(400).json({ error: 'Valor inválido para usoAutomovil.' });
    }
    const categoria = await actualizarCategoriaGasto(String(req.params.id), {
      nombre: nombre?.trim(),
      departamento: departamento?.trim(),
      activa,
      usoAutomovil,
    });
    res.json(categoria);
  } catch (err: any) {
    if (err?.code === 'P2025') {
      return res.status(404).json({ error: 'Esa subcategoría ya no existe.' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al actualizar la subcategoría' });
  }
});

// Automoviles: cualquiera los lista (para elegir al registrar un gasto de
// transporte); solo el administrador los agrega o edita.
router.get('/automoviles', async (_req, res) => {
  try {
    res.json(await listarAutomoviles());
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al listar automóviles' });
  }
});

router.post('/automoviles', requiereAdmin, async (req, res) => {
  try {
    const { nombre, placas } = req.body || {};
    if (typeof nombre !== 'string' || !nombre.trim()) {
      return res.status(400).json({ error: 'Escribe el nombre del automóvil.' });
    }
    const automovil = await crearAutomovil(nombre.trim(), typeof placas === 'string' ? placas.trim() : undefined);
    res.status(201).json(automovil);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al agregar el automóvil' });
  }
});

router.put('/automoviles/:id', requiereAdmin, async (req, res) => {
  try {
    const { nombre, placas, activo } = req.body || {};
    if (nombre !== undefined && (typeof nombre !== 'string' || !nombre.trim())) {
      return res.status(400).json({ error: 'El nombre del automóvil no puede ir vacío.' });
    }
    if (activo !== undefined && typeof activo !== 'boolean') {
      return res.status(400).json({ error: 'Valor inválido para activo.' });
    }
    const automovil = await actualizarAutomovil(String(req.params.id), {
      nombre: nombre?.trim(),
      placas: typeof placas === 'string' ? placas.trim() : placas === null ? null : undefined,
      activo,
    });
    res.json(automovil);
  } catch (err: any) {
    if (err?.code === 'P2025') {
      return res.status(404).json({ error: 'Ese automóvil ya no existe.' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al actualizar el automóvil' });
  }
});

// Sugerencias del buscador de proveedor al capturar un gasto.
router.get('/gastos/proveedores-usados', async (_req, res) => {
  try {
    res.json(await proveedoresUsadosEnGastos());
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al listar los proveedores usados en gastos' });
  }
});

router.get('/gastos', async (req, res) => {
  try {
    const { periodo, desde, hasta, categoriaId, proveedorId, metodoPago, automovilId } = req.query;
    const gastos = await listarGastos(req.usuario!, {
      periodo: periodo as string | undefined,
      desde: desde as string | undefined,
      hasta: hasta as string | undefined,
      categoriaId: categoriaId as string | undefined,
      proveedorId: proveedorId as string | undefined,
      metodoPago: metodoPago as string | undefined,
      automovilId: automovilId as string | undefined,
    });
    res.json(gastos);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al listar gastos' });
  }
});

// multipart/form-data: los campos del gasto vienen como texto normal
// (req.body, gracias a multer) mas el archivo "foto" -- la foto del
// comprobante es obligatoria para registrar un gasto.
router.post('/gastos', subidaComprobante.single('foto'), async (req, res) => {
  try {
    if (!req.body.proveedorId) {
      return res.status(400).json({ error: 'Elige el proveedor del gasto.', code: 'PROVEEDOR_REQUERIDO' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'Falta la foto del comprobante.', code: 'FOTO_REQUERIDA' });
    }
    const fotoComprobanteKey = await subirFotoComprobanteGasto(req.file.buffer, req.file.mimetype);
    // registradoPorId ya no viene del body: siempre es quien esta logueado.
    // Solo el administrador puede elegir un dia distinto de hoy (fecha en
    // que se aplica el gasto) -- a cualquier otro usuario se le ignora
    // ese campo aunque lo mande, y el gasto queda con la fecha de hoy.
    const esAdmin = req.usuario!.rolBase === 'administrador';
    const { gasto, corteRecalculado } = await crearGasto({
      categoriaId: req.body.categoriaId,
      proveedorId: req.body.proveedorId,
      automovilId: req.body.automovilId || undefined,
      concepto: req.body.concepto,
      monto: Number(req.body.monto),
      metodoPago: req.body.metodoPago,
      registradoPorId: req.usuario!.id,
      fotoComprobanteKey,
      ...(esAdmin && req.body.fecha ? { fecha: fechaLocalDesdeString(req.body.fecha) } : {}),
    });
    res.status(201).json({ ...gasto, corteRecalculado });
  } catch (err) {
    if (err instanceof SaldoBancoInsuficienteError) {
      return res.status(400).json({ error: err.message, code: 'SALDO_BANCO_INSUFICIENTE' });
    }
    if (err instanceof AutomovilRequeridoError) {
      return res.status(400).json({ error: err.message, code: 'AUTOMOVIL_REQUERIDO' });
    }
    if (err instanceof TipoFotoInvalidoError) {
      return res.status(400).json({ error: err.message, code: 'FOTO_INVALIDA' });
    }
    if (err instanceof BackupNoConfiguradoError) {
      return res.status(500).json({
        error: 'El almacenamiento de fotos de comprobante no esta configurado. Avisa al administrador del sistema.',
        code: 'ALMACENAMIENTO_NO_CONFIGURADO',
      });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al registrar el gasto' });
  }
});

router.get('/gastos/:id/comprobante', async (req, res) => {
  try {
    const gasto = await obtenerGastoPorId(req.params.id);
    if (!puedeVerGasto(gasto, req.usuario!)) {
      return res.status(403).json({ error: 'No tienes permiso para ver este comprobante.' });
    }
    if (!gasto.fotoComprobanteKey) {
      return res.status(404).json({ error: 'Este gasto no tiene foto de comprobante.' });
    }
    const { cuerpo, contentType } = await descargarFotoComprobanteGasto(gasto.fotoComprobanteKey);
    if (contentType) res.setHeader('Content-Type', contentType);
    (cuerpo as any).pipe(res);
  } catch (err) {
    if (err instanceof BackupNoConfiguradoError) {
      return res.status(500).json({
        error: 'El almacenamiento de fotos de comprobante no esta configurado. Avisa al administrador del sistema.',
        code: 'ALMACENAMIENTO_NO_CONFIGURADO',
      });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al obtener el comprobante' });
  }
});

// Editar un gasto ya registrado (concepto, monto, categoria, proveedor,
// metodo de pago y/o la fecha en que se aplica) es solo para
// administradores -- cualquier otro usuario solo puede cancelarlo.
router.put('/gastos/:id', requiereAdmin, async (req, res) => {
  try {
    const { categoriaId, proveedorId, automovilId, concepto, monto, metodoPago, fecha } = req.body || {};
    if (proveedorId !== undefined && !proveedorId) {
      return res.status(400).json({ error: 'El proveedor del gasto es obligatorio.', code: 'PROVEEDOR_REQUERIDO' });
    }
    const { gasto, cortesRecalculados } = await actualizarGasto(req.params.id, {
      ...(categoriaId !== undefined ? { categoriaId } : {}),
      ...(proveedorId !== undefined ? { proveedorId: proveedorId || null } : {}),
      ...(automovilId !== undefined ? { automovilId: automovilId || null } : {}),
      ...(concepto !== undefined ? { concepto } : {}),
      ...(monto !== undefined ? { monto: Number(monto) } : {}),
      ...(metodoPago !== undefined ? { metodoPago } : {}),
      ...(fecha !== undefined ? { fecha: fechaLocalDesdeString(fecha) } : {}),
    });
    res.json({ ...gasto, cortesRecalculados });
  } catch (err) {
    if (err instanceof AutomovilRequeridoError) {
      return res.status(400).json({ error: err.message, code: 'AUTOMOVIL_REQUERIDO' });
    }
    if (err instanceof GastoYaCanceladoError) {
      return res.status(409).json({ error: err.message, code: 'GASTO_YA_CANCELADO' });
    }
    if (err instanceof SaldoBancoInsuficienteError) {
      return res.status(400).json({ error: err.message, code: 'SALDO_BANCO_INSUFICIENTE' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al editar el gasto' });
  }
});

router.post('/gastos/:id/cancelar', async (req, res) => {
  try {
    const { telefono, pin } = req.body || {};
    const { gasto, corteRecalculado } = await cancelarGasto(
      req.params.id,
      req.usuario!.id,
      telefono && pin ? { telefono, pin } : undefined
    );
    res.json({ ...gasto, corteRecalculado });
  } catch (err) {
    if (err instanceof GastoYaCanceladoError) {
      return res.status(409).json({ error: err.message, code: 'GASTO_YA_CANCELADO' });
    }
    if (err instanceof AutorizacionCancelacionGastoInvalidaError) {
      return res.status(403).json({ error: err.message, code: 'REQUIERE_AUTORIZACION' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al cancelar el gasto' });
  }
});

// ---------- DEPOSITOS A BANCO (traspaso interno de efectivo a banco) ----------

router.get('/depositos', async (req, res) => {
  try {
    const depositos = await listarDepositos(req.usuario!);
    res.json(depositos);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al listar depositos' });
  }
});

// multipart/form-data: la foto del comprobante es SIEMPRE obligatoria
// para un deposito (a diferencia de gastos/pagos, aqui no depende de un
// metodo de pago -- todo deposito es un traspaso a banco).
router.post('/depositos', subidaComprobante.single('foto'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Falta la foto del comprobante del depósito.', code: 'FOTO_REQUERIDA' });
    }
    const fotoComprobanteKey = await subirFotoComprobanteDeposito(req.file.buffer, req.file.mimetype);
    const deposito = await registrarDeposito(Number(req.body.monto), req.body.notas, req.usuario!.id, fotoComprobanteKey);
    res.status(201).json(deposito);
  } catch (err) {
    if (err instanceof MontoDepositoInvalidoError) {
      return res.status(400).json({ error: err.message, code: 'MONTO_INVALIDO' });
    }
    if (err instanceof TipoFotoInvalidoError) {
      return res.status(400).json({ error: err.message, code: 'FOTO_INVALIDA' });
    }
    if (err instanceof BackupNoConfiguradoError) {
      return res.status(500).json({
        error: 'El almacenamiento de fotos de comprobante no esta configurado. Avisa al administrador del sistema.',
        code: 'ALMACENAMIENTO_NO_CONFIGURADO',
      });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al registrar el deposito' });
  }
});

router.get('/depositos/:id/comprobante', async (req, res) => {
  try {
    const deposito = await obtenerDepositoPorId(req.params.id);
    if (!puedeVerDeposito(deposito, req.usuario!)) {
      return res.status(403).json({ error: 'No tienes permiso para ver este comprobante.' });
    }
    if (!deposito.fotoComprobanteKey) {
      return res.status(404).json({ error: 'Este depósito no tiene foto de comprobante.' });
    }
    const { cuerpo, contentType } = await descargarFotoComprobanteDeposito(deposito.fotoComprobanteKey);
    if (contentType) res.setHeader('Content-Type', contentType);
    (cuerpo as any).pipe(res);
  } catch (err) {
    if (err instanceof BackupNoConfiguradoError) {
      return res.status(500).json({
        error: 'El almacenamiento de fotos de comprobante no esta configurado. Avisa al administrador del sistema.',
        code: 'ALMACENAMIENTO_NO_CONFIGURADO',
      });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al obtener el comprobante' });
  }
});

router.post('/depositos/:id/cancelar', async (req, res) => {
  try {
    const { telefono, pin } = req.body || {};
    const deposito = await cancelarDeposito(
      req.params.id,
      req.usuario!.id,
      telefono && pin ? { telefono, pin } : undefined
    );
    res.json(deposito);
  } catch (err) {
    if (err instanceof DepositoYaCanceladoError) {
      return res.status(409).json({ error: err.message, code: 'DEPOSITO_YA_CANCELADO' });
    }
    if (err instanceof AutorizacionCancelacionDepositoInvalidaError) {
      return res.status(403).json({ error: err.message, code: 'REQUIERE_AUTORIZACION' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al cancelar el deposito' });
  }
});

// ---------- DASHBOARD ----------

router.get('/dashboard', requierePermiso('puedeVerUtilidad'), async (req, res) => {
  try {
    const dashboard = await obtenerDashboard({
      periodo: req.query.periodo as string | undefined,
      desde: req.query.desde as string | undefined,
      hasta: req.query.hasta as string | undefined,
    });
    res.json(dashboard);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al cargar el dashboard' });
  }
});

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

// ---------- VENTAS ----------

router.post('/ventas', async (req, res) => {
  try {
    // vendedorId ya no viene del body: siempre es quien esta logueado.
    const resultado = await crearVenta({ ...req.body, vendedorId: req.usuario!.id });
    res.status(201).json(resultado);
  } catch (err) {
    if (err instanceof StockInsuficienteError) {
      return res.status(409).json({ error: err.message, code: 'STOCK_INSUFICIENTE' });
    }
    if (err instanceof PrecioBajoCostoSinAutorizarError) {
      return res.status(403).json({ error: err.message, code: 'REQUIERE_AUTORIZACION' });
    }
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
    res.status(500).json({ error: 'Error al registrar la venta' });
  }
});

// ---------- COTIZACIONES ----------

router.post('/cotizaciones', async (req, res) => {
  try {
    const cotizacion = await crearCotizacion({ ...req.body, vendedorId: req.usuario!.id });
    res.status(201).json(cotizacion);
  } catch (err) {
    if (err instanceof CotizacionSinItemsError) {
      return res.status(400).json({ error: err.message, code: 'SIN_ITEMS' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al guardar la cotizacion' });
  }
});

router.get('/cotizaciones', async (_req, res) => {
  try {
    const cotizaciones = await listarCotizacionesPendientes();
    res.json(cotizaciones);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al listar cotizaciones' });
  }
});

router.get('/cotizaciones/:id', async (req, res) => {
  try {
    const cotizacion = await obtenerCotizacion(req.params.id);
    res.json(cotizacion);
  } catch (err) {
    console.error(err);
    res.status(404).json({ error: 'Cotizacion no encontrada' });
  }
});

router.post('/cotizaciones/:id/confirmar', async (req, res) => {
  try {
    const resultado = await confirmarCotizacion(req.params.id, { ...req.body, vendedorId: req.usuario!.id });
    res.status(201).json(resultado);
  } catch (err) {
    if (err instanceof CotizacionYaResueltaError) {
      return res.status(409).json({ error: err.message, code: 'COTIZACION_YA_RESUELTA' });
    }
    if (err instanceof StockInsuficienteError) {
      return res.status(409).json({ error: err.message, code: 'STOCK_INSUFICIENTE' });
    }
    if (err instanceof PrecioBajoCostoSinAutorizarError) {
      return res.status(403).json({ error: err.message, code: 'REQUIERE_AUTORIZACION' });
    }
    if (err instanceof CargoDomicilioInvalidoError) {
      return res.status(400).json({ error: err.message, code: 'CARGO_DOMICILIO_INVALIDO' });
    }
    if (err instanceof ClienteSinCreditoError) {
      return res.status(403).json({ error: err.message, code: 'CLIENTE_SIN_CREDITO' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al confirmar la cotizacion' });
  }
});

router.post('/cotizaciones/:id/cancelar', async (req, res) => {
  try {
    const cotizacion = await cancelarCotizacion(req.params.id);
    res.json(cotizacion);
  } catch (err) {
    if (err instanceof CotizacionYaResueltaError) {
      return res.status(409).json({ error: err.message, code: 'COTIZACION_YA_RESUELTA' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al cancelar la cotizacion' });
  }
});

router.get('/ventas/:id/utilidad', requierePermiso('puedeVerUtilidad'), async (req, res) => {
  try {
    const utilidad = await calcularUtilidadVenta(req.params.id);
    res.json(utilidad);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al calcular utilidad' });
  }
});

router.get('/ventas/:id', async (req, res) => {
  try {
    const venta = await obtenerDetalleVenta(req.params.id);
    res.json(venta);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al obtener el detalle de la venta' });
  }
});

// Cancelar una venta regresa el stock y anula el saldo -- es una accion
// sensible (afecta inventario y cartera), solo el administrador puede hacerla.
router.post('/ventas/:id/cancelar', async (req, res) => {
  try {
    const { telefono, pin } = req.body || {};
    const venta = await cancelarVenta(
      req.params.id,
      req.usuario!.id,
      telefono && pin ? { telefono, pin } : undefined
    );
    res.json(venta);
  } catch (err) {
    if (err instanceof VentaYaCanceladaError) {
      return res.status(409).json({ error: err.message, code: 'VENTA_YA_CANCELADA' });
    }
    if (err instanceof AutorizacionCancelacionInvalidaError) {
      return res.status(403).json({ error: err.message, code: 'REQUIERE_AUTORIZACION' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al cancelar la venta' });
  }
});

// ---------- COMPRAS ----------

// multipart/form-data: los campos escalares de la compra vienen como
// texto normal (req.body, gracias a multer), "items" viaja como un
// string JSON (arreglo), y "foto" es la foto de la factura, obligatoria
// para una compra capturada normalmente.
router.post('/compras', requierePermiso('puedeRegistrarCompras'), subidaComprobante.single('foto'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Falta la foto de la factura.', code: 'FOTO_REQUERIDA' });
    }
    const fotoFacturaKey = await subirFotoFacturaCompra(req.file.buffer, req.file.mimetype);
    const items = typeof req.body.items === 'string' ? JSON.parse(req.body.items) : req.body.items;
    const compra = await crearCompra({
      proveedorId: req.body.proveedorId,
      numeroFactura: req.body.numeroFactura || undefined,
      fechaVencimiento: req.body.fechaVencimiento ? new Date(req.body.fechaVencimiento) : undefined,
      items,
      pagoInicial: req.body.pagoInicial !== undefined ? Number(req.body.pagoInicial) : undefined,
      metodoPagoInicial: req.body.metodoPagoInicial || undefined,
      registradoPorId: req.usuario!.id,
      fotoFacturaKey,
    });
    res.status(201).json(compra);
  } catch (err) {
    if (err instanceof SaldoBancoInsuficienteError) {
      return res.status(400).json({ error: err.message, code: 'SALDO_BANCO_INSUFICIENTE' });
    }
    if (err instanceof TipoFotoInvalidoError) {
      return res.status(400).json({ error: err.message, code: 'FOTO_INVALIDA' });
    }
    if (err instanceof BackupNoConfiguradoError) {
      return res.status(500).json({
        error: 'El almacenamiento de fotos de factura no esta configurado. Avisa al administrador del sistema.',
        code: 'ALMACENAMIENTO_NO_CONFIGURADO',
      });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al registrar la compra' });
  }
});

router.get('/compras/:id/factura', requierePermiso('puedeVerCostos'), async (req, res) => {
  try {
    const compra = await obtenerDetalleCompra(req.params.id);
    if (!compra.fotoFacturaKey) {
      return res.status(404).json({ error: 'Esta compra no tiene foto de factura.' });
    }
    const { cuerpo, contentType } = await descargarFotoFacturaCompra(compra.fotoFacturaKey);
    if (contentType) res.setHeader('Content-Type', contentType);
    (cuerpo as any).pipe(res);
  } catch (err) {
    if (err instanceof BackupNoConfiguradoError) {
      return res.status(500).json({
        error: 'El almacenamiento de fotos de factura no esta configurado. Avisa al administrador del sistema.',
        code: 'ALMACENAMIENTO_NO_CONFIGURADO',
      });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al obtener la factura' });
  }
});

// Los pagos a proveedor son multipart/form-data: los campos viajan como
// texto (las asignaciones como JSON) mas el archivo "foto" del
// comprobante, que es obligatorio en todos los pagos.
function errorComprobantePagoCompra(err: unknown, res: any) {
  if (err instanceof ComprobantePagoCompraRequeridoError) {
    return res.status(400).json({ error: err.message, code: 'FOTO_REQUERIDA' });
  }
  if (err instanceof TipoFotoInvalidoError) {
    return res.status(400).json({ error: err.message, code: 'FOTO_INVALIDA' });
  }
  if (err instanceof BackupNoConfiguradoError) {
    return res.status(500).json({
      error: 'El almacenamiento de fotos de comprobante no esta configurado. Avisa al administrador del sistema.',
      code: 'ALMACENAMIENTO_NO_CONFIGURADO',
    });
  }
  return null;
}

router.post('/compras/:id/pagos', requierePermiso('puedeRegistrarCompras'), subidaComprobante.single('foto'), async (req, res) => {
  try {
    const { monto, metodoPago } = req.body;
    const fotoComprobanteKey = req.file
      ? await subirFotoComprobantePago(req.file.buffer, req.file.mimetype)
      : undefined;
    const compra = await registrarPagoCompra(req.params.id, Number(monto), metodoPago, req.usuario!.id, fotoComprobanteKey);
    res.status(201).json(compra);
  } catch (err) {
    if (errorComprobantePagoCompra(err, res)) return;
    if (err instanceof MontoPagoCompraInvalidoError || err instanceof SaldoAFavorProveedorInsuficienteError) {
      return res.status(400).json({ error: err.message, code: 'MONTO_INVALIDO' });
    }
    if (err instanceof SaldoBancoInsuficienteError) {
      return res.status(400).json({ error: err.message, code: 'SALDO_BANCO_INSUFICIENTE' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al registrar el pago' });
  }
});

router.post('/proveedores/:id/pagos', requierePermiso('puedeRegistrarCompras'), subidaComprobante.single('foto'), async (req, res) => {
  try {
    const { metodoPago } = req.body;
    const asignaciones = typeof req.body.asignaciones === 'string' ? JSON.parse(req.body.asignaciones) : req.body.asignaciones;
    if (!Array.isArray(asignaciones) || asignaciones.length === 0) {
      return res.status(400).json({ error: 'Debes enviar al menos una asignacion de pago', code: 'MONTO_INVALIDO' });
    }
    const asignacionesNormalizadas = asignaciones.map((a: any) => ({
      compraId: String(a.compraId),
      monto: Number(a.monto),
    }));
    const fotoComprobanteKey = req.file
      ? await subirFotoComprobantePago(req.file.buffer, req.file.mimetype)
      : undefined;
    const montoEntregado =
      req.body.montoEntregado !== undefined && req.body.montoEntregado !== '' ? Number(req.body.montoEntregado) : undefined;
    const resultado = await registrarPagoMultiCompra(
      req.params.id,
      asignacionesNormalizadas,
      metodoPago,
      req.usuario!.id,
      fotoComprobanteKey,
      montoEntregado,
      req.body.usarSaldoAFavor === 'true'
    );
    res.status(201).json(resultado);
  } catch (err) {
    if (errorComprobantePagoCompra(err, res)) return;
    if (err instanceof MontoPagoCompraInvalidoError || err instanceof SaldoAFavorProveedorInsuficienteError) {
      return res.status(400).json({ error: err.message, code: 'MONTO_INVALIDO' });
    }
    if (err instanceof SaldoBancoInsuficienteError) {
      return res.status(400).json({ error: err.message, code: 'SALDO_BANCO_INSUFICIENTE' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al registrar el pago repartido entre facturas' });
  }
});

router.get('/compras/pendientes', requierePermiso('puedeVerCarteraGeneral'), async (_req, res) => {
  try {
    const pendientes = await facturasPendientes();
    res.json(pendientes);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar facturas pendientes' });
  }
});

router.get('/proveedores/saldos-a-favor', requierePermiso('puedeVerCarteraGeneral'), async (_req, res) => {
  try {
    res.json(await proveedoresConSaldoAFavor());
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar los saldos a favor de proveedores' });
  }
});

router.get('/compras/historial', requierePermiso('puedeVerCostos'), async (req, res) => {
  try {
    const compras = await listarHistorialCompras({
      periodo: req.query.periodo as string | undefined,
      desde: req.query.desde as string | undefined,
      hasta: req.query.hasta as string | undefined,
      proveedorId: req.query.proveedorId as string | undefined,
      estadoPago: req.query.estadoPago as string | undefined,
      productoId: req.query.productoId as string | undefined,
    });
    res.json(compras);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar el historial de compras' });
  }
});

router.get('/compras/:id', requierePermiso('puedeVerCostos'), async (req, res) => {
  try {
    const compra = await obtenerDetalleCompra(req.params.id);
    res.json(compra);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al obtener el detalle de la compra' });
  }
});

router.post('/compras/:id/cancelar', async (req, res) => {
  try {
    const { telefono, pin } = req.body || {};
    const compra = await cancelarCompra(
      req.params.id,
      req.usuario!.id,
      telefono && pin ? { telefono, pin } : undefined
    );
    res.json(compra);
  } catch (err) {
    if (err instanceof CompraYaCanceladaError) {
      return res.status(409).json({ error: err.message, code: 'COMPRA_YA_CANCELADA' });
    }
    if (err instanceof CompraConMercanciaVendidaError) {
      return res.status(409).json({ error: err.message, code: 'MERCANCIA_YA_VENDIDA' });
    }
    if (err instanceof AutorizacionCancelacionCompraInvalidaError) {
      return res.status(403).json({ error: err.message, code: 'REQUIERE_AUTORIZACION' });
    }
    if (err instanceof SaldoAFavorProveedorYaUsadoError) {
      return res.status(409).json({ error: err.message, code: 'SALDO_FAVOR_YA_USADO' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al cancelar la compra' });
  }
});

router.post('/compras/:id/corregir-a-credito', requierePermiso('puedeRegistrarCompras'), async (req, res) => {
  try {
    const compra = await corregirCompraAContadoCredito(req.params.id);
    res.json(compra);
  } catch (err) {
    if (err instanceof CompraYaCanceladaError) {
      return res.status(409).json({ error: err.message, code: 'COMPRA_YA_CANCELADA' });
    }
    if (err instanceof CompraNoEsDeHoyError) {
      return res.status(409).json({ error: err.message, code: 'COMPRA_NO_ES_DE_HOY' });
    }
    if (err instanceof CorteYaHechoError) {
      return res.status(409).json({ error: err.message, code: 'CORTE_YA_HECHO' });
    }
    if (err instanceof SaldoAFavorProveedorYaUsadoError) {
      return res.status(409).json({ error: err.message, code: 'SALDO_FAVOR_YA_USADO' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al corregir la compra' });
  }
});

router.get('/compras/:id/pagos', requierePermiso('puedeVerCarteraGeneral'), async (req, res) => {
  try {
    const pagos = await pagosCompra(req.params.id);
    res.json(pagos);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar los pagos de la compra' });
  }
});

router.get('/compras/pagos/:pagoId/comprobante', requierePermiso('puedeVerCarteraGeneral'), async (req, res) => {
  try {
    const pago = await obtenerPagoCompraPorId(req.params.pagoId);
    if (!pago.fotoComprobanteKey) {
      return res.status(404).json({ error: 'Este pago no tiene foto de comprobante.' });
    }
    const { cuerpo, contentType } = await descargarFotoComprobantePago(pago.fotoComprobanteKey);
    if (contentType) res.setHeader('Content-Type', contentType);
    (cuerpo as any).pipe(res);
  } catch (err) {
    if (errorComprobantePagoCompra(err, res)) return;
    console.error(err);
    res.status(500).json({ error: 'Error al obtener el comprobante' });
  }
});

router.get('/proveedores/:proveedorId/pagos', requierePermiso('puedeVerCarteraGeneral'), async (req, res) => {
  try {
    const grupos = await pagosProveedorAgrupados(req.params.proveedorId);
    res.json(grupos);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar los pagos del proveedor' });
  }
});

router.post('/compras/grupos-pago/:grupoKey/cancelar', requierePermiso('puedeRegistrarCompras'), async (req, res) => {
  try {
    const { telefono, pin } = req.body || {};
    const resultado = await cancelarGrupoPagoCompra(
      req.params.grupoKey,
      req.usuario!.id,
      telefono && pin ? { telefono, pin } : undefined
    );
    res.json(resultado);
  } catch (err) {
    if (err instanceof PagoCompraYaCanceladoError) {
      return res.status(409).json({ error: err.message, code: 'PAGO_YA_CANCELADO' });
    }
    if (err instanceof AutorizacionCancelacionPagoCompraInvalidaError) {
      return res.status(403).json({ error: err.message, code: 'REQUIERE_AUTORIZACION' });
    }
    if (err instanceof SaldoAFavorProveedorYaUsadoError) {
      return res.status(409).json({ error: err.message, code: 'SALDO_FAVOR_YA_USADO' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al cancelar el pago' });
  }
});

router.post('/compras/:compraId/pagos/:pagoId/cancelar', requierePermiso('puedeRegistrarCompras'), async (req, res) => {
  try {
    const { telefono, pin } = req.body || {};
    const pago = await cancelarPagoCompra(
      req.params.pagoId,
      req.usuario!.id,
      telefono && pin ? { telefono, pin } : undefined
    );
    res.json(pago);
  } catch (err) {
    if (err instanceof PagoCompraYaCanceladoError) {
      return res.status(409).json({ error: err.message, code: 'PAGO_YA_CANCELADO' });
    }
    if (err instanceof AutorizacionCancelacionPagoCompraInvalidaError) {
      return res.status(403).json({ error: err.message, code: 'REQUIERE_AUTORIZACION' });
    }
    if (err instanceof SaldoAFavorProveedorYaUsadoError) {
      return res.status(409).json({ error: err.message, code: 'SALDO_FAVOR_YA_USADO' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al cancelar el pago' });
  }
});

// ---------- CORRECCIONES DE CAPTURA ----------
// Cambiar el producto (o el costo, en compras) de un renglon ya registrado
// sin cancelar. Siempre con telefono+PIN de un administrador.

function responderErrorCorreccion(res: any, err: unknown, accion: string) {
  if (err instanceof AutorizacionCorreccionInvalidaError) {
    return res.status(403).json({ error: err.message, code: 'REQUIERE_AUTORIZACION' });
  }
  if (err instanceof StockInsuficienteCorreccionError) {
    return res.status(409).json({ error: err.message, code: 'STOCK_INSUFICIENTE' });
  }
  if (err instanceof CorreccionInvalidaError) {
    return res.status(400).json({ error: err.message, code: 'CORRECCION_INVALIDA' });
  }
  if ((err as any)?.code === 'P2025') {
    return res.status(404).json({ error: 'No se encontró lo que se quiere corregir.' });
  }
  console.error(err);
  return res.status(500).json({ error: `Error al corregir ${accion}` });
}

router.post('/compras/:id/renglones/:loteId/corregir', requierePermiso('puedeRegistrarCompras'), async (req, res) => {
  try {
    const { varianteId, costoUnitario, telefono, pin } = req.body || {};
    const detalle = await corregirRenglonCompra({
      compraId: req.params.id,
      loteId: req.params.loteId,
      varianteId: varianteId || undefined,
      costoUnitario: costoUnitario === undefined || costoUnitario === null || costoUnitario === '' ? undefined : Number(costoUnitario),
      solicitadoPorId: req.usuario!.id,
      autorizacion: telefono && pin ? { telefono, pin } : undefined,
    });
    await registrarEvento(req, 'compra.corregida', { objetivo: req.params.id, detalle });
    res.json(detalle);
  } catch (err) {
    responderErrorCorreccion(res, err, 'la compra');
  }
});

router.post('/ventas/:id/renglones/:itemId/corregir', async (req, res) => {
  try {
    const { varianteId, telefono, pin } = req.body || {};
    if (!varianteId) return res.status(400).json({ error: 'Falta el producto correcto.' });
    const detalle = await corregirRenglonVenta({
      ventaId: req.params.id,
      ventaItemId: req.params.itemId,
      varianteId,
      solicitadoPorId: req.usuario!.id,
      autorizacion: telefono && pin ? { telefono, pin } : undefined,
    });
    await registrarEvento(req, 'venta.corregida', { objetivo: req.params.id, detalle });
    res.json(detalle);
  } catch (err) {
    responderErrorCorreccion(res, err, 'la nota');
  }
});

// ---------- INVENTARIO ----------

router.get('/inventario/lotes/:varianteId', async (req, res) => {
  try {
    const lotes = await lotesDeVariante(req.params.varianteId);
    res.json(lotes);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar los lotes' });
  }
});

router.post('/inventario/ajustes', async (req, res) => {
  try {
    // solicitadoPorId ya no viene del body: siempre es quien esta logueado.
    const ajuste = await crearAjusteInventario({ ...req.body, solicitadoPorId: req.usuario!.id });
    res.status(201).json(ajuste);
  } catch (err) {
    if (err instanceof AutorizacionInvalidaError) {
      return res.status(403).json({ error: err.message, code: 'REQUIERE_AUTORIZACION' });
    }
    if (err instanceof StockInsuficienteParaAjusteError) {
      return res.status(409).json({ error: err.message, code: 'STOCK_INSUFICIENTE' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al registrar el ajuste' });
  }
});

router.get('/inventario/ajustes/:id', requierePermiso('puedeVerCostos'), async (req, res) => {
  try {
    const ajuste = await obtenerAjustePorId(req.params.id);
    res.json(ajuste);
  } catch (err) {
    console.error(err);
    res.status(404).json({ error: 'Ajuste no encontrado' });
  }
});

router.get('/inventario/movimientos', requierePermiso('puedeVerCostos'), async (req, res) => {
  try {
    const reporte = await detalleMovimientosInventario({
      periodo: req.query.periodo as string | undefined,
      desde: req.query.desde as string | undefined,
      hasta: req.query.hasta as string | undefined,
      productoId: req.query.productoId as string | undefined,
    });
    res.json(reporte);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar movimientos' });
  }
});

router.get('/inventario/antiguedad-stock', requierePermiso('puedeVerCostos'), async (_req, res) => {
  try {
    const reporte = await reporteAntiguedadStock();
    res.json(reporte);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar la antigüedad del stock' });
  }
});

router.get('/analitica/clasificacion-clientes', requierePermiso('puedeVerCarteraGeneral'), async (_req, res) => {
  try {
    res.json(await clasificacionClientes());
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar la clasificación de clientes' });
  }
});

router.get('/analitica/clientes-en-riesgo', requierePermiso('puedeVerCarteraGeneral'), async (_req, res) => {
  try {
    const reporte = await clientesEnRiesgo();
    res.json(reporte);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar la analítica de ventas' });
  }
});

// ---------- CORTE DIARIO ----------

// El vendedor no ve bancos (ni cuanto lleva el sistema, ni lo capturado)
// ni "que tan bien le fue al negocio" (utilidad, inventario, balanza),
// aunque tenga el permiso de ver utilidad. Solo el administrador.
function ocultarBancoSiNoEsAdmin<T extends Record<string, any>>(req: any, dato: T): T {
  if (req.usuario!.rolBase === 'administrador') return dato;
  const {
    saldoBancoSistema, saldoBancoContado, balanzaTotal, balanzaAyer, balanzaEsperada, diferenciaCuadre,
    utilidadDia, gastosDia, valorInventario, bancoEsperado, balanzaSinConteo, ...resto
  } = dato;
  if (resto.corteExistente) {
    const { saldoBancoContado: _b, balanzaTotal: _t, utilidadDia: _u, valorInventario: _v, ...corte } = resto.corteExistente;
    (resto as any).corteExistente = corte;
  }
  return resto as T;
}

function numeroOpcional(valor: unknown): number | null {
  if (valor === null || valor === undefined || valor === '') return null;
  const n = Number(valor);
  return Number.isFinite(n) ? n : null;
}

function ocultarUtilidadSiNoTienePermiso<T extends Record<string, any>>(req: any, dato: T): T {
  const puedeVer = req.usuario!.rolBase === 'administrador' || req.usuario!.permisos?.puedeVerUtilidad;
  if (puedeVer) return dato;
  const { utilidadDia, gastosDia, valorInventario, balanzaTotal, balanzaAyer, balanzaEsperada, diferenciaCuadre, balanzaSinConteo, ...resto } = dato;
  return resto as T;
}

router.get('/corte', async (req, res) => {
  try {
    const fecha = req.query.fecha ? fechaLocalDesdeString(req.query.fecha as string) : new Date();
    const corte = await corteDelDia(fecha, req.usuario!);
    res.json(ocultarBancoSiNoEsAdmin(req, ocultarUtilidadSiNoTienePermiso(req, corte)));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al armar el corte del dia' });
  }
});

router.post('/corte/caja', async (req, res) => {
  try {
    const { efectivoContado, saldoBancoContado, fecha, observacion, efectivoCuadra } = req.body;
    const esAdmin = req.usuario!.rolBase === 'administrador';

    // Casilla obligatoria: el que guarda el corte confirma si el efectivo
    // de la liquidacion cuadra. Si no cuadra, tiene que explicar por que.
    if (typeof efectivoCuadra !== 'boolean') {
      return res.status(400).json({ error: 'Marca si el efectivo de la liquidación cuadra o no.' });
    }
    if (!efectivoCuadra && !String(observacion ?? '').trim()) {
      return res.status(400).json({ error: 'Si el efectivo no cuadra, escribe en la observación por qué.' });
    }

    // Elegir una fecha distinta a "hoy" es para casos especiales (como
    // capturar el punto de partida de ayer al arrancar el sistema) --
    // solo el administrador puede hacerlo.
    if (fecha && req.usuario!.rolBase !== 'administrador') {
      return res.status(403).json({ error: 'Solo un administrador puede capturar un corte con otra fecha.' });
    }

    // registradoPorId ya no viene del body: siempre es quien esta logueado.
    const corte = await guardarCorteCaja(
      req.usuario!.id,
      Number(efectivoContado),
      // El vendedor no captura banco: queda pendiente para el administrador.
      esAdmin ? numeroOpcional(saldoBancoContado) : null,
      fecha ? fechaLocalDesdeString(fecha) : undefined,
      observacion,
      efectivoCuadra,
      req.usuario!.nombre
    );
    res.status(201).json(corte);
  } catch (err) {
    if (err instanceof CorteYaExisteError) {
      return res.status(409).json({ error: err.message, code: 'CORTE_YA_EXISTE' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al guardar el corte de caja' });
  }
});

router.get('/corte/historial', async (req, res) => {
  try {
    const cortes = await listarCortes();
    const resultado = cortes.map((c) => ocultarBancoSiNoEsAdmin(req, ocultarUtilidadSiNoTienePermiso(req, c)));
    res.json(resultado);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar el historico de cortes' });
  }
});

// Editar un corte pasado (corregir el conteo) es sensible -- solo administrador.
router.put('/corte/caja/:id', requiereAdmin, async (req, res) => {
  try {
    const { efectivoContado, saldoBancoContado, observacion } = req.body;
    const corte = await actualizarCorteCaja(
      req.params.id,
      Number(efectivoContado),
      numeroOpcional(saldoBancoContado),
      observacion,
      req.usuario!.nombre
    );
    res.json(corte);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al actualizar el corte de caja' });
  }
});

// Paso 1 (corregir): modificar el conteo de efectivo, la casilla "cuadra"
// y la observacion mientras el administrador no complete el corte.
router.patch('/corte/caja/:id/conteo', async (req, res) => {
  try {
    const { efectivoContado, efectivoCuadra, observacion } = req.body;
    const efectivo = Number(efectivoContado);
    if (!Number.isFinite(efectivo)) return res.status(400).json({ error: 'Escribe el efectivo contado.' });
    if (typeof efectivoCuadra !== 'boolean') {
      return res.status(400).json({ error: 'Marca si el efectivo de la liquidación cuadra o no.' });
    }
    if (!efectivoCuadra && !String(observacion ?? '').trim()) {
      return res.status(400).json({ error: 'Si el efectivo no cuadra, escribe en la observación por qué.' });
    }
    const corte = await modificarConteoCorte(req.params.id, efectivo, efectivoCuadra, String(observacion ?? ''));
    res.json({ id: corte.id });
  } catch (err) {
    if (err instanceof CorteCompletadoError) return res.status(409).json({ error: err.message, code: 'CORTE_COMPLETADO' });
    console.error(err);
    res.status(500).json({ error: 'No se pudo modificar el corte' });
  }
});

// Paso 2: el administrador captura el banco y completa el corte.
router.post('/corte/caja/:id/completar', requiereAdmin, async (req, res) => {
  try {
    const banco = numeroOpcional(req.body?.saldoBancoContado);
    if (banco === null) return res.status(400).json({ error: 'Captura el saldo en banco para completar el corte.' });
    const corte = await completarCorte(req.params.id, banco, req.usuario!.nombre);
    res.json({ id: corte.id });
  } catch (err) {
    if (err instanceof CorteCompletadoError) return res.status(409).json({ error: err.message, code: 'CORTE_COMPLETADO' });
    console.error(err);
    res.status(500).json({ error: 'No se pudo completar el corte' });
  }
});

router.delete('/corte/caja/:id', requiereAdmin, async (req, res) => {
  try {
    await eliminarCorteCaja(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al eliminar el corte de caja' });
  }
});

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

// ---------- PROSPECTOS ----------

// Toma del body solo los campos editables de un prospecto; "proximoContacto"
// llega como "YYYY-MM-DD" (o vacio/null para quitar el seguimiento).
function datosProspectoDesdeBody(body: Record<string, unknown>): DatosProspecto {
  const datos: DatosProspecto = {};
  for (const campo of ['nombre', 'origen', 'nivelInteres', 'estado'] as const) {
    if (body[campo] !== undefined) datos[campo] = String(body[campo]);
  }
  for (const campo of ['nombreContacto', 'telefono', 'colonia', 'ciudad', 'googleMapsUrl', 'interes', 'motivoContacto', 'motivoDescarte'] as const) {
    if (body[campo] !== undefined) datos[campo] = body[campo] === null ? null : String(body[campo]);
  }
  if (body.proximoContacto !== undefined) {
    datos.proximoContacto = body.proximoContacto ? fechaLocalDesdeString(String(body.proximoContacto)) : null;
  }
  return datos;
}

function responderErrorProspecto(err: unknown, res: import('express').Response, mensaje: string) {
  if (err instanceof DatoProspectoInvalidoError || err instanceof ProspectoYaConvertidoError) {
    return res.status(400).json({ error: err.message });
  }
  if (err instanceof NotaProspectoAjenaError) {
    return res.status(403).json({ error: err.message });
  }
  if ((err as { code?: string })?.code === 'P2025') {
    return res.status(404).json({ error: 'No se encontró el prospecto.' });
  }
  console.error(err);
  return res.status(500).json({ error: mensaje });
}

router.get('/prospectos', async (req, res) => {
  try {
    res.json(await listarProspectos((req.query.estado as string) || 'activo'));
  } catch (err) {
    responderErrorProspecto(err, res, 'Error al cargar los prospectos');
  }
});

// IMPORTANTE: antes de '/prospectos/:id' para que "hoy" no se tome como id.
router.get('/prospectos/hoy', async (_req, res) => {
  try {
    res.json(await prospectosPorContactarHoy());
  } catch (err) {
    responderErrorProspecto(err, res, 'Error al cargar los seguimientos de hoy');
  }
});

router.get('/prospectos/:id', async (req, res) => {
  try {
    res.json(await obtenerProspecto(req.params.id));
  } catch (err) {
    responderErrorProspecto(err, res, 'Error al cargar el prospecto');
  }
});

router.post('/prospectos', async (req, res) => {
  try {
    const datos = datosProspectoDesdeBody(req.body);
    const notaInicial = typeof req.body.notaInicial === 'string' ? req.body.notaInicial : undefined;
    res.status(201).json(await crearProspecto({ ...datos, notaInicial }, req.usuario!.id));
  } catch (err) {
    responderErrorProspecto(err, res, 'Error al guardar el prospecto');
  }
});

router.put('/prospectos/:id', async (req, res) => {
  try {
    res.json(await actualizarProspecto(req.params.id, datosProspectoDesdeBody(req.body)));
  } catch (err) {
    responderErrorProspecto(err, res, 'Error al actualizar el prospecto');
  }
});

router.post('/prospectos/:id/notas', async (req, res) => {
  try {
    const { tipo, texto, proximoContacto, motivoContacto } = req.body;
    res.status(201).json(
      await agregarNotaProspecto(
        req.params.id,
        {
          tipo: String(tipo || 'nota'),
          texto: typeof texto === 'string' ? texto : '',
          ...(proximoContacto !== undefined
            ? { proximoContacto: proximoContacto ? fechaLocalDesdeString(String(proximoContacto)) : null }
            : {}),
          motivoContacto: motivoContacto ? String(motivoContacto) : null,
        },
        req.usuario!.id
      )
    );
  } catch (err) {
    responderErrorProspecto(err, res, 'Error al guardar la nota');
  }
});

router.delete('/prospectos/notas/:notaId', async (req, res) => {
  try {
    await eliminarNotaProspecto(req.params.notaId, req.usuario!.id, req.usuario!.rolBase === 'administrador');
    res.status(204).end();
  } catch (err) {
    responderErrorProspecto(err, res, 'Error al borrar la nota');
  }
});

router.post('/prospectos/:id/convertir', async (req, res) => {
  try {
    const telefono = typeof req.body.telefono === 'string' ? req.body.telefono : undefined;
    res.json(await convertirProspectoEnCliente(req.params.id, telefono, req.usuario!.id));
  } catch (err) {
    responderErrorProspecto(err, res, 'Error al convertir el prospecto en cliente');
  }
});

router.delete('/prospectos/:id', requiereAdmin, async (req, res) => {
  try {
    await eliminarProspecto(req.params.id);
    res.status(204).end();
  } catch (err) {
    responderErrorProspecto(err, res, 'Error al eliminar el prospecto');
  }
});

router.get('/pendientes', async (req, res) => {
  try {
    const pendientes = await listarPendientes(req.query.incluirHechos === 'true');
    res.json(pendientes);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar los pendientes' });
  }
});

router.get('/pendientes/hoy', async (req, res) => {
  try {
    const pendientes = await listarPendientesDeHoy(typeof req.query.fecha === 'string' ? req.query.fecha : undefined);
    res.json(pendientes);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar los pendientes de hoy' });
  }
});

router.post('/pendientes', async (req, res) => {
  try {
    const { concepto, fecha, notas, clienteId } = req.body;
    if (!concepto || !String(concepto).trim()) {
      return res.status(400).json({ error: 'El concepto es obligatorio' });
    }
    if (!fecha) {
      return res.status(400).json({ error: 'La fecha es obligatoria' });
    }
    const pendiente = await crearPendiente(
      String(concepto).trim(),
      fechaLocalDesdeString(fecha),
      req.usuario!.id,
      notas ? String(notas) : undefined,
      clienteId ? String(clienteId) : undefined
    );
    res.status(201).json(pendiente);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al crear el pendiente' });
  }
});

router.put('/pendientes/:id', async (req, res) => {
  try {
    const { hecho, concepto, fecha, notas, clienteId } = req.body;
    const datos: { hecho?: boolean; concepto?: string; fecha?: Date; notas?: string; clienteId?: string | null } = {};
    if (hecho !== undefined) datos.hecho = !!hecho;
    if (concepto !== undefined) datos.concepto = String(concepto);
    if (fecha !== undefined) datos.fecha = fechaLocalDesdeString(fecha);
    if (notas !== undefined) datos.notas = String(notas);
    if (clienteId !== undefined) datos.clienteId = clienteId ? String(clienteId) : null;
    const pendiente = await actualizarPendiente(req.params.id, datos);
    res.json(pendiente);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al actualizar el pendiente' });
  }
});

router.delete('/pendientes/:id', async (req, res) => {
  try {
    await eliminarPendiente(req.params.id);
    res.status(204).send();
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al eliminar el pendiente' });
  }
});

router.get('/push/vapid-public-key', async (_req, res) => {
  const key = obtenerVapidPublicKey();
  if (!key) return res.status(503).json({ error: 'Las notificaciones push no estan configuradas' });
  res.json({ publicKey: key });
});

router.post('/push/suscribirse', async (req, res) => {
  try {
    const { endpoint, keys } = req.body;
    if (!endpoint || !keys?.p256dh || !keys?.auth) {
      return res.status(400).json({ error: 'Suscripcion invalida' });
    }
    await guardarSuscripcionPush(req.usuario!.id, { endpoint, keys });
    res.status(204).send();
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'No se pudo guardar la suscripcion' });
  }
});

router.post('/push/desuscribirse', async (req, res) => {
  try {
    const { endpoint } = req.body;
    if (!endpoint) return res.status(400).json({ error: 'Falta el endpoint' });
    await eliminarSuscripcionPush(endpoint);
    res.status(204).send();
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'No se pudo eliminar la suscripcion' });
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

router.get('/historial/ventas', async (req, res) => {
  try {
    const ventas = await listarHistorialVentas(
      {
        periodo: req.query.periodo as string | undefined,
        desde: req.query.desde as string | undefined,
        hasta: req.query.hasta as string | undefined,
        clienteId: req.query.clienteId as string | undefined,
        productoId: req.query.productoId as string | undefined,
        metodoPago: req.query.metodoPago as string | undefined,
        incluirCanceladas: req.query.incluirCanceladas === 'true',
      },
      req.usuario!
    );
    res.json(ventas);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar el historial de ventas' });
  }
});

// ---------- CARTERA ----------

// Detalle de cobranza: pagos de clientes recibidos en un periodo, con la
// nota a la que se aplico cada uno.
router.get('/cobranza/pagos', requierePermiso('puedeVerCarteraGeneral'), async (req, res) => {
  try {
    const pagos = await listarPagosRecibidos({
      periodo: req.query.periodo as string | undefined,
      desde: req.query.desde as string | undefined,
      hasta: req.query.hasta as string | undefined,
      clienteId: req.query.clienteId as string | undefined,
      metodoPago: req.query.metodoPago as string | undefined,
      incluirCancelados: req.query.incluirCancelados === 'true',
    });
    res.json(pagos);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar los pagos recibidos' });
  }
});

router.get('/cartera/clientes', requierePermiso('puedeVerCarteraGeneral'), async (_req, res) => {
  try {
    const resumen = await resumenCarteraClientes();
    res.json(resumen);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar cartera de clientes' });
  }
});

router.get('/cartera/vencida', requierePermiso('puedeVerCarteraGeneral'), async (_req, res) => {
  try {
    res.json(await resumenCarteraVencida());
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar la cartera vencida' });
  }
});

// Sacar una nota de cartera vencida a mano ({ vencida: false }) o
// regresarla ({ vencida: true }).
router.patch('/cartera/notas/:ventaId/vencida', requierePermiso('puedeVerCarteraGeneral'), async (req, res) => {
  try {
    if (typeof req.body?.vencida !== 'boolean') return res.status(400).json({ error: 'Falta indicar si la nota va o no en vencida' });
    res.json(await cambiarNotaVencida(req.params.ventaId, req.body.vencida));
  } catch (err: any) {
    if (err?.message === 'NOTA_NO_ENCONTRADA') return res.status(404).json({ error: 'No se encontró la nota' });
    if (err?.message === 'NOTA_NO_VENCIDA') return res.status(400).json({ error: 'Esta nota no tiene más de 1 año ni es saldo heredado' });
    console.error(err);
    res.status(500).json({ error: 'No se pudo cambiar la nota' });
  }
});

router.get('/cartera/notas-antiguas', requierePermiso('puedeVerCarteraGeneral'), async (_req, res) => {
  try {
    const notas = await notasAntiguas();
    res.json(notas);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar notas antiguas' });
  }
});

router.get('/cartera/clientes/:clienteId/notas', requierePermiso('puedeVerCarteraGeneral'), async (req, res) => {
  try {
    const incluirPagadas = req.query.incluirPagadas === 'true';
    const notas = await notasClienteCredito(req.params.clienteId, incluirPagadas);
    res.json(notas);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar las notas del cliente' });
  }
});

// multipart/form-data: "asignaciones"/"pagos" viajan como texto JSON, mas
// un archivo "foto" opcional -- solo obligatorio si alguno de los pagos
// es por transferencia (ver registrarPagoMultiNota).
router.post('/cartera/clientes/:clienteId/pagos', requierePermiso('puedeRegistrarPagos'), subidaComprobante.single('foto'), async (req, res) => {
  try {
    const asignacionesCrudo = typeof req.body.asignaciones === 'string' ? JSON.parse(req.body.asignaciones) : req.body.asignaciones;
    const pagosCrudo = typeof req.body.pagos === 'string' ? JSON.parse(req.body.pagos) : req.body.pagos;
    const { metodoPago } = req.body;
    if (!Array.isArray(asignacionesCrudo) || asignacionesCrudo.length === 0) {
      return res.status(400).json({ error: 'Debes enviar al menos una asignacion de pago', code: 'MONTO_INVALIDO' });
    }
    const asignacionesNormalizadas = asignacionesCrudo.map((a: any) => ({
      ventaId: String(a.ventaId),
      monto: Number(a.monto),
    }));
    // Compatibilidad: acepta tanto {metodoPago} (un solo metodo para todo
    // el pago) como {pagos: [{monto, metodoPago}, ...]} (repartido).
    const pagosNormalizados: { monto: number; metodoPago: string; fotoComprobanteKey?: string }[] = Array.isArray(pagosCrudo)
      ? pagosCrudo.map((p: any) => ({ monto: Number(p.monto), metodoPago: p.metodoPago }))
      : [{ monto: asignacionesNormalizadas.reduce((acc, a) => acc + a.monto, 0), metodoPago }];

    // Ver comentario equivalente en POST /ventas/:id/pagos -- no subir si
    // ningun pago repartido en realidad es por transferencia.
    if (req.file && pagosNormalizados.some((p) => p.metodoPago === 'transferencia' && p.monto > 0)) {
      const fotoComprobanteKey = await subirFotoComprobantePago(req.file.buffer, req.file.mimetype);
      for (const p of pagosNormalizados) {
        if (p.metodoPago === 'transferencia') p.fotoComprobanteKey = fotoComprobanteKey;
      }
    }

    const resultado = await registrarPagoMultiNota(
      req.params.clienteId,
      asignacionesNormalizadas,
      pagosNormalizados,
      req.usuario!.id
    );
    res.status(201).json(resultado);
  } catch (err) {
    if (err instanceof MontoPagoInvalidoError) {
      return res.status(400).json({ error: err.message, code: 'MONTO_INVALIDO' });
    }
    if (err instanceof SaldoAFavorInsuficienteError) {
      return res.status(400).json({ error: err.message, code: 'SALDO_A_FAVOR_INSUFICIENTE' });
    }
    if (err instanceof ComprobantePagoRequeridoError) {
      return res.status(400).json({ error: err.message, code: 'FOTO_REQUERIDA' });
    }
    if (err instanceof TipoFotoInvalidoError) {
      return res.status(400).json({ error: err.message, code: 'FOTO_INVALIDA' });
    }
    if (err instanceof BackupNoConfiguradoError) {
      return res.status(500).json({
        error: 'El almacenamiento de fotos de comprobante no esta configurado. Avisa al administrador del sistema.',
        code: 'ALMACENAMIENTO_NO_CONFIGURADO',
      });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al registrar el pago repartido entre notas' });
  }
});

router.get('/cartera/comprobante-pago/:grupoPagoId', requierePermiso('puedeVerCarteraGeneral'), async (req, res) => {
  try {
    const comprobante = await obtenerComprobantePagoPorGrupo(req.params.grupoPagoId);
    res.json(comprobante);
  } catch (err) {
    if (err instanceof ComprobantePagoNoEncontradoError) {
      return res.status(404).json({ error: err.message, code: 'COMPROBANTE_NO_ENCONTRADO' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al reconstruir el comprobante' });
  }
});

router.get('/cartera/clientes/:clienteId/pagos', requierePermiso('puedeVerCarteraGeneral'), async (req, res) => {
  try {
    const grupos = await pagosClienteAgrupados(req.params.clienteId);
    res.json(grupos);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar los pagos del cliente' });
  }
});

router.post('/cartera/grupos-pago/:grupoKey/cancelar', requierePermiso('puedeRegistrarPagos'), async (req, res) => {
  try {
    const { telefono, pin } = req.body || {};
    const resultado = await cancelarGrupoPago(
      req.params.grupoKey,
      req.usuario!.id,
      telefono && pin ? { telefono, pin } : undefined
    );
    res.json(resultado);
  } catch (err) {
    if (err instanceof PagoYaCanceladoError) {
      return res.status(409).json({ error: err.message, code: 'PAGO_YA_CANCELADO' });
    }
    if (err instanceof AutorizacionCancelacionPagoInvalidaError) {
      return res.status(403).json({ error: err.message, code: 'REQUIERE_AUTORIZACION' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al cancelar el pago' });
  }
});

router.get('/ventas/:id/pagos', requierePermiso('puedeVerCarteraGeneral'), async (req, res) => {
  try {
    const pagos = await pagosVenta(req.params.id);
    res.json(pagos);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al consultar los pagos de la venta' });
  }
});

// multipart/form-data: "pagos" viaja como texto JSON (multer no parsea
// JSON en el body), mas un archivo "foto" opcional -- solo obligatorio
// si alguno de los pagos es por transferencia (ver registrarPagoVenta).
router.post('/ventas/:id/pagos', requierePermiso('puedeRegistrarPagos'), subidaComprobante.single('foto'), async (req, res) => {
  try {
    // Compatibilidad: acepta tanto {monto, metodoPago} (un solo metodo)
    // como {pagos: [{monto, metodoPago}, ...]} (repartido en varios), y
    // "pagos" como JSON ya parseado (fetch normal) o como string (FormData).
    const pagosCrudo = typeof req.body.pagos === 'string' ? JSON.parse(req.body.pagos) : req.body.pagos;
    const pagos: { monto: number; metodoPago: string; fotoComprobanteKey?: string }[] = Array.isArray(pagosCrudo)
      ? pagosCrudo.map((p: any) => ({ monto: Number(p.monto), metodoPago: p.metodoPago }))
      : [{ monto: Number(req.body.monto), metodoPago: req.body.metodoPago }];

    // Solo se sube la foto si en verdad hace falta -- un archivo que haya
    // quedado seleccionado en el formulario de una transferencia que
    // luego se puso en $0 no debe subirse ni bloquear un pago 100% en
    // efectivo (ni gastar una subida a R2 de balde).
    if (req.file && pagos.some((p) => p.metodoPago === 'transferencia' && p.monto > 0)) {
      const fotoComprobanteKey = await subirFotoComprobantePago(req.file.buffer, req.file.mimetype);
      for (const p of pagos) {
        if (p.metodoPago === 'transferencia') p.fotoComprobanteKey = fotoComprobanteKey;
      }
    }

    const pago = await registrarPagoVenta(req.params.id, pagos, req.usuario!.id);
    res.status(201).json(pago);
  } catch (err) {
    if (err instanceof MontoPagoInvalidoError) {
      return res.status(400).json({ error: err.message, code: 'MONTO_INVALIDO' });
    }
    if (err instanceof SaldoAFavorInsuficienteError) {
      return res.status(400).json({ error: err.message, code: 'SALDO_A_FAVOR_INSUFICIENTE' });
    }
    if (err instanceof ComprobantePagoRequeridoError) {
      return res.status(400).json({ error: err.message, code: 'FOTO_REQUERIDA' });
    }
    if (err instanceof TipoFotoInvalidoError) {
      return res.status(400).json({ error: err.message, code: 'FOTO_INVALIDA' });
    }
    if (err instanceof BackupNoConfiguradoError) {
      return res.status(500).json({
        error: 'El almacenamiento de fotos de comprobante no esta configurado. Avisa al administrador del sistema.',
        code: 'ALMACENAMIENTO_NO_CONFIGURADO',
      });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al registrar el pago de la venta' });
  }
});

// Foto del comprobante de una transferencia cobrada AL HACER LA VENTA: el
// cobro se guarda como siempre (JSON, funciona sin conexion) y despues se
// sube la foto aparte. Solo la puede subir quien hizo la venta o quien
// puede registrar pagos, y solo a pagos que todavia no tienen foto.
router.post('/ventas/:id/comprobante-transferencia', subidaComprobante.single('foto'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Falta la foto del comprobante.', code: 'FOTO_REQUERIDA' });
    const venta = await obtenerVendedorDeVenta(req.params.id);
    if (!venta) return res.status(404).json({ error: 'No se encontró la nota.' });
    const usuario = req.usuario!;
    const puede = usuario.rolBase === 'administrador' || usuario.permisos?.puedeRegistrarPagos || venta.vendedorId === usuario.id;
    if (!puede) return res.status(403).json({ error: 'No tienes permiso para hacer esto' });

    const pagos = await pagosSinComprobante({ ventaId: req.params.id });
    if (pagos.length === 0) {
      return res.status(409).json({ error: 'Esta nota no tiene pagos por transferencia sin foto.', code: 'SIN_PAGOS_SIN_FOTO' });
    }
    const key = await subirFotoComprobantePago(req.file.buffer, req.file.mimetype);
    const actualizados = await adjuntarComprobanteAPagos(pagos.map((p) => p.id), key);
    res.json({ actualizados });
  } catch (err) {
    responderErrorFotoPago(res, err);
  }
});

// Agregar despues la foto a un pago por transferencia que no la tiene
// (ventas sin conexion, o de antes de pedir la foto en el cobro).
router.post('/ventas/pagos/:pagoId/comprobante', requierePermiso('puedeRegistrarPagos'), subidaComprobante.single('foto'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Falta la foto del comprobante.', code: 'FOTO_REQUERIDA' });
    const pagos = await pagosSinComprobante({ pagoId: req.params.pagoId });
    if (pagos.length === 0) {
      return res.status(409).json({ error: 'Este pago ya tiene foto o no es una transferencia vigente.', code: 'SIN_PAGOS_SIN_FOTO' });
    }
    const key = await subirFotoComprobantePago(req.file.buffer, req.file.mimetype);
    const actualizados = await adjuntarComprobanteAPagos(pagos.map((p) => p.id), key);
    res.json({ actualizados });
  } catch (err) {
    responderErrorFotoPago(res, err);
  }
});

function responderErrorFotoPago(res: any, err: unknown) {
  if (err instanceof BackupNoConfiguradoError) {
    return res.status(500).json({
      error: 'El almacenamiento de fotos de comprobante no esta configurado. Avisa al administrador del sistema.',
      code: 'ALMACENAMIENTO_NO_CONFIGURADO',
    });
  }
  if ((err as any)?.code === 'P2025') return res.status(404).json({ error: 'No se encontró el pago.' });
  console.error(err);
  return res.status(500).json({ error: 'Error al guardar la foto del comprobante' });
}

router.get('/ventas/pagos/:pagoId/comprobante', requierePermiso('puedeVerCarteraGeneral'), async (req, res) => {
  try {
    const pago = await obtenerPagoVentaPorId(req.params.pagoId);
    if (!pago.fotoComprobanteKey) {
      return res.status(404).json({ error: 'Este pago no tiene foto de comprobante.' });
    }
    const { cuerpo, contentType } = await descargarFotoComprobantePago(pago.fotoComprobanteKey);
    if (contentType) res.setHeader('Content-Type', contentType);
    (cuerpo as any).pipe(res);
  } catch (err) {
    if (err instanceof BackupNoConfiguradoError) {
      return res.status(500).json({
        error: 'El almacenamiento de fotos de comprobante no esta configurado. Avisa al administrador del sistema.',
        code: 'ALMACENAMIENTO_NO_CONFIGURADO',
      });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al obtener el comprobante' });
  }
});

router.post('/ventas/:ventaId/pagos/:pagoId/cancelar', requierePermiso('puedeRegistrarPagos'), async (req, res) => {
  try {
    const { telefono, pin } = req.body || {};
    const pago = await cancelarPagoVenta(
      req.params.pagoId,
      req.usuario!.id,
      telefono && pin ? { telefono, pin } : undefined
    );
    res.json(pago);
  } catch (err) {
    if (err instanceof PagoYaCanceladoError) {
      return res.status(409).json({ error: err.message, code: 'PAGO_YA_CANCELADO' });
    }
    if (err instanceof AutorizacionCancelacionPagoInvalidaError) {
      return res.status(403).json({ error: err.message, code: 'REQUIERE_AUTORIZACION' });
    }
    console.error(err);
    res.status(500).json({ error: 'Error al cancelar el pago' });
  }
});
