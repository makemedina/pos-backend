import { Prisma } from '@prisma/client';
import { prisma } from '../prisma';
import { movimientosInventario } from './inventario.service';
import { totalCarteraVencida } from './cartera.service';
import { deudaTarjetaCreditoActual } from './tarjetaCredito.service';
import { carteraTotalNegocio, gananciaDeLoVendido, cobradoDeNota } from './cuentas';
import * as cuadre from './cuadre';
import { sumarKilos, kilosPorProducto } from './kilos';

type ClientePrisma = typeof prisma | Prisma.TransactionClient;

export class CorteCompletadoError extends Error {
  constructor() {
    super('El administrador ya completó este corte: ya no se puede modificar.');
  }
}

export class CorteYaExisteError extends Error {
  constructor() {
    super('Ya existe un corte de caja para el dia de hoy. Para corregirlo, editalo desde el historico.');
  }
}

function normalizarFecha(fecha: Date) {
  const f = new Date(fecha);
  f.setHours(0, 0, 0, 0);
  return f;
}

/** Saldos de efectivo y banco en vivo, solo si la fecha del corte es hoy. */
async function saldosEnVivoSiEsHoy(fechaCorte: Date): Promise<{ efectivo: number; banco: number } | null> {
  if (normalizarFecha(fechaCorte).getTime() !== normalizarFecha(new Date()).getTime()) return null;
  const config = await prisma.configuracion.findUnique({ where: { id: 'singleton' } });
  return { efectivo: config ? Number(config.saldoEfectivoActual) : 0, banco: config ? Number(config.saldoBancoActual) : 0 };
}

function finDelDia(inicioDia: Date) {
  const f = new Date(inicioDia);
  f.setHours(23, 59, 59, 999);
  return f;
}

type CompraConProveedor = {
  id: string;
  proveedorId: string;
  proveedor: { nombre: string };
  numeroFactura: string | null;
  fecha: Date;
  fechaVencimiento: Date | null;
  total: any;
  saldoPendiente: any;
};

/**
 * Agrupa facturas de compra pendientes por proveedor (orden alfabetico),
 * y dentro de cada uno por antiguedad (la mas vieja primero) -- para que
 * en el corte se vea de un vistazo a quien se le debe y desde cuando, no
 * solo el total. Se usa tanto para la vista previa del corte de hoy como
 * para lo que se guarda al capturarlo (y luego se reimprime tal cual).
 */
function agruparFacturasPendientes(compras: CompraConProveedor[]) {
  const ahora = Date.now();
  const unDiaMs = 1000 * 60 * 60 * 24;
  const porProveedor = new Map<
    string,
    { proveedorId: string; proveedorNombre: string; facturas: CompraConProveedor[]; subtotal: number }
  >();
  for (const c of compras) {
    const grupo = porProveedor.get(c.proveedorId) ?? {
      proveedorId: c.proveedorId,
      proveedorNombre: c.proveedor.nombre,
      facturas: [] as CompraConProveedor[],
      subtotal: 0,
    };
    grupo.facturas.push(c);
    grupo.subtotal += Number(c.saldoPendiente);
    porProveedor.set(c.proveedorId, grupo);
  }
  return Array.from(porProveedor.values())
    .sort((a, b) => a.proveedorNombre.localeCompare(b.proveedorNombre))
    .map((grupo) => ({
      proveedorId: grupo.proveedorId,
      proveedorNombre: grupo.proveedorNombre,
      subtotal: grupo.subtotal,
      facturas: grupo.facturas
        .slice()
        .sort((a, b) => a.fecha.getTime() - b.fecha.getTime())
        .map((c) => ({
          id: c.id,
          numeroFactura: c.numeroFactura,
          fecha: c.fecha,
          fechaVencimiento: c.fechaVencimiento,
          total: Number(c.total),
          saldoPendiente: Number(c.saldoPendiente),
          diasAntiguedad: Math.floor((ahora - c.fecha.getTime()) / unDiaMs),
        })),
    }));
}

// Orden fijo para agrupar el reporte del corte: primero efectivo, luego
// transferencia, luego tarjeta de credito (solo gastos), y al final lo que todavia no tiene metodo de pago (a
// credito, sin abono el dia de hoy). Dentro de cada metodo, alfabetico
// por cliente/proveedor.
const ORDEN_METODO_PAGO: Record<string, number> = { efectivo: 0, transferencia: 1, tarjeta: 1, cheque: 1, tarjeta_credito: 2 };

function ordenarPorMetodoYNombre<T>(
  items: T[],
  getMetodo: (item: T) => string | null,
  getNombre: (item: T) => string
): T[] {
  return [...items].sort((a, b) => {
    const metodoA = getMetodo(a);
    const metodoB = getMetodo(b);
    const ordenA = metodoA ? ORDEN_METODO_PAGO[metodoA] ?? 2.5 : 3;
    const ordenB = metodoB ? ORDEN_METODO_PAGO[metodoB] ?? 2.5 : 3;
    if (ordenA !== ordenB) return ordenA - ordenB;
    return getNombre(a).localeCompare(getNombre(b));
  });
}

/**
 * Subtotales por forma de pago. tarjetaCredito (solo gastos) va aparte: no sale
 * de efectivo ni de banco, y no es credito de venta/compra.
 */
function subtotalesPorMetodo<T>(items: T[], getMetodo: (item: T) => string | null, getMonto: (item: T) => number) {
  return items.reduce(
    (acc, item) => {
      const metodo = getMetodo(item);
      // Tarjeta y cheque (solo en gastos) salen del banco igual que transferencia.
      if (metodo === 'transferencia' || metodo === 'tarjeta' || metodo === 'cheque') acc.transferencia += getMonto(item);
      else if (metodo === 'efectivo') acc.efectivo += getMonto(item);
      else if (metodo === 'tarjeta_credito') acc.tarjetaCredito += getMonto(item);
      else acc.credito += getMonto(item);
      return acc;
    },
    { efectivo: 0, transferencia: 0, credito: 0, tarjetaCredito: 0 }
  );
}

/**
 * Lo que se les pago de mas a los proveedores (Proveedor.saldoAFavor). Se
 * resta de cuentasPorPagar -- igual que el saldo a favor de un cliente se
 * resta de la cartera -- para que pagarle de mas a un proveedor no
 * descuadre la balanza (el dinero salio del banco pero sigue siendo nuestro).
 */
async function saldoAFavorProveedores(): Promise<number> {
  const agg = await prisma.proveedor.aggregate({ _sum: { saldoAFavor: true } });
  return Number(agg._sum.saldoAFavor ?? 0);
}

function sumaPagosPorMetodo(pagos: { metodoPago: string; monto: unknown }[], metodo: string) {
  return pagos
    .filter((p) => p.metodoPago === metodo)
    .reduce((acc, p) => acc + Number(p.monto), 0);
}

/**
 * Utilidad bruta (margen de venta menos costo, por producto) y gastos
 * operativos de un dia especifico. Se usa tanto para la vista previa
 * del corte como para la fotografia que se guarda al cerrarlo.
 */
async function utilidadYGastosDelDia(inicioDia: Date, finDia: Date, cliente: ClientePrisma = prisma) {
  const [ventasHoy, gastosHoy] = await Promise.all([
    cliente.venta.findMany({
      where: { fecha: { gte: inicioDia, lte: finDia }, cancelada: false },
      include: { items: true },
    }),
    cliente.gasto.findMany({ where: { fecha: { gte: inicioDia, lte: finDia }, cancelado: false } }),
  ]);

  // Ganancia de lo vendido (ver cuentas.ts): margen de cada producto mas
  // el cargo a domicilio de las notas nuevas.
  const utilidadDia = ventasHoy.reduce((acc, v) => acc + gananciaDeLoVendido(v), 0);

  const gastosDia = gastosHoy.reduce((acc, g) => acc + Number(g.monto), 0);

  return { utilidadDia, gastosDia };
}

/**
 * Si ya existe un corte de caja guardado que cubre la fecha dada, recalcula
 * su gastosDia/utilidadDia con los datos actuales y lo actualiza -- para
 * que crear, editar o cancelar un gasto con fecha pasada no deje "chueco"
 * para siempre un corte que ya se habia cerrado antes del cambio (el
 * gastosDia guardado en el corte es una fotografia congelada, no se
 * recalcula solo).
 *
 * El corte que "cubre" una fecha es el primero con fecha >= esa fecha (no
 * necesariamente el mismo dia: si se saltaron dias sin cerrar, un solo
 * corte cubre todo ese hueco -- ver corteDelDia/guardarCorteCaja).
 *
 * Se le puede pasar el cliente de una transaccion (tx) para que el
 * recalculo quede atomico junto con el cambio del gasto que lo dispara.
 * Regresa la fecha del corte recalculado, o null si esa fecha todavia no
 * tiene corte guardado (nada que corregir: la vista previa de un corte
 * sin guardar ya lee los gastos en vivo).
 */
export async function recalcularCorteSiExiste(fecha: Date, cliente: ClientePrisma = prisma): Promise<Date | null> {
  const dia = normalizarFecha(fecha);
  const corte = await cliente.corteCaja.findFirst({
    where: { fecha: { gte: dia } },
    orderBy: { fecha: 'asc' },
  });
  if (!corte) return null;

  const corteAnterior = await cliente.corteCaja.findFirst({
    where: { fecha: { lt: corte.fecha } },
    orderBy: { fecha: 'desc' },
  });
  const desde = corteAnterior
    ? (() => {
        const d = new Date(corteAnterior.fecha);
        d.setDate(d.getDate() + 1);
        d.setHours(0, 0, 0, 0);
        return d;
      })()
    : corte.fecha;

  const { utilidadDia, gastosDia } = await utilidadYGastosDelDia(desde, finDelDia(corte.fecha), cliente);

  await cliente.corteCaja.update({
    where: { id: corte.id },
    data: { utilidadDia, gastosDia },
  });

  return corte.fecha;
}

/** Valor del inventario disponible, a costo (cantidad disponible x costo del lote). */
async function valorInventarioActual() {
  const lotes = await prisma.loteInventario.findMany({
    where: { cantidadDisponible: { gt: 0 } },
    select: { cantidadDisponible: true, costoUnitario: true },
  });
  return lotes.reduce((acc, l) => acc + Number(l.cantidadDisponible) * Number(l.costoUnitario), 0);
}

/**
 * Arma la vista previa del corte de un dia: inventario, ventas, compras,
 * gastos, cartera, cuentas por pagar, el DETALLE de cada pago de cliente
 * recibido ese dia, la utilidad del dia, y la balanza (activos menos
 * pasivos: cartera por cobrar + valor de inventario, menos cuentas por
 * pagar). Utilidad y balanza revelan el desempeño del negocio, asi que
 * la ruta las quita de la respuesta si el usuario no tiene permiso.
 *
 * El DETALLE de gastos (quien gasto que, en que concepto) tambien es
 * informacion que un usuario sin permiso no deberia ver de sus
 * compañeros -- misma regla que ya aplica en la pantalla de Gastos
 * (listarGastos). El TOTAL de gastos si se queda visible para todos,
 * porque hace falta para cuadrar el efectivo esperado en caja.
 */
export async function corteDelDia(
  fecha: Date,
  usuario: { id: string; rolBase: string; permisos: { puedeVerGastosTodos: boolean } | null }
) {
  const puedeVerGastosDeTodos = usuario.rolBase === 'administrador' || !!usuario.permisos?.puedeVerGastosTodos;
  const inicioDia = normalizarFecha(fecha);
  const fin = finDelDia(inicioDia);

  // Se resuelven primero el corte ya guardado de este dia y el corte
  // anterior (el ultimo antes de este) -- todo lo demas depende del
  // rango [desde, fin] que sale de aqui.
  const [corteExistente, corteAnterior] = await Promise.all([
    prisma.corteCaja.findUnique({ where: { fecha: inicioDia }, include: { registradoPor: { select: { nombre: true } } } }),
    prisma.corteCaja.findFirst({ where: { fecha: { lt: inicioDia } }, orderBy: { fecha: 'desc' } }),
  ]);

  // Si el ultimo corte no fue AYER (se salto uno o mas dias sin
  // capturarlo), este corte "abarca" todos esos dias saltados: se
  // ensancha el rango de TODA la actividad (ventas, gastos, pagos,
  // compras, inventario) a [desde, fin] en vez de solo el dia de hoy, para
  // que no se pierda de vista lo que paso esos dias. Cada renglon del
  // detalle ya trae su propia fecha, para poder distinguir de que dia es
  // cada quien cuando el corte cubre mas de uno.
  const desde = corteAnterior
    ? (() => {
        const d = new Date(corteAnterior.fecha);
        d.setDate(d.getDate() + 1);
        d.setHours(0, 0, 0, 0);
        return d;
      })()
    : inicioDia;
  const abarcaVariosDias = desde.getTime() < inicioDia.getTime();

  const [
    inventarioMovs,
    ventasHoy,
    comprasHoy,
    gastosHoy,
    pagosClientesHoy,
    pagosProveedoresHoy,
    depositosBancoHoy,
    pagosTarjetaHoy,
    deudaTarjetaCredito,
    cartera,
    porPagar,
    { utilidadDia, gastosDia },
    valorInventario,
    ventasCanceladasHoy,
    comprasCanceladasHoy,
    gastosCanceladosHoy,
    configuracion,
  ] = await Promise.all([
    movimientosInventario(desde, fin),
    prisma.venta.findMany({
      where: { fecha: { gte: desde, lte: fin }, cancelada: false },
      // Sin los pagos cancelados: cancelarlos ya devolvio ese dinero.
      include: {
        cliente: true,
        vendedor: true,
        items: { select: { cantidad: true, lote: { select: { variante: { select: { producto: { select: { id: true, nombre: true } } } } } } } },
        pagos: { where: { cancelado: false }, orderBy: { fecha: 'asc' } },
      },
      orderBy: { fecha: 'asc' },
    }),
    prisma.compra.findMany({
      where: { fecha: { gte: desde, lte: fin }, cancelada: false, esCargaInicial: false },
      include: { proveedor: true, pagos: { where: { cancelado: false }, orderBy: { fecha: 'asc' } } },
      orderBy: { fecha: 'asc' },
    }),
    prisma.gasto.findMany({
      where: { fecha: { gte: desde, lte: fin }, cancelado: false },
      include: { categoria: true, proveedor: true, registradoPor: true },
      orderBy: { fecha: 'asc' },
    }),
    // Se excluyen los pagos cancelados individualmente (cancelarPagoVenta)
    // Y los pagos de una venta/compra que se cancelo COMPLETA -- si no, el
    // corte los sigue contando como dinero cobrado aunque cancelarVenta/
    // cancelarCompra ya revirtieron ese monto de saldoEfectivo/BancoActual.
    //
    // Solo abonos a ventas/compras de ANTES DEL RANGO (venta/compra.fecha
    // < desde): el pago inicial de una venta/compra hecha DENTRO del
    // rango ya se cuenta en "Ventas del periodo"/"Compras del periodo"
    // (via v.pagos/c.pagos) -- si tambien se contara aqui, se duplicaria
    // ese dinero en el cuadre de efectivo.
    prisma.pagoVenta.findMany({
      where: { fecha: { gte: desde, lte: fin }, cancelado: false, venta: { cancelada: false, fecha: { lt: desde } } },
      include: { venta: { include: { cliente: true } }, registradoPor: true },
      orderBy: { fecha: 'asc' },
    }),
    // Sin los pagos con saldo a favor: no salio dinero ese dia (ya habia
    // salido cuando se le pago de mas al proveedor).
    prisma.pagoCompra.findMany({
      where: {
        fecha: { gte: desde, lte: fin },
        cancelado: false,
        metodoPago: { not: 'saldo_favor' },
        compra: { cancelada: false, fecha: { lt: desde } },
      },
      include: { compra: { include: { proveedor: true } }, registradoPor: true },
      orderBy: { fecha: 'asc' },
    }),
    prisma.depositoBanco.findMany({
      where: { fecha: { gte: desde, lte: fin }, cancelado: false },
      include: { registradoPor: true },
      orderBy: { fecha: 'asc' },
    }),
    prisma.pagoTarjetaCredito.findMany({
      where: { fecha: { gte: desde, lte: fin }, cancelado: false },
      include: { registradoPor: true },
      orderBy: { fecha: 'asc' },
    }),
    // Lo que se debe a la tarjeta de credito, en vivo (ver tarjetaCredito.service.ts).
    deudaTarjetaCreditoActual(),
    // Saldo total de todos los clientes (ver carteraTotalNegocio en cuentas.ts).
    carteraTotalNegocio(prisma),
    prisma.compra.findMany({
      where: { estadoPago: { in: ['pendiente', 'parcial'] }, cancelada: false },
      include: { proveedor: true },
      orderBy: { fecha: 'asc' },
    }),
    utilidadYGastosDelDia(desde, fin),
    valorInventarioActual(),
    prisma.venta.findMany({
      where: { cancelada: true, canceladaEn: { gte: desde, lte: fin } },
      include: { cliente: true, canceladaPor: true },
      orderBy: { canceladaEn: 'asc' },
    }),
    prisma.compra.findMany({
      where: { cancelada: true, canceladaEn: { gte: desde, lte: fin } },
      include: { proveedor: true, canceladaPor: true },
      orderBy: { canceladaEn: 'asc' },
    }),
    prisma.gasto.findMany({
      where: { cancelado: true, canceladoEn: { gte: desde, lte: fin } },
      include: { categoria: true, canceladoPor: true },
      orderBy: { canceladoEn: 'asc' },
    }),
    prisma.configuracion.findUnique({ where: { id: 'singleton' } }),
  ]);

  // utilidadDia/gastosDia ya vienen calculados sobre [desde, fin] -- que
  // es exactamente "desde el dia siguiente al ultimo corte hasta hoy",
  // asi que sirven tal cual para el cuadre de balanza contra ese corte
  // anterior, sin necesidad de un segundo calculo "acumulado" por separado.

  const totalVendido = ventasHoy.reduce((acc, v) => acc + Number(v.total), 0);
  const totalCobrado = ventasHoy.reduce((acc, v) => acc + cobradoDeNota(v), 0);
  const totalComprado = comprasHoy.reduce((acc, c) => acc + Number(c.total), 0);
  const totalGastos = gastosHoy.reduce((acc, g) => acc + Number(g.monto), 0);
  const totalDepositosBanco = depositosBancoHoy.reduce((acc, d) => acc + Number(d.monto), 0);

  // El pago inicial de una venta se puede repartir entre efectivo y
  // transferencia (ej. $500 en efectivo + $300 por transferencia) -- por
  // eso "metodoPago" aqui es una lista ("efectivo, transferencia") para
  // mostrar, mientras que el orden/agrupado usa solo el primer metodo
  // registrado (cosmetico). Las compras siguen siendo de un solo metodo.
  const ventasConMetodo = ventasHoy.map((v) => {
    const efectivo = sumaPagosPorMetodo(v.pagos, 'efectivo');
    const transferencia = sumaPagosPorMetodo(v.pagos, 'transferencia');
    const metodosUsados = [...new Set(v.pagos.map((p) => p.metodoPago))];
    return {
      venta: v,
      metodoPago: metodosUsados.length > 0 ? metodosUsados.join(', ') : null,
      metodoOrden: v.pagos[0]?.metodoPago ?? null,
      efectivo,
      transferencia,
    };
  });
  const comprasConMetodo = comprasHoy.map((c) => ({
    compra: c,
    metodoPago: c.pagos[0]?.metodoPago ?? null,
    efectivo: sumaPagosPorMetodo(c.pagos, 'efectivo'),
    transferencia: sumaPagosPorMetodo(c.pagos, 'transferencia'),
    // Lo que de verdad bajo la factura: sin el excedente que se fue a
    // saldo a favor, y contando lo que se pago con saldo a favor.
    aplicado: c.pagos.reduce((acc, p) => acc + Number(p.monto) - Number(p.excedenteAFavor), 0),
  }));

  const ventasOrdenadas = ordenarPorMetodoYNombre(
    ventasConMetodo,
    (x) => x.metodoOrden,
    (x) => x.venta.cliente.nombre
  );
  const comprasOrdenadas = ordenarPorMetodoYNombre(
    comprasConMetodo,
    (x) => x.metodoPago,
    (x) => x.compra.proveedor.nombre
  );
  // El TOTAL/subtotales (mas abajo) siguen usando gastosHoy completo --
  // hace falta para cuadrar el efectivo esperado. El DETALLE que se
  // muestra linea por linea (quien gasto que) si se recorta a los
  // propios si el usuario no tiene permiso de ver los de todos.
  const gastosParaDetalle = puedeVerGastosDeTodos
    ? gastosHoy
    : gastosHoy.filter((g) => g.registradoPorId === usuario.id);
  const gastosOrdenados = ordenarPorMetodoYNombre(
    gastosParaDetalle,
    (g) => g.metodoPago,
    (g) => g.concepto
  );
  const gastosSubtotalesPorMetodo = subtotalesPorMetodo(
    gastosHoy,
    (g) => g.metodoPago,
    (g) => Number(g.monto)
  );
  const pagosClientesOrdenados = ordenarPorMetodoYNombre(
    pagosClientesHoy,
    (p) => p.metodoPago,
    (p) => p.venta.cliente.nombre
  );

  // Subtotales por metodo de VENTAS: se calculan del dinero realmente
  // cobrado por cada metodo (no del total de la venta bajo un solo metodo
  // "adivinado"), para que sumen exacto aunque un pago se haya repartido.
  // Lo que falte del total hasta lo cobrado se cuenta como "credito".
  const ventasSubtotalesPorMetodo = ventasConMetodo.reduce(
    (acc, x) => {
      acc.efectivo += x.efectivo;
      acc.transferencia += x.transferencia;
      acc.credito += Number(x.venta.total) - x.efectivo - x.transferencia;
      return acc;
    },
    { efectivo: 0, transferencia: 0, credito: 0 }
  );
  // Igual que ventas: del dinero que de verdad salio por cada metodo (un
  // anticipo parcial, un abono del mismo dia o un pago de mas), no del
  // total de la factura bajo el metodo del primer pago.
  const comprasSubtotalesPorMetodo = comprasConMetodo.reduce(
    (acc, x) => {
      acc.efectivo += x.efectivo;
      acc.transferencia += x.transferencia;
      acc.credito += Math.max(Number(x.compra.total) - x.aplicado, 0);
      return acc;
    },
    { efectivo: 0, transferencia: 0, credito: 0 }
  );

  const totalPagosClientes = pagosClientesHoy.reduce((acc, p) => acc + Number(p.monto), 0);
  const pagosClientesEfectivo = pagosClientesHoy
    .filter((p) => p.metodoPago === 'efectivo')
    .reduce((acc, p) => acc + Number(p.monto), 0);
  const pagosClientesTransferencia = pagosClientesHoy
    .filter((p) => p.metodoPago === 'transferencia')
    .reduce((acc, p) => acc + Number(p.monto), 0);

  const totalPagosProveedores = pagosProveedoresHoy.reduce((acc, p) => acc + Number(p.monto), 0);
  const pagosProveedoresEfectivo = pagosProveedoresHoy
    .filter((p) => p.metodoPago === 'efectivo')
    .reduce((acc, p) => acc + Number(p.monto), 0);
  const pagosProveedoresTransferencia = pagosProveedoresHoy
    .filter((p) => p.metodoPago === 'transferencia')
    .reduce((acc, p) => acc + Number(p.monto), 0);

  const carteraPendiente = cartera;
  const cuentasPorPagar =
    porPagar.reduce((acc, c) => acc + Number(c.saldoPendiente), 0) - (await saldoAFavorProveedores());
  const facturasPendientesPorProveedor = agruparFacturasPendientes(porPagar);

  // OJO: aqui todavia no se puede calcular la balanza completa de hoy --
  // le faltan el efectivo y el banco, que el usuario apenas va a contar.
  // El frontend calcula esa balanza en vivo, mientras el usuario escribe,
  // usando estos mismos numeros (cartera, valorInventario, cuentasPorPagar)
  // mas lo que vaya tecleando.
  const balanzaAyer = corteAnterior ? Number(corteAnterior.balanzaTotal) : null;
  const balanzaEsperada = cuadre.balanzaEsperada(balanzaAyer, utilidadDia, gastosDia);
  // Para el cuadre de efectivo (distinto de la balanza): cuanto efectivo
  // quedo contado el corte anterior, punto de partida del dia de hoy.
  const efectivoAyer = corteAnterior ? Number(corteAnterior.efectivoContado) : null;

  // Cuanto debia haber (ver cuadre.ts). La pantalla solo resta lo contado.
  const saldoEfectivoSistema = configuracion ? Number(configuracion.saldoEfectivoActual) : 0;
  const saldoBancoSistema = configuracion ? Number(configuracion.saldoBancoActual) : 0;
  const corteParaCuadre = corteExistente
    ? {
        efectivoEsperado: corteExistente.efectivoEsperado === null ? null : Number(corteExistente.efectivoEsperado),
        bancoEsperado: corteExistente.bancoEsperado === null ? null : Number(corteExistente.bancoEsperado),
        saldoBancoContado: corteExistente.saldoBancoContado === null ? null : Number(corteExistente.saldoBancoContado),
        completado: !!corteExistente.completadoEn,
      }
    : null;
  const efectivoEsperado = cuadre.efectivoEsperado({
    corte: corteParaCuadre,
    saldoEfectivoSistema,
    efectivoAyer,
    movimientos: {
      ventas: ventasSubtotalesPorMetodo.efectivo,
      pagosClientes: pagosClientesEfectivo,
      compras: comprasSubtotalesPorMetodo.efectivo,
      gastos: gastosSubtotalesPorMetodo.efectivo,
      pagosProveedores: pagosProveedoresEfectivo,
      depositosBanco: totalDepositosBanco,
    },
  });
  const bancoEsperado = cuadre.bancoEsperado({ corte: corteParaCuadre, saldoBancoSistema });
  const balanzaSinConteo = cuadre.balanzaSinConteo({ cartera: carteraPendiente, valorInventario, cuentasPorPagar, deudaTarjetaCredito });

  return {
    yaExisteCorteHoy: !!corteExistente,
    // Si el ultimo corte no fue justo ayer, este corte abarca varios dias
    // (desde el siguiente al ultimo corte hasta hoy) -- el frontend usa
    // esto para mostrar la fecha de cada renglon (ya viene en cada uno) y
    // para avisar que el reporte cubre mas de un dia, no solo hoy.
    desde: desde.toISOString(),
    abarcaVariosDias,
    // Ultimo corte antes de este, sea del dia que sea. Con su banco
    // pendiente su balanza cuenta el banco en 0: la pantalla pide
    // capturarlo y no compara la balanza (saldria un sobrante falso).
    corteAnterior: corteAnterior
      ? { id: corteAnterior.id, fecha: corteAnterior.fecha, bancoPendiente: cuadre.bancoPendiente(corteAnterior) }
      : null,
    // Si este dia ya tiene un corte guardado, se incluyen tambien
    // utilidadDia/valorInventario/balanzaTotal tal como quedaron
    // capturados ESE dia -- necesarios para que "Utilidad y balanza" al
    // reimprimir un corte pasado muestre lo mismo que el historico, en
    // vez de recalcular con el valor de inventario y cartera de HOY
    // (que ya cambiaron desde entonces).
    corteExistente: corteExistente
      ? {
          id: corteExistente.id,
          efectivoContado: Number(corteExistente.efectivoContado),
          saldoBancoContado: corteExistente.saldoBancoContado === null ? null : Number(corteExistente.saldoBancoContado),
          efectivoCuadra: corteExistente.efectivoCuadra,
          registradoPor: corteExistente.registradoPor.nombre,
          creadoEn: corteExistente.creadoEn,
          completadoEn: corteExistente.completadoEn,
          completadoPorNombre: corteExistente.completadoPorNombre,
          utilidadDia: Number(corteExistente.utilidadDia),
          valorInventario: Number(corteExistente.valorInventario),
          balanzaTotal: Number(corteExistente.balanzaTotal),
          observacion: corteExistente.observacion,
          facturasPendientesPorProveedor:
            (corteExistente.facturasPendientesPorProveedor as unknown as typeof facturasPendientesPorProveedor) ?? [],
        }
      : null,
    inventario: inventarioMovs,
    ventas: {
      total: totalVendido,
      cobrado: totalCobrado,
      cantidad: ventasHoy.length,
      subtotalesPorMetodo: ventasSubtotalesPorMetodo,
      // Kilos vendidos: misma lista del detalle (no canceladas, del periodo).
      kilosTotal: sumarKilos(ventasHoy.flatMap((v) => v.items.map((i) => i.cantidad))),
      kilosPorProducto: kilosPorProducto(
        ventasHoy.flatMap((v) =>
          v.items.map((i) => ({
            productoId: i.lote.variante.producto.id,
            nombre: i.lote.variante.producto.nombre,
            cantidad: i.cantidad,
          })),
        ),
      ),
      detalle: ventasOrdenadas.map(({ venta: v, metodoPago, efectivo, transferencia }) => ({
        id: v.id,
        folio: v.folio,
        cliente: v.cliente.nombre,
        vendedor: v.vendedor.nombre,
        total: Number(v.total),
        saldoPendiente: Number(v.saldoPendiente),
        estadoPago: v.estadoPago,
        metodoPago,
        // Cuanto de esta venta especificamente se pago con cada metodo --
        // relevante cuando el pago se repartio (ej. $30 efectivo + $28
        // transferencia en la misma nota).
        montoEfectivo: efectivo,
        montoTransferencia: transferencia,
        fecha: v.fecha,
        kilos: sumarKilos(v.items.map((i) => i.cantidad)),
        pagosTransferencia: v.pagos
          .filter((p) => p.metodoPago === 'transferencia' && !p.cancelado && Number(p.monto) > 0)
          .map((p) => ({ id: p.id, monto: Number(p.monto), tieneFoto: p.fotoComprobanteKey != null })),
      })),
    },
    compras: {
      total: totalComprado,
      cantidad: comprasHoy.length,
      subtotalesPorMetodo: comprasSubtotalesPorMetodo,
      detalle: comprasOrdenadas.map(({ compra: c, metodoPago }) => ({
        id: c.id,
        numeroFactura: c.numeroFactura,
        proveedor: c.proveedor.nombre,
        total: Number(c.total),
        saldoPendiente: Number(c.saldoPendiente),
        estadoPago: c.estadoPago,
        metodoPago,
        fecha: c.fecha,
      })),
    },
    gastos: {
      total: totalGastos,
      cantidad: gastosOrdenados.length,
      subtotalesPorMetodo: gastosSubtotalesPorMetodo,
      detalle: gastosOrdenados.map((g) => ({
        id: g.id,
        concepto: g.concepto,
        categoria: g.categoria.nombre,
        proveedor: g.proveedor?.nombre ?? null,
        monto: Number(g.monto),
        metodoPago: g.metodoPago,
        fecha: g.fecha,
        tieneFoto: g.fotoComprobanteKey != null,
        registradoPor: g.registradoPor?.nombre ?? 'Registro anterior',
      })),
    },
    pagosClientes: {
      total: totalPagosClientes,
      efectivo: pagosClientesEfectivo,
      transferencia: pagosClientesTransferencia,
      cantidad: pagosClientesHoy.length,
      detalle: pagosClientesOrdenados.map((p) => ({
        id: p.id,
        ventaId: p.ventaId,
        folio: p.venta.folio,
        cliente: p.venta.cliente.nombre,
        monto: Number(p.monto),
        metodoPago: p.metodoPago,
        fecha: p.fecha,
        tieneFoto: p.fotoComprobanteKey != null,
        registradoPor: p.registradoPor?.nombre ?? 'Registro anterior',
      })),
    },
    pagosProveedores: {
      total: totalPagosProveedores,
      efectivo: pagosProveedoresEfectivo,
      transferencia: pagosProveedoresTransferencia,
      cantidad: pagosProveedoresHoy.length,
      detalle: pagosProveedoresHoy.map((p) => ({
        id: p.id,
        compraId: p.compraId,
        proveedor: p.compra.proveedor.nombre,
        numeroFactura: p.compra.numeroFactura,
        monto: Number(p.monto),
        metodoPago: p.metodoPago,
        fecha: p.fecha,
        registradoPor: p.registradoPor?.nombre ?? 'Registro anterior',
      })),
    },
    depositosBanco: {
      total: totalDepositosBanco,
      cantidad: depositosBancoHoy.length,
      detalle: depositosBancoHoy.map((d) => ({
        id: d.id,
        monto: Number(d.monto),
        notas: d.notas,
        fecha: d.fecha,
        registradoPor: d.registradoPor?.nombre ?? 'Registro anterior',
      })),
    },
    pagosTarjetaCredito: {
      total: pagosTarjetaHoy.reduce((acc, p) => acc + Number(p.monto), 0),
      cantidad: pagosTarjetaHoy.length,
      detalle: pagosTarjetaHoy.map((p) => ({
        id: p.id,
        fecha: p.fecha,
        monto: Number(p.monto),
        notas: p.notas,
        tieneFoto: !!p.fotoComprobanteKey,
        registradoPor: p.registradoPor?.nombre ?? 'Registro anterior',
      })),
    },
    // Lo que se debe a la tarjeta de credito (resta en la balanza; NO esta en cuentasPorPagar).
    deudaTarjetaCredito,
    cartera: carteraPendiente,
    // Parte de "cartera" que ya es vencida (+1 año o saldo heredado). Sigue
    // sumando en la balanza; solo se muestra aparte.
    carteraVencida: await totalCarteraVencida(),
    cuentasPorPagar,
    facturasPendientesPorProveedor,
    saldoBancoSistema,
    saldoEfectivoSistema,
    // Cuanto debia haber (cuadre.ts): publico el de efectivo; el de banco
    // y la balanza sin conteo los quita la ruta a quien no es admin.
    efectivoEsperado,
    // true: cortes guardados antes del 2026-12-15; la pantalla muestra el
    // desglose "corte anterior + movimientos" que suma ese total.
    efectivoEsperadoPorMovimientos: cuadre.efectivoEsperadoPorMovimientos(corteParaCuadre),
    bancoEsperado,
    canceladas: {
      ventas: ventasCanceladasHoy.map((v) => ({
        id: v.id,
        folio: v.folio,
        cliente: v.cliente.nombre,
        total: Number(v.total),
        fechaOriginal: v.fecha,
        canceladaEn: v.canceladaEn,
        canceladaPor: v.canceladaPor?.nombre ?? '—',
      })),
      compras: comprasCanceladasHoy.map((c) => ({
        id: c.id,
        numeroFactura: c.numeroFactura,
        proveedor: c.proveedor.nombre,
        total: Number(c.total),
        fechaOriginal: c.fecha,
        canceladaEn: c.canceladaEn,
        canceladaPor: c.canceladaPor?.nombre ?? '—',
      })),
      gastos: (puedeVerGastosDeTodos
        ? gastosCanceladosHoy
        : gastosCanceladosHoy.filter((g) => g.registradoPorId === usuario.id)
      ).map((g) => ({
        id: g.id,
        concepto: g.concepto,
        categoria: g.categoria.nombre,
        total: Number(g.monto),
        fechaOriginal: g.fecha,
        canceladoEn: g.canceladoEn,
        canceladoPor: g.canceladoPor?.nombre ?? '—',
      })),
    },
    // Los siguientes campos revelan la utilidad y el balance del negocio;
    // la ruta los quita de la respuesta si el usuario no tiene permiso.
    // balanzaTotal y diferenciaCuadre NO van aqui -- todavia no se sabe
    // cuanto hay en efectivo/banco (el usuario apenas los va a contar),
    // asi que el frontend los calcula en vivo con lo que vaya escribiendo,
    // usando estos mismos numeros (cartera, valorInventario, cuentasPorPagar).
    utilidadDia,
    valorInventario,
    balanzaAyer,
    balanzaEsperada,
    // Cartera + inventario − por pagar: la pantalla le suma lo contado.
    balanzaSinConteo,
    // A diferencia de los de arriba, este SI es visible para cualquiera
    // (no solo quien puede ver utilidad) -- es el punto de partida del
    // cuadre de efectivo del dia, que tambien es publico.
    efectivoAyer,
  };
}

/**
 * Guarda el corte de caja del dia de HOY. Solo se permite uno por dia:
 * si ya existe, hay que corregirlo desde el historico en vez de crear
 * uno nuevo (esto tambien esta protegido por un unique constraint en
 * la base de datos, como segunda linea de defensa).
 */
export async function guardarCorteCaja(
  registradoPorId: string,
  efectivoContado: number,
  // null = lo captura despues el administrador (corte hecho por vendedor).
  saldoBancoContado: number | null,
  fechaCorte?: Date,
  observacion?: string,
  efectivoCuadra?: boolean,
  // Si el administrador lo captura con banco, queda completado de una vez.
  nombreRegistrador?: string
) {
  const hoy = normalizarFecha(fechaCorte ?? new Date());
  const fin = finDelDia(hoy);

  const [existente, corteAnterior] = await Promise.all([
    prisma.corteCaja.findUnique({ where: { fecha: hoy } }),
    prisma.corteCaja.findFirst({ where: { fecha: { lt: hoy } }, orderBy: { fecha: 'desc' } }),
  ]);
  if (existente) {
    throw new CorteYaExisteError();
  }

  // Si el corte anterior no fue justo ayer, la utilidad/gastos que se
  // guardan con este corte cubren TODOS los dias saltados (desde el
  // siguiente al ultimo corte hasta hoy) -- mismo rango que ya se le
  // mostro al usuario en la vista previa (corteDelDia), para que lo
  // guardado coincida con lo que revisco antes de guardar.
  const desde = corteAnterior
    ? (() => {
        const d = new Date(corteAnterior.fecha);
        d.setDate(d.getDate() + 1);
        d.setHours(0, 0, 0, 0);
        return d;
      })()
    : hoy;

  const [{ utilidadDia, gastosDia }, valorInventario, cartera, porPagar, deudaTarjetaCredito] = await Promise.all([
    utilidadYGastosDelDia(desde, fin),
    valorInventarioActual(),
    // Saldo total de todos los clientes (ver carteraTotalNegocio en cuentas.ts).
    carteraTotalNegocio(prisma),
    prisma.compra.findMany({
      where: { estadoPago: { in: ['pendiente', 'parcial'] }, cancelada: false },
      include: { proveedor: true },
      orderBy: { fecha: 'asc' },
    }),
    deudaTarjetaCreditoActual(),
  ]);

  const carteraPendiente = cartera;
  const cuentasPorPagar =
    porPagar.reduce((acc, c) => acc + Number(c.saldoPendiente), 0) - (await saldoAFavorProveedores());
  const facturasPendientesPorProveedor = agruparFacturasPendientes(porPagar);
  // La balanza es TODOS los activos menos TODOS los pasivos: lo que hay
  // en efectivo y en el banco (lo que se acaba de contar), mas lo que
  // deben los clientes, mas el valor del inventario a costo, menos lo
  // que se le debe a los proveedores.
  const balanzaTotal = cuadre.balanzaTotal(
    efectivoContado,
    saldoBancoContado,
    cuadre.balanzaSinConteo({ cartera: carteraPendiente, valorInventario, cuentasPorPagar, deudaTarjetaCredito })
  );
  // Cuanto debia haber en este momento (solo si el corte es de hoy: el
  // saldo en vivo no sirve para un dia pasado).
  const enVivo = await saldosEnVivoSiEsHoy(hoy);

  try {
    return await prisma.corteCaja.create({
      data: {
        registradoPorId,
        fecha: hoy,
        efectivoContado,
        saldoBancoContado,
        efectivoCuadra: efectivoCuadra ?? null,
        efectivoEsperado: enVivo?.efectivo ?? null,
        bancoEsperado: saldoBancoContado !== null ? enVivo?.banco ?? null : null,
        ...(saldoBancoContado !== null ? { completadoEn: new Date(), completadoPorNombre: nombreRegistrador ?? null } : {}),
        utilidadDia,
        gastosDia,
        valorInventario,
        balanzaTotal,
        observacion: observacion?.trim() || null,
        facturasPendientesPorProveedor: facturasPendientesPorProveedor as any,
      },
    });
  } catch (err: any) {
    // P2002 = violacion de unique constraint (por si dos personas
    // intentaron guardar el corte de hoy casi al mismo tiempo).
    if (err.code === 'P2002') {
      throw new CorteYaExisteError();
    }
    throw err;
  }
}

/** Historico de cortes, mas reciente primero, con el cuadre de cada uno contra el anterior. */
export async function listarCortes() {
  const cortes = await prisma.corteCaja.findMany({
    include: { registradoPor: true },
    orderBy: { fecha: 'asc' }, // ascendente para poder comparar cada uno con el anterior
  });

  let balanzaPrevia: number | null = null;
  let fechaPrevia: Date | null = null;
  let bancoPrevioPendiente = false;

  const mapeados: Array<{
    id: string;
    fecha: Date;
    efectivoContado: number;
    saldoBancoContado: number | null;
    efectivoCuadra: boolean | null;
    completadoEn: Date | null;
    completadoPorNombre: string | null;
    utilidadDia: number;
    gastosDia: number;
    valorInventario: number;
    balanzaTotal: number;
    balanzaEsperada: number | null;
    diferenciaCuadre: number | null;
    registradoPor: string;
    actualizadoEn: Date;
    observacion: string | null;
  }> = [];

  for (const c of cortes) {
    const utilidadDia = Number(c.utilidadDia);
    const gastosDia = Number(c.gastosDia);
    const balanzaTotal = Number(c.balanzaTotal);
    const fechaCorte = normalizarFecha(c.fecha);

    let balanzaEsperada: number | null = null;
    if (balanzaPrevia !== null && fechaPrevia !== null) {
      const diasDeDiferencia = Math.round(
        (fechaCorte.getTime() - fechaPrevia.getTime()) / (1000 * 60 * 60 * 24)
      );
      if (diasDeDiferencia > 1) {
        // Se salto al menos un dia entre este corte y el anterior -- se
        // usa la utilidad/gastos ACUMULADOS de todo ese hueco (no solo
        // el utilidadDia/gastosDia de ESTE corte, que solo refleja su
        // propio dia), igual que en corteDelDia().
        const inicioHueco = new Date(fechaPrevia);
        inicioHueco.setDate(inicioHueco.getDate() + 1);
        const { utilidadDia: utilidadAcumulada, gastosDia: gastosAcumulados } = await utilidadYGastosDelDia(
          inicioHueco,
          finDelDia(fechaCorte)
        );
        balanzaEsperada = balanzaPrevia + utilidadAcumulada - gastosAcumulados;
      } else {
        balanzaEsperada = balanzaPrevia + utilidadDia - gastosDia;
      }
    }
    // Si al corte anterior le falta el banco, su balanza no sirve para comparar.
    const diferenciaCuadre =
      balanzaEsperada !== null && !bancoPrevioPendiente ? balanzaTotal - balanzaEsperada : null;

    balanzaPrevia = balanzaTotal;
    fechaPrevia = fechaCorte;
    bancoPrevioPendiente = cuadre.bancoPendiente(c);

    mapeados.push({
      id: c.id,
      fecha: c.fecha,
      efectivoContado: Number(c.efectivoContado),
      saldoBancoContado: c.saldoBancoContado === null ? null : Number(c.saldoBancoContado),
      efectivoCuadra: c.efectivoCuadra,
      completadoEn: c.completadoEn,
      completadoPorNombre: c.completadoPorNombre,
      utilidadDia,
      gastosDia,
      valorInventario: Number(c.valorInventario),
      balanzaTotal,
      balanzaEsperada,
      diferenciaCuadre,
      registradoPor: c.registradoPor.nombre,
      actualizadoEn: c.actualizadoEn,
      observacion: c.observacion,
    });
  }

  return mapeados.reverse(); // mas reciente primero, como antes
}

/**
 * Corrige un corte ya guardado (por si se contó mal el efectivo o el
 * banco, o para agregar/editar la observacion despues de ver que no
 * cuadro). Efectivo y banco son opcionales de verdad-cambiar -- utilidad,
 * gastos y balanza quedan como la fotografia calculada el dia que se
 * cerro, no se recalculan con esta correccion.
 */
export async function actualizarCorteCaja(
  id: string,
  efectivoContado: number,
  saldoBancoContado: number | null,
  observacion?: string,
  nombreAdmin?: string
) {
  const actual = await prisma.corteCaja.findUniqueOrThrow({ where: { id } });
  // Si el banco estaba pendiente (corte de vendedor), la balanza se guardo
  // con banco en 0: al capturarlo se le suma, para que la balanza de ese
  // dia (y el cuadre del dia siguiente) incluya el banco real.
  const ajusteBalanza = actual.saldoBancoContado === null && saldoBancoContado !== null ? saldoBancoContado : 0;
  return prisma.corteCaja.update({
    where: { id },
    data: {
      efectivoContado,
      saldoBancoContado,
      observacion: observacion?.trim() || null,
      ...(ajusteBalanza ? { balanzaTotal: { increment: ajusteBalanza } } : {}),
      // Si se captura el banco que estaba pendiente, se guarda contra que
      // saldo en vivo se comparo (igual que completarCorte).
      ...(actual.saldoBancoContado === null && saldoBancoContado !== null
        ? { bancoEsperado: Number((await prisma.configuracion.findUnique({ where: { id: 'singleton' } }))?.saldoBancoActual ?? 0) }
        : {}),
      // Capturar el banco desde el historico tambien completa el corte.
      ...(saldoBancoContado !== null && !actual.completadoEn
        ? { completadoEn: new Date(), completadoPorNombre: nombreAdmin ?? null }
        : {}),
    },
  });
}

/**
 * Paso 1 (corregir): quien guardo el corte modifica su conteo de efectivo,
 * la casilla "cuadra" y la observacion -- solo mientras el administrador
 * no lo haya completado. La balanza guardada incluye el efectivo, asi que
 * se ajusta por la diferencia.
 */
export async function modificarConteoCorte(
  id: string,
  efectivoContado: number,
  efectivoCuadra: boolean,
  observacion: string
) {
  const actual = await prisma.corteCaja.findUniqueOrThrow({ where: { id } });
  if (actual.completadoEn) throw new CorteCompletadoError();
  const diferencia = efectivoContado - Number(actual.efectivoContado);
  // Se volvio a contar: lo que debia haber es el saldo de este momento.
  const enVivo = await saldosEnVivoSiEsHoy(actual.fecha);
  return prisma.corteCaja.update({
    where: { id },
    data: {
      efectivoContado,
      efectivoCuadra,
      observacion: observacion.trim() || null,
      ...(enVivo ? { efectivoEsperado: enVivo.efectivo } : {}),
      ...(diferencia ? { balanzaTotal: { increment: diferencia } } : {}),
    },
  });
}

/**
 * Paso 2: el administrador revisa el corte, captura el banco y lo cierra.
 * Si el banco estaba pendiente, se suma a la balanza guardada.
 */
export async function completarCorte(id: string, saldoBancoContado: number, nombreAdmin: string) {
  const actual = await prisma.corteCaja.findUniqueOrThrow({ where: { id } });
  if (actual.completadoEn) throw new CorteCompletadoError();
  const anterior = actual.saldoBancoContado === null ? 0 : Number(actual.saldoBancoContado);
  // El banco se compara contra el saldo en vivo al capturarlo (lo mismo que
  // ve el admin en pantalla), y eso queda guardado.
  const config = await prisma.configuracion.findUnique({ where: { id: 'singleton' } });
  return prisma.corteCaja.update({
    where: { id },
    data: {
      saldoBancoContado,
      bancoEsperado: config ? Number(config.saldoBancoActual) : 0,
      balanzaTotal: { increment: saldoBancoContado - anterior },
      completadoEn: new Date(),
      completadoPorNombre: nombreAdmin,
    },
  });
}

/**
 * Elimina un corte de caja ya guardado. Solo administrador -- borrar un
 * corte cambia contra que se compara el dia siguiente en el cuadre, asi
 * que hay que usarlo con cuidado (por ejemplo, si se capturo con la
 * fecha equivocada y se quiere volver a hacer bien).
 */
export async function eliminarCorteCaja(id: string) {
  await prisma.corteCaja.delete({ where: { id } });
}
