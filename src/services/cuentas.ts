/**
 * CUENTAS: las reglas de dinero de los clientes, en un solo lugar.
 *
 * Saldo del cliente, cartera vigente/vencida, estado de pago de una nota,
 * lo cobrado, las dos ganancias (de lo vendido y de lo cobrado) y como se
 * reparte un pago entre los productos y el cargo a domicilio. Cualquier
 * pantalla o reporte que necesite uno de estos numeros lo pide aqui, para
 * que todos den lo mismo. Las palabras estan definidas en GLOSSARY.md.
 *
 * Las funciones puras (sin base de datos) tienen pruebas en cuentas.test.ts.
 */
import { Prisma } from '@prisma/client';
import { redondearCentavos } from '../utils/dinero';

type Db = Prisma.TransactionClient;

const num = (v: unknown) => Number(v ?? 0);

// ======================= SALDO DEL CLIENTE =======================

/**
 * Notas que cuentan para el saldo: no canceladas, y a credito o con saldo
 * a favor (una de contado que el cliente pago de mas tambien cuenta: ese
 * excedente se resta de lo que debe).
 */
export const WHERE_NOTA_CUENTA_PARA_SALDO: Prisma.VentaWhereInput = {
  cancelada: false,
  OR: [{ esCredito: true }, { saldoPendiente: { lt: 0 } }],
};

export function notaCuentaParaSaldo(nota: { esCredito: boolean; saldoPendiente: unknown; cancelada?: boolean }) {
  return !nota.cancelada && (nota.esCredito || num(nota.saldoPendiente) < 0);
}

/** Saldo total de un cliente a partir de sus notas ya cargadas. */
export function saldoTotalDeNotas(
  notas: { esCredito: boolean; saldoPendiente: unknown; cancelada?: boolean }[],
  saldoInicial: unknown = 0
) {
  const deNotas = notas.filter(notaCuentaParaSaldo).reduce((acc, n) => acc + num(n.saldoPendiente), 0);
  return redondearCentavos(deNotas + num(saldoInicial));
}

/** Saldo total de un cliente (incluye cartera vencida, saldo a favor y saldo inicial viejo). */
export async function saldoTotalCliente(db: Db, clienteId: string) {
  const [notas, cliente] = await Promise.all([
    db.venta.aggregate({ where: { clienteId, ...WHERE_NOTA_CUENTA_PARA_SALDO }, _sum: { saldoPendiente: true } }),
    db.cliente.findUniqueOrThrow({ where: { id: clienteId }, select: { saldoInicial: true } }),
  ]);
  return redondearCentavos(num(notas._sum.saldoPendiente) + num(cliente.saldoInicial));
}

/** Lo que deben todos los clientes juntos (la cartera de la balanza del corte). */
export async function carteraTotalNegocio(db: Db) {
  const [notas, iniciales] = await Promise.all([
    db.venta.aggregate({ where: WHERE_NOTA_CUENTA_PARA_SALDO, _sum: { saldoPendiente: true } }),
    db.cliente.aggregate({ _sum: { saldoInicial: true } }),
  ]);
  return redondearCentavos(num(notas._sum.saldoPendiente) + num(iniciales._sum.saldoInicial));
}

// ----------------------- Cartera vencida -----------------------

/**
 * Cartera vencida: notas a credito con saldo que ya se dan por dificiles
 * de cobrar. Se siguen cobrando (desde "Cartera vencida") y siguen
 * contando en el saldo del cliente y en la balanza del corte, pero salen
 * de Cartera y de Notas antiguas. Una nota es vencida si:
 *  - tiene mas de DIAS_CARTERA_VENCIDA dias, o
 *  - no tiene productos: es la carga del saldo heredado de antes del
 *    sistema (ver cargarSaldosIniciales), que por decision del negocio
 *    se toma como vencida aunque su fecha sea reciente.
 * Una nota se puede sacar a mano de vencida (fueraDeVencida).
 * El saldoInicial viejo del cliente (mecanismo anterior) tambien cuenta
 * como vencido.
 */
export const DIAS_CARTERA_VENCIDA = 365;

function fechaCorteVencida() {
  return new Date(Date.now() - DIAS_CARTERA_VENCIDA * 24 * 60 * 60 * 1000);
}

export function whereNotaVencida(): Prisma.VentaWhereInput {
  return {
    cancelada: false,
    esCredito: true,
    saldoPendiente: { gt: 0 },
    fueraDeVencida: false,
    OR: [{ fecha: { lt: fechaCorteVencida() } }, { items: { none: {} } }],
  };
}

/** Si la nota caeria en cartera vencida por su fecha o por ser saldo heredado (sin ver si se saco a mano). */
export function calificaComoVencida(n: { esCredito: boolean; saldoPendiente: unknown; fecha: Date; cantidadItems: number }) {
  return n.esCredito && num(n.saldoPendiente) > 0 && (n.fecha < fechaCorteVencida() || n.cantidadItems === 0);
}

export function esNotaVencida(n: {
  esCredito: boolean;
  saldoPendiente: unknown;
  fecha: Date;
  cantidadItems: number;
  fueraDeVencida: boolean;
}) {
  return !n.fueraDeVencida && calificaComoVencida(n);
}

// ======================= ESTADO DE UNA NOTA =======================

export type EstadoPago = 'pagada' | 'parcial' | 'pendiente';

/** pagada si ya no debe nada, pendiente si no ha pagado nada, parcial si pago una parte. */
export function estadoPagoNota(saldoPendiente: number, total: number): EstadoPago {
  if (saldoPendiente <= 0) return 'pagada';
  if (saldoPendiente >= total) return 'pendiente';
  return 'parcial';
}

/** Lo que ya se pago de una nota. */
export function cobradoDeNota(nota: { total: unknown; saldoPendiente: unknown }) {
  return num(nota.total) - num(nota.saldoPendiente);
}

// ======================= GANANCIA =======================

export interface ItemVendido {
  cantidad: unknown;
  precioUnitario: unknown;
  costoUnitarioSnapshot: unknown;
}

interface NotaConCargo {
  cargoDomicilio?: unknown;
  cargoEsUtilidad?: boolean;
}

/** Ganancia de un renglon: (precio - costo) x cantidad. */
export function margenDeItem(item: ItemVendido) {
  return (num(item.precioUnitario) - num(item.costoUnitarioSnapshot)) * num(item.cantidad);
}

/** El cargo a domicilio que cuenta como ganancia (solo notas desde el 2026-12-15). */
export function cargoComoGanancia(nota: NotaConCargo) {
  return nota.cargoEsUtilidad ? num(nota.cargoDomicilio) : 0;
}

/**
 * Ganancia de lo vendido: todo lo que se gano con la nota, se haya cobrado
 * o no. Se cuenta el dia de la venta.
 */
export function gananciaDeLoVendido(nota: NotaConCargo & { items: ItemVendido[] }) {
  return nota.items.reduce((acc, item) => acc + margenDeItem(item), 0) + cargoComoGanancia(nota);
}

/**
 * La parte de la ganancia de una nota que ya esta respaldada por dinero
 * recibido: por producto, segun cuanto de ESE producto ya se pago (via
 * PagoAsignacion), mas la parte del cargo a domicilio ya pagada.
 */
export function gananciaCobradaDeNota(
  nota: NotaConCargo & {
    items: (ItemVendido & { pagoAsignaciones: { montoAsignado: unknown }[] })[];
    pagos?: { montoCargoDomicilio?: unknown; cancelado?: boolean }[];
  }
) {
  const deProductos = nota.items.reduce((acc, item) => {
    const subtotal = num(item.cantidad) * num(item.precioUnitario);
    const asignado = item.pagoAsignaciones.reduce((a, x) => a + num(x.montoAsignado), 0);
    const porcentajeCobrado = subtotal > 0 ? asignado / subtotal : 0;
    return acc + margenDeItem(item) * porcentajeCobrado;
  }, 0);
  return deProductos + (nota.cargoEsUtilidad ? cargoYaPagado(nota.pagos ?? []) : 0);
}

/**
 * Ganancia de lo cobrado de UN pago: por cada peso asignado a un producto,
 * su margen (precio - costo) / precio, mas la parte del pago que cubre el
 * cargo a domicilio. Se cuenta el dia del pago.
 */
export function gananciaDeUnPago(pago: {
  montoCargoDomicilio?: unknown;
  asignaciones: { montoAsignado: unknown; ventaItem: { precioUnitario: unknown; costoUnitarioSnapshot: unknown } }[];
}) {
  const deProductos = pago.asignaciones.reduce((acc, a) => {
    const precio = num(a.ventaItem.precioUnitario);
    const margen = precio > 0 ? (precio - num(a.ventaItem.costoUnitarioSnapshot)) / precio : 0;
    return acc + num(a.montoAsignado) * margen;
  }, 0);
  return deProductos + num(pago.montoCargoDomicilio);
}

// ======================= REPARTO DE UN PAGO =======================

function cargoYaPagado(pagos: { montoCargoDomicilio?: unknown; cancelado?: boolean }[]) {
  return pagos.filter((p) => !p.cancelado).reduce((acc, p) => acc + num(p.montoCargoDomicilio), 0);
}

/** Lo que le falta por cubrir a un renglon: subtotal menos lo ya asignado en pagos anteriores. */
export function restanteDeItem(item: { cantidad: unknown; precioUnitario: unknown; pagoAsignaciones?: { montoAsignado: unknown }[] }) {
  const subtotal = num(item.cantidad) * num(item.precioUnitario);
  const asignado = (item.pagoAsignaciones ?? []).reduce((acc, a) => acc + num(a.montoAsignado), 0);
  return Math.max(subtotal - asignado, 0);
}

/** Lo que falta por cubrir del cargo a domicilio (0 en notas anteriores al 2026-12-15). */
export function cargoPendiente(
  nota: NotaConCargo,
  pagos: { montoCargoDomicilio?: unknown; cancelado?: boolean }[]
) {
  if (!nota.cargoEsUtilidad) return 0;
  return Math.max(num(nota.cargoDomicilio) - cargoYaPagado(pagos), 0);
}

/**
 * Reparte un pago entre los renglones de la nota y el cargo a domicilio,
 * proporcional a lo que le falta a cada uno. Si el cliente paga de mas, el
 * excedente no se reparte (ya no le falta nada a nadie): queda solo como
 * saldo pendiente negativo de la nota.
 */
export function repartirPago(
  monto: number,
  renglones: { itemId: string; restante: number }[],
  cargoRestante: number
): { asignaciones: { itemId: string; monto: number }[]; montoCargo: number } {
  const pendientes = renglones.filter((r) => r.restante > 0);
  const cargo = Math.max(cargoRestante, 0);
  const totalRestante = pendientes.reduce((acc, r) => acc + r.restante, 0) + cargo;
  if (!(monto > 0) || totalRestante <= 0) return { asignaciones: [], montoCargo: 0 };

  const aRepartir = Math.min(monto, totalRestante);
  return {
    asignaciones: pendientes.map((r) => ({ itemId: r.itemId, monto: aRepartir * (r.restante / totalRestante) })),
    montoCargo: redondearCentavos(aRepartir * (cargo / totalRestante)),
  };
}

// ---------- Proveedores (cuentas por pagar) ----------
// Lo que le debes a un proveedor usa las mismas reglas que lo que te debe
// un cliente: una factura esta pagada/parcial/pendiente con estadoPagoNota.

/**
 * Saldo a favor de un proveedor segun sus pagos: lo que se le pago de mas
 * (excedenteAFavor) menos lo que ya se uso para pagar otras facturas
 * (pagos con metodo saldo_favor). Los pagos cancelados no cuentan. Debe
 * ser igual a Proveedor.saldoAFavor, que se guarda para no recalcularlo.
 */
export function saldoAFavorDePagosProveedor(
  pagos: { monto: unknown; metodoPago: string; excedenteAFavor: unknown; cancelado: boolean }[]
) {
  let saldo = 0;
  for (const p of pagos) {
    if (p.cancelado) continue;
    saldo += Number(p.excedenteAFavor);
    if (p.metodoPago === 'saldo_favor') saldo -= Number(p.monto);
  }
  return redondearCentavos(saldo);
}

/**
 * Reparte el saldo a favor disponible entre las facturas que se van a
 * pagar, en orden: cada una se cubre primero con saldo a favor (hasta donde
 * alcance) y el resto con dinero.
 */
export function repartirSaldoAFavor(disponible: number, asignaciones: { compraId: string; monto: number }[]) {
  let restante = disponible;
  return asignaciones.map((a) => {
    const deFavor = redondearCentavos(Math.min(restante, a.monto));
    restante = redondearCentavos(restante - deFavor);
    return { compraId: a.compraId, deFavor, enDinero: redondearCentavos(a.monto - deFavor) };
  });
}

// ---------- Tarjeta de credito del negocio ----------
// Los gastos pagados con tarjeta de credito no mueven banco ni efectivo:
// forman una deuda con la tarjeta. Pagar la tarjeta (transferencia del
// banco) la baja. La deuda se calcula en vivo, nunca se guarda.

/**
 * Lo que se debe a la tarjeta: cargos (gastos con tarjeta_credito no
 * cancelados) menos pagos a la tarjeta no cancelados. Puede quedar negativo
 * (saldo a favor, por ejemplo si se cancela un gasto ya pagado).
 */
export function deudaTarjetaCredito(cargos: unknown[], pagos: unknown[]) {
  const suma = (montos: unknown[]) => montos.reduce<number>((acc, m) => acc + num(m), 0);
  return redondearCentavos(suma(cargos) - suma(pagos));
}

export type ErrorPagoTarjeta = 'MONTO_INVALIDO' | 'PAGO_MAYOR_QUE_DEUDA';

/**
 * Revisa un pago a la tarjeta: debe ser mayor a cero y no pasar de lo que
 * se debe (tolerancia de medio centavo). Regresa el code del problema, o
 * null si el pago es valido.
 */
export function validarPagoTarjeta(monto: number, deuda: number): ErrorPagoTarjeta | null {
  if (!Number.isFinite(monto) || monto <= 0) return 'MONTO_INVALIDO';
  if (monto > deuda + 0.005) return 'PAGO_MAYOR_QUE_DEUDA';
  return null;
}
