import { Prisma } from '@prisma/client';
import { prisma } from '../prisma';
import { autorizarCancelacion } from './cancelaciones';
import { exigirAutorizacion, type ContextoAutorizacion } from './autorizacion';
import { consumirSaldoAFavor, restaurarSaldoAFavor } from './saldoAFavor.service';
import { redondearCentavos } from '../utils/dinero';
import { estadoPagoNota, saldoTotalCliente, repartirPago, gananciaDeLoVendido, gananciaCobradaDeNota, margenDeItem } from './cuentas';
import { redondearKg } from './kilos';

interface ItemVentaInput {
  varianteId: string;
  cantidad: number;       // kg que el cliente quiere comprar
  precioUnitario: number; // precio final acordado (puede diferir del precio de lista)
}

interface PagoInicialInput {
  monto: number;
  metodoPago: string; // 'efectivo' | 'transferencia'
}

interface CrearVentaInput {
  vendedorId: string;
  // Si algun precio queda por debajo del costo: el motivo es obligatorio y
  // la venta necesita autorizacion (services/autorizacion.ts).
  motivoAutorizacion?: string;
  autorizacion?: ContextoAutorizacion;
  clienteId: string;
  items: ItemVentaInput[];
  esCredito: boolean;
  // El pago inicial se puede repartir entre varios metodos (ej. parte en
  // efectivo y parte por transferencia) -- 0, 1 o 2 entradas. Un arreglo
  // vacio o ausente equivale a credito total.
  pagos?: PagoInicialInput[];
  canalTicket?: string;
  // Cargo por servicio a domicilio que se suma al total de la nota (0 o
  // ausente = sin servicio a domicilio).
  cargoDomicilio?: number;
  // Id que genera el celular para una venta capturada sin conexion (ver
  // Venta.idLocal). Si ya existe una venta con este id, no se crea otra.
  idLocal?: string;
}

export class StockInsuficienteError extends Error {
  constructor(varianteId: string, disponible: number, solicitado: number) {
    super(
      `Stock insuficiente para la variante ${varianteId}: disponible ${disponible}kg, solicitado ${solicitado}kg`
    );
  }
}

export class MotivoBajoCostoFaltanteError extends Error {
  constructor() {
    super('Un precio de esta venta está por debajo del costo: escribe el motivo para pedir autorización.');
  }
}

/**
 * Que renglones de una venta quedan bajo costo, gastando los lotes en orden
 * (FIFO) como lo hara la venta: si el mismo producto viene en dos renglones,
 * el segundo empieza donde se quedo el primero.
 */
export function renglonesBajoCosto(
  items: { varianteId: string; cantidad: number; precioUnitario: number }[],
  lotesFifoPorVariante: Map<string, { costoUnitario: number; cantidadDisponible: number }[]>
): number[] {
  const restantes = new Map<string, { costoUnitario: number; cantidadDisponible: number }[]>();
  for (const [v, lotes] of lotesFifoPorVariante) restantes.set(v, lotes.map((l) => ({ ...l })));
  const bajo: number[] = [];
  items.forEach((item, i) => {
    const lotes = (restantes.get(item.varianteId) ?? []).filter((l) => l.cantidadDisponible > 0);
    if (consumoBajoCosto(lotes, item.cantidad, item.precioUnitario)) bajo.push(i);
    let restante = item.cantidad;
    for (const l of lotes) {
      if (restante <= 0) break;
      const usa = Math.min(restante, l.cantidadDisponible);
      l.cantidadDisponible -= usa;
      restante -= usa;
    }
  });
  return bajo;
}

/**
 * Regla de "precio bajo costo": vender `cantidad` a `precio` gasta los lotes
 * del mas viejo al mas nuevo (FIFO); si el precio queda debajo del costo de
 * cualquiera de los lotes que se gastarian, necesita autorizacion.
 * Es la misma regla que aplica crearVenta lote por lote.
 */
export function consumoBajoCosto(
  lotesFifo: { costoUnitario: number; cantidadDisponible: number }[],
  cantidad: number,
  precio: number
): boolean {
  let restante = cantidad;
  for (const lote of lotesFifo) {
    if (restante <= 0) break;
    if (precio < lote.costoUnitario) return true;
    restante -= Math.min(restante, lote.cantidadDisponible);
  }
  return false;
}

/**
 * Para la pantalla de venta de quien no puede ver costos: contesta solo si
 * el precio necesita autorizacion, sin revelar el costo.
 */
export async function precioRequiereAutorizacion(varianteId: string, cantidad: number, precio: number) {
  const lotes = await prisma.loteInventario.findMany({
    where: { varianteId, cantidadDisponible: { gt: 0 } },
    orderBy: { fechaIngreso: 'asc' },
  });
  return consumoBajoCosto(
    lotes.map((l) => ({ costoUnitario: Number(l.costoUnitario), cantidadDisponible: Number(l.cantidadDisponible) })),
    cantidad,
    precio
  );
}

export class CargoDomicilioInvalidoError extends Error {
  constructor() {
    super('El importe del servicio a domicilio debe ser un numero mayor o igual a cero.');
  }
}

export class ClienteSinCreditoError extends Error {
  constructor() {
    super('Este cliente no tiene autorizado comprar a credito.');
  }
}

/**
 * Registra una venta completa:
 * 1. Por cada item, descuenta stock de los lotes mas antiguos primero (FIFO).
 *    Si el lote mas viejo no alcanza, toma el resto del siguiente lote,
 *    generando varias lineas de VentaItem con su propio costo si es necesario.
 * 2. Si el precio ofrecido es menor al costo del lote, exige autorizacion.
 * 3. Si no hay stock suficiente en ningun lote, rechaza la venta completa
 *    (no se permite vender en negativo).
 * 4. Calcula el saldo pendiente segun si es credito/parcial/contado.
 * 5. Si hay pago inicial, reparte proporcionalmente entre las lineas
 *    (asignacion automatica por default).
 */
export async function crearVenta(input: CrearVentaInput) {
  if (input.idLocal) {
    const yaSubida = await ventaYaSubida(input.idLocal);
    if (yaSubida) return yaSubida;
  }

  try {
    // La venta se le avisa a Meta despues, desde una tarea programada (ver
    // enviarComprasPendientesAMeta), para no reportar ventas que se cancelan.
    return await prisma.$transaction((tx) => crearVentaEnTx(tx, input));
  } catch (err) {
    // Dos subidas simultaneas de la misma venta offline: la segunda choca
    // con el indice unico de idLocal -- se regresa la que gano.
    if (input.idLocal && err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      const yaSubida = await ventaYaSubida(input.idLocal);
      if (yaSubida) return yaSubida;
    }
    throw err;
  }
}

async function ventaYaSubida(idLocal: string) {
  const venta = await prisma.venta.findUnique({ where: { idLocal }, include: { items: true } });
  if (!venta) return null;
  return { venta, items: venta.items, saldoTotalCliente: null as number | null };
}

/**
 * El cuerpo de crearVenta, dentro de una transaccion ya abierta -- para
 * que confirmarCotizacion pueda marcar la cotizacion y crear la venta en
 * la misma transaccion (todo o nada).
 */
export async function crearVentaEnTx(tx: Prisma.TransactionClient, input: CrearVentaInput) {
  const cargoDomicilio = redondearCentavos(Number(input.cargoDomicilio ?? 0));
  if (!Number.isFinite(cargoDomicilio) || cargoDomicilio < 0) {
    throw new CargoDomicilioInvalidoError();
  }

  if (input.esCredito) {
    const cliente = await tx.cliente.findUniqueOrThrow({ where: { id: input.clienteId } });
    if (!cliente.permiteVentaCredito) {
      throw new ClienteSinCreditoError();
    }
  }

  // Bloquea los lotes de todas las variantes de la venta hasta que termine
  // la transaccion. Sin esto, dos ventas simultaneas del mismo producto
  // leen el mismo stock, las dos pasan la validacion y el lote queda en
  // negativo. Se bloquean en orden de varianteId para que dos ventas con
  // los mismos productos en distinto orden no se esperen una a la otra.
  const varianteIds = [...new Set(input.items.map((i) => i.varianteId))].sort();
  for (const varianteId of varianteIds) {
    await tx.$queryRaw`SELECT id FROM "LoteInventario" WHERE "varianteId" = ${varianteId} FOR UPDATE`;
  }

  const lineasCreadas: {
    loteId: string;
    cantidad: number;
    precioLista: number;
    precioUnitario: number;
    costoUnitarioSnapshot: number;
    autorizadoPorId?: string;
    motivoAutorizacion?: string;
    subtotal: number;
  }[] = [];

  let total = 0;

  // Antes de tocar nada: si algun precio queda bajo costo, se pide la
  // autorizacion una sola vez para toda la nota.
  let aprobadorBajoCosto: string | undefined;
  const motivo = String(input.motivoAutorizacion ?? '').trim();
  {
    const lotesPorVariante = new Map<string, { costoUnitario: number; cantidadDisponible: number }[]>();
    for (const varianteId of varianteIds) {
      const lotes = await tx.loteInventario.findMany({
        where: { varianteId, cantidadDisponible: { gt: 0 } },
        orderBy: { fechaIngreso: 'asc' },
      });
      lotesPorVariante.set(
        varianteId,
        lotes.map((l) => ({ costoUnitario: Number(l.costoUnitario), cantidadDisponible: Number(l.cantidadDisponible) }))
      );
    }
    const bajo = renglonesBajoCosto(input.items, lotesPorVariante);
    if (bajo.length > 0) {
      if (!motivo) throw new MotivoBajoCostoFaltanteError();
      if (!input.autorizacion) throw new Error('crearVenta: falta el contexto de autorizacion');
      const cliente = await tx.cliente.findUnique({ where: { id: input.clienteId }, select: { nombre: true } });
      const renglones = [];
      for (const i of bajo) {
        const item = input.items[i];
        const v = await tx.variante.findUniqueOrThrow({ where: { id: item.varianteId }, include: { producto: true } });
        renglones.push({
          producto: `${v.producto.nombre} ${v.marca}`,
          cantidad: item.cantidad,
          precioUnitario: item.precioUnitario,
          precioLista: Number(v.precioVenta),
          costoLote: lotesPorVariante.get(item.varianteId)?.[0]?.costoUnitario ?? null,
        });
      }
      const fmt = (n: number) => n.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
      aprobadorBajoCosto = await exigirAutorizacion(input.autorizacion, {
        tipo: 'venta_bajo_costo',
        exacta: {
          clienteId: input.clienteId,
          renglones: bajo.map((i) => ({
            varianteId: input.items[i].varianteId,
            cantidad: input.items[i].cantidad,
            precioUnitario: input.items[i].precioUnitario,
          })),
        },
        descripcion:
          `Vender bajo costo a ${cliente?.nombre ?? 'cliente'}: ` +
          renglones.map((r) => `${r.producto} ${r.cantidad} kg a ${fmt(r.precioUnitario)}/kg`).join('; ') +
          `. Motivo: ${motivo}`,
        detalle: { renglones, motivo },
      });
    }
  }

  for (const item of input.items) {
    const variante = await tx.variante.findUniqueOrThrow({
      where: { id: item.varianteId },
    });

    // Lotes con stock disponible, del mas viejo al mas nuevo (FIFO)
    const lotes = await tx.loteInventario.findMany({
      where: { varianteId: item.varianteId, cantidadDisponible: { gt: 0 } },
      orderBy: { fechaIngreso: 'asc' },
    });

    const stockTotal = redondearKg(
      lotes.reduce((acc, l) => acc + Number(l.cantidadDisponible), 0)
    );

    if (stockTotal < item.cantidad) {
      throw new StockInsuficienteError(item.varianteId, stockTotal, item.cantidad);
    }

    let cantidadRestante = item.cantidad;
    let autorizadoPorIdResuelto: string | undefined; // quien autorizo el precio bajo costo

    for (const lote of lotes) {
      if (cantidadRestante <= 0) break;

      const costoLote = Number(lote.costoUnitario);

      // Renglon bajo costo: lleva quien lo autorizo (ya se reviso arriba).
      if (item.precioUnitario < costoLote) {
        autorizadoPorIdResuelto = aprobadorBajoCosto;
      }

      const cantidadDeEsteLote = Math.min(
        cantidadRestante,
        Number(lote.cantidadDisponible)
      );

      // Descuenta del lote
      await tx.loteInventario.update({
        where: { id: lote.id },
        data: {
          cantidadDisponible: {
            decrement: cantidadDeEsteLote,
          },
        },
      });

      const subtotal = redondearCentavos(cantidadDeEsteLote * item.precioUnitario);
      total += subtotal;

      lineasCreadas.push({
        loteId: lote.id,
        cantidad: cantidadDeEsteLote,
        precioLista: Number(variante.precioVenta),
        precioUnitario: item.precioUnitario,
        costoUnitarioSnapshot: costoLote,
        autorizadoPorId: autorizadoPorIdResuelto,
        motivoAutorizacion: autorizadoPorIdResuelto ? motivo : undefined,
        subtotal,
      });

      cantidadRestante -= cantidadDeEsteLote;
    }
  }

  // El servicio a domicilio se cobra en la misma nota y cuenta como
  // ganancia (cargoEsUtilidad): cada pago lleva su parte proporcional del
  // cargo (ver repartirPago en cuentas.ts).
  total = redondearCentavos(total + cargoDomicilio);

  const pagosValidos = (input.pagos ?? []).filter((p) => p.monto > 0);
  const montoPagadoAhora = redondearCentavos(
    pagosValidos.reduce((acc, p) => acc + p.monto, 0)
  );

  const saldoPendiente = redondearCentavos(total - montoPagadoAhora);
  const estadoPago = estadoPagoNota(saldoPendiente, total);

  // NO se recorta a 0: si el cliente pago de mas (efectivo o
  // transferencia, credito o de contado), el excedente queda como
  // saldoPendiente negativo -- saldo a favor del cliente, que se resta
  // del resto de su cartera (igual que un abono de mas en cartera.service.ts).
  const venta = await tx.venta.create({
    data: {
      vendedorId: input.vendedorId,
      clienteId: input.clienteId,
      total,
      cargoDomicilio,
      cargoEsUtilidad: true,
      saldoPendiente,
      esCredito: input.esCredito,
      estadoPago,
      canalTicket: input.canalTicket,
      idLocal: input.idLocal,
    },
  });

  const items = [];
  for (const linea of lineasCreadas) {
    const ventaItem = await tx.ventaItem.create({
      data: {
        ventaId: venta.id,
        loteId: linea.loteId,
        cantidad: linea.cantidad,
        precioLista: linea.precioLista,
        precioUnitario: linea.precioUnitario,
        costoUnitarioSnapshot: linea.costoUnitarioSnapshot,
        autorizadoPorId: linea.autorizadoPorId,
        motivoAutorizacion: linea.motivoAutorizacion,
      },
    });
    items.push({ ...ventaItem, subtotal: linea.subtotal });
  }

  // Pago inicial: puede venir repartido en varios metodos (ej. parte en
  // efectivo y parte por transferencia) -- se crea un PagoVenta por cada
  // metodo con monto > 0, cada uno con su propio reparto proporcional
  // entre lineas (igual que un abono normal de Cartera).
  //
  // Cada pago se reparte entre las lineas y el cargo a domicilio segun lo
  // que le falta a cada uno (repartirPago en cuentas.ts). Si el cliente
  // pago de mas, el excedente no se reparte -- solo hasta cubrir lo que
  // en verdad restaba. restantePorItem/cargoRestante se van descontando
  // conforme se procesa cada metodo de pago.
  const restantePorItem = items.map((item) => item.subtotal);
  let cargoRestante = cargoDomicilio;

  for (const pagoInput of pagosValidos) {
    const reparto = repartirPago(
      pagoInput.monto,
      items.map((item, i) => ({ itemId: item.id, restante: restantePorItem[i] })),
      cargoRestante
    );
    const pago = await tx.pagoVenta.create({
      data: {
        ventaId: venta.id,
        monto: pagoInput.monto,
        metodoPago: pagoInput.metodoPago,
        montoCargoDomicilio: reparto.montoCargo,
      },
    });

    for (const a of reparto.asignaciones) {
      await tx.pagoAsignacion.create({
        data: { pagoId: pago.id, ventaItemId: a.itemId, montoAsignado: a.monto },
      });
      const i = items.findIndex((item) => item.id === a.itemId);
      restantePorItem[i] -= a.monto;
    }
    cargoRestante -= reparto.montoCargo;

    // El saldo bancario o en efectivo sube solo, segun el metodo de pago.
    // "saldo_favor" no es dinero nuevo: se descuenta del saldo a favor
    // que el cliente ya tenia en otras notas, no de efectivo/banco.
    if (pagoInput.metodoPago === 'transferencia') {
      await tx.configuracion.upsert({
        where: { id: 'singleton' },
        update: { saldoBancoActual: { increment: pagoInput.monto } },
        create: { id: 'singleton', saldoBancoActual: pagoInput.monto },
      });
    } else if (pagoInput.metodoPago === 'efectivo') {
      await tx.configuracion.upsert({
        where: { id: 'singleton' },
        update: { saldoEfectivoActual: { increment: pagoInput.monto } },
        create: { id: 'singleton', saldoEfectivoActual: pagoInput.monto },
      });
    } else if (pagoInput.metodoPago === 'saldo_favor') {
      const consumos = await consumirSaldoAFavor(tx, input.clienteId, pagoInput.monto, venta.id);
      await tx.pagoVenta.update({
        where: { id: pago.id },
        data: { consumosSaldoFavor: consumos as unknown as Prisma.InputJsonValue },
      });
    }
  }

  // El recibo muestra el saldo total actualizado del cliente.
  const saldoTotalClienteActual = await saldoTotalCliente(tx, input.clienteId);

  return { venta, items, saldoTotalCliente: saldoTotalClienteActual as number | null };
}

/**
 * Calcula la utilidad de una venta:
 * - utilidadDevengada: la ganancia total "en papel" (venta completa, se haya cobrado o no)
 * - utilidadCobrada: la parte de esa ganancia respaldada por dinero ya recibido,
 *   calculada por linea segun el % pagado de CADA producto (mas preciso que
 *   aplicar el % del total de la nota).
 */
export async function calcularUtilidadVenta(ventaId: string) {
  const venta = await prisma.venta.findUniqueOrThrow({
    where: { id: ventaId },
    include: {
      pagos: true,
      items: {
        include: {
          pagoAsignaciones: true,
          lote: { include: { variante: { include: { producto: true } } } },
        },
      },
    },
  });

  const items = venta.items.map((item) => ({
    producto: item.lote.variante.producto.nombre,
    marca: item.lote.variante.marca,
    cantidad: Number(item.cantidad),
    precioUnitario: Number(item.precioUnitario),
    costoUnitario: Number(item.costoUnitarioSnapshot),
    utilidad: margenDeItem(item),
  }));

  return {
    utilidadDevengada: gananciaDeLoVendido(venta),
    utilidadCobrada: gananciaCobradaDeNota(venta),
    items,
  };
}

export class VentaYaCanceladaError extends Error {
  constructor() {
    super('Esta venta ya estaba cancelada.');
  }
}

/**
 * Cancela una venta: regresa la cantidad de cada linea al lote de donde
 * salio (FIFO inverso), pone el saldo pendiente en cero (ya no se debe
 * nada de una venta que no existio), y deja registro de quien y cuando
 * la cancelo. No se borra nada -- la venta y sus items quedan en la base
 * de datos marcados como cancelados, para poder auditar despues.
 * Los reportes (historial, dashboard, corte, cartera, movimientos de
 * inventario) excluyen las ventas canceladas de sus totales.
 *
 * Si la venta es de un dia distinto al de hoy, cancelarla requiere
 * autorizacion por telefono+PIN de un administrador (igual que un ajuste
 * de inventario) -- no basta con que quien lo solicita este loggeado.
 */
export async function cancelarVenta(
  ventaId: string,
  solicitadoPorId: string,
  ctx: ContextoAutorizacion
) {
  const ventaActual = await prisma.venta.findUniqueOrThrow({ where: { id: ventaId } });
  if (ventaActual.cancelada) {
    throw new VentaYaCanceladaError();
  }

  const autorizadaPorId = await autorizarCancelacion([ventaActual.fecha], ctx, { objeto: 'nota', id: ventaActual.id, monto: Number(ventaActual.total), fecha: ventaActual.fecha });

  return prisma.$transaction(async (tx) => {
    // Se marca como cancelada PRIMERO, solo si todavia no lo estaba. El
    // UPDATE bloquea la fila: si llegan dos cancelaciones a la vez (doble
    // clic), la segunda espera, ya no encuentra la venta sin cancelar y se
    // rechaza -- en vez de regresar el stock y el dinero dos veces.
    const marcada = await tx.venta.updateMany({
      where: { id: ventaId, cancelada: false },
      data: {
        cancelada: true,
        canceladaEn: new Date(),
        canceladaPorId: solicitadoPorId,
        autorizadaPorId,
        saldoPendiente: 0,
      },
    });
    if (marcada.count === 0) {
      throw new VentaYaCanceladaError();
    }

    const venta = await tx.venta.findUniqueOrThrow({
      where: { id: ventaId },
      include: { items: true, pagos: { where: { cancelado: false } } },
    });

    for (const item of venta.items) {
      await tx.loteInventario.update({
        where: { id: item.loteId },
        data: { cantidadDisponible: { increment: item.cantidad } },
      });
    }

    // Si algo de lo pagado fue por transferencia o en efectivo, se le
    // regresa al saldo correspondiente -- esa venta ya no existe, ese
    // dinero no se debe seguir contando como ingresado por ella. Los pagos
    // ya cancelados no: esos ya se habian devuelto al cancelarlos.
    const pagadoPorTransferencia = venta.pagos
      .filter((p) => p.metodoPago === 'transferencia')
      .reduce((acc, p) => acc + Number(p.monto), 0);
    const pagadoEnEfectivo = venta.pagos
      .filter((p) => p.metodoPago === 'efectivo')
      .reduce((acc, p) => acc + Number(p.monto), 0);
    if (pagadoPorTransferencia > 0) {
      await tx.configuracion.upsert({
        where: { id: 'singleton' },
        update: { saldoBancoActual: { decrement: pagadoPorTransferencia } },
        create: { id: 'singleton', saldoBancoActual: -pagadoPorTransferencia },
      });
    }
    if (pagadoEnEfectivo > 0) {
      await tx.configuracion.upsert({
        where: { id: 'singleton' },
        update: { saldoEfectivoActual: { decrement: pagadoEnEfectivo } },
        create: { id: 'singleton', saldoEfectivoActual: -pagadoEnEfectivo },
      });
    }
    // Lo que se pago con saldo a favor regresa a las notas de donde salio.
    for (const pago of venta.pagos.filter((p) => p.metodoPago === 'saldo_favor')) {
      await restaurarSaldoAFavor(tx, pago);
    }

    const { items: _items, pagos: _pagos, ...ventaCancelada } = venta;
    return ventaCancelada;
  });
}
