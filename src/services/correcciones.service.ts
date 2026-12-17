import { prisma } from '../prisma';
import { exigirAutorizacion, type ContextoAutorizacion } from './autorizacion';
import { redondearCentavos } from '../utils/dinero';
import { redondearKg } from './kilos';

/**
 * Correcciones de captura sobre compras y notas ya registradas, sin
 * cancelarlas: cambiar el producto de un renglon (se capturo uno por
 * otro) o el costo por kg de un renglon de compra. Conservan fecha,
 * folio y pagos -- lo que no se puede con cancelar y volver a capturar.
 *
 * Siempre necesitan autorizacion (services/autorizacion.ts), sin importar
 * el dia: cambian costos, inventario y
 * utilidad hacia atras. Cada correccion queda en BitacoraSeguridad
 * (evento compra.corregida / venta.corregida) con el antes y despues.
 */

export class CorreccionInvalidaError extends Error {}

export class StockInsuficienteCorreccionError extends Error {
  constructor(public disponible: number, public requerido: number) {
    super(
      `No hay suficiente existencia del producto correcto: hay ${disponible} kg y se necesitan ${requerido} kg.`
    );
  }
}

async function nombreDeVariante(id: string) {
  const v = await prisma.variante.findUnique({ where: { id }, include: { producto: true } });
  return v ? `${v.producto.nombre} ${v.marca}` : 'otro producto';
}

/** Quien autoriza la correccion de un renglon de compra (el costo nuevo va en detalle: lo filtra Visibilidad). */
async function autorizarCorreccionCompra(input: CorregirRenglonCompraInput, costoNuevo: number | undefined) {
  const lote = await prisma.loteInventario.findUnique({
    where: { id: input.loteId },
    include: { variante: { include: { producto: true } }, compra: { include: { proveedor: true } } },
  });
  const actual = lote ? `${lote.variante.producto.nombre} ${lote.variante.marca}` : 'un renglón';
  const cambios: string[] = [];
  if (input.varianteId) cambios.push(`cambiar a ${await nombreDeVariante(input.varianteId)}`);
  if (costoNuevo !== undefined) cambios.push('cambiar el costo por kg');
  return exigirAutorizacion(input.autorizacion, {
    tipo: 'correccion',
    exacta: { compraId: input.compraId, loteId: input.loteId, varianteId: input.varianteId ?? null, costoUnitario: costoNuevo ?? null },
    descripcion: `Corregir compra${lote?.compra?.proveedor ? ` de ${lote.compra.proveedor.nombre}` : ''}: ${actual} → ${cambios.join(' y ')}`,
    detalle: { costoAnterior: lote ? Number(lote.costoUnitario) : null, costoNuevo: costoNuevo ?? null },
  });
}

/** Quien autoriza cambiar el producto de un renglon de una nota. */
async function autorizarCorreccionVenta(input: CorregirRenglonVentaInput) {
  const item = await prisma.ventaItem.findUnique({
    where: { id: input.ventaItemId },
    include: { lote: { include: { variante: { include: { producto: true } } } }, venta: { include: { cliente: true } } },
  });
  const actual = item ? `${item.lote.variante.producto.nombre} ${item.lote.variante.marca}` : 'un renglón';
  return exigirAutorizacion(input.autorizacion, {
    tipo: 'correccion',
    exacta: { ventaId: input.ventaId, ventaItemId: input.ventaItemId, varianteId: input.varianteId },
    descripcion: `Corregir nota${item?.venta?.cliente ? ` de ${item.venta.cliente.nombre}` : ''}: ${actual} → ${await nombreDeVariante(input.varianteId)}`,
  });
}

function nombreVariante(v: { marca: string; producto: { nombre: string } }) {
  return `${v.producto.nombre} ${v.marca}`;
}

// ---------- COMPRAS ----------

export interface CorregirRenglonCompraInput {
  compraId: string;
  loteId: string;
  varianteId?: string;
  costoUnitario?: number;
  solicitadoPorId: string;
  autorizacion: ContextoAutorizacion;
}

/**
 * Corrige un renglon (lote) de una compra.
 *
 * - Producto: el lote pasa a la variante correcta. Lo que ya se vendio o
 *   ajusto de ese lote se mueve con el (fisicamente era ese producto).
 * - Costo: cambia el costo del lote, el costo guardado en las ventas y
 *   ajustes que salieron de el, y el total de la compra. Si con el nuevo
 *   total lo ya pagado sobra, el sobrante pasa al saldo a favor del
 *   proveedor (y se anota en los pagos como excedenteAFavor, para que
 *   cancelar uno de esos pagos despues lo revierta bien). Si falta, la
 *   compra queda con saldo pendiente.
 */
export async function corregirRenglonCompra(input: CorregirRenglonCompraInput) {
  const costoNuevo = input.costoUnitario === undefined ? undefined : redondearCentavos(Number(input.costoUnitario));
  if (costoNuevo !== undefined && (!Number.isFinite(costoNuevo) || costoNuevo < 0)) {
    throw new CorreccionInvalidaError('El costo por kg no es válido.');
  }
  const autorizadoPorId = await autorizarCorreccionCompra(input, costoNuevo);

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Compra" WHERE id = ${input.compraId} FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM "LoteInventario" WHERE id = ${input.loteId} FOR UPDATE`;

    const compra = await tx.compra.findUniqueOrThrow({ where: { id: input.compraId } });
    if (compra.cancelada) throw new CorreccionInvalidaError('La compra está cancelada.');

    const lote = await tx.loteInventario.findUniqueOrThrow({
      where: { id: input.loteId },
      include: { variante: { include: { producto: true } } },
    });
    if (lote.compraId !== compra.id) throw new CorreccionInvalidaError('Ese renglón no es de esta compra.');

    const costoAnterior = Number(lote.costoUnitario);
    const cambiaProducto = !!input.varianteId && input.varianteId !== lote.varianteId;
    const cambiaCosto = costoNuevo !== undefined && Math.abs(costoNuevo - costoAnterior) >= 0.005;
    if (!cambiaProducto && !cambiaCosto) throw new CorreccionInvalidaError('No hay nada que cambiar.');

    const detalle: Record<string, unknown> = {
      compraId: compra.id,
      numeroFactura: compra.numeroFactura,
      loteId: lote.id,
      cantidad: Number(lote.cantidadInicial),
      autorizadoPorId,
    };

    const ventasDelLote = await tx.ventaItem.count({ where: { loteId: lote.id } });
    detalle.renglonesVentaAfectados = ventasDelLote;

    if (cambiaProducto) {
      const nueva = await tx.variante.findUniqueOrThrow({
        where: { id: input.varianteId! },
        include: { producto: true },
      });
      await tx.loteInventario.update({ where: { id: lote.id }, data: { varianteId: nueva.id } });
      detalle.productoAntes = nombreVariante(lote.variante);
      detalle.productoDespues = nombreVariante(nueva);
    }

    if (cambiaCosto) {
      const cantidad = Number(lote.cantidadInicial);
      const delta = redondearCentavos(cantidad * (costoNuevo! - costoAnterior));

      await tx.loteInventario.update({ where: { id: lote.id }, data: { costoUnitario: costoNuevo } });
      await tx.ventaItem.updateMany({ where: { loteId: lote.id }, data: { costoUnitarioSnapshot: costoNuevo } });

      // El impacto en utilidad de un ajuste es cantidad x costo: se escala.
      if (costoAnterior > 0) {
        const ajustes = await tx.ajusteInventario.findMany({ where: { loteId: lote.id } });
        for (const a of ajustes) {
          await tx.ajusteInventario.update({
            where: { id: a.id },
            data: { impactoUtilidad: redondearCentavos((Number(a.impactoUtilidad) * costoNuevo!) / costoAnterior) },
          });
        }
      }

      const totalAnterior = Number(compra.total);
      const totalNuevo = redondearCentavos(totalAnterior + delta);
      // Lo que ya cubrieron los pagos (sin contar lo que se fue a saldo a favor).
      const aplicado = redondearCentavos(totalAnterior - Number(compra.saldoPendiente));
      let saldoNuevo = redondearCentavos(totalNuevo - aplicado);
      let excedente = 0;
      if (saldoNuevo < 0) {
        excedente = -saldoNuevo;
        saldoNuevo = 0;
      }

      await tx.compra.update({
        where: { id: compra.id },
        data: {
          total: totalNuevo,
          saldoPendiente: saldoNuevo,
          estadoPago: saldoNuevo <= 0 ? 'pagada' : aplicado > 0 ? 'parcial' : 'pendiente',
        },
      });

      if (excedente > 0) {
        // Se anota en los pagos vigentes, del mas reciente al mas viejo,
        // hasta donde cada uno habia cubierto factura.
        const pagos = await tx.pagoCompra.findMany({
          where: { compraId: compra.id, cancelado: false },
          orderBy: { fecha: 'desc' },
        });
        let porAnotar = excedente;
        for (const p of pagos) {
          if (porAnotar <= 0) break;
          const cubrio = redondearCentavos(Number(p.monto) - Number(p.excedenteAFavor));
          const aqui = redondearCentavos(Math.min(cubrio, porAnotar));
          if (aqui <= 0) continue;
          await tx.pagoCompra.update({
            where: { id: p.id },
            data: { excedenteAFavor: redondearCentavos(Number(p.excedenteAFavor) + aqui) },
          });
          porAnotar = redondearCentavos(porAnotar - aqui);
        }
        await tx.proveedor.update({
          where: { id: compra.proveedorId },
          data: { saldoAFavor: { increment: excedente } },
        });
      }

      Object.assign(detalle, {
        costoAntes: costoAnterior,
        costoDespues: costoNuevo,
        totalAntes: totalAnterior,
        totalDespues: totalNuevo,
        saldoPendienteDespues: saldoNuevo,
        saldoAFavorGenerado: excedente,
      });
    }

    return detalle;
  });
}

// ---------- VENTAS ----------

export interface CorregirRenglonVentaInput {
  ventaId: string;
  ventaItemId: string;
  varianteId: string;
  solicitadoPorId: string;
  autorizacion: ContextoAutorizacion;
}

/**
 * Cambia el producto de un renglon de una nota (se capturo uno por otro).
 * La cantidad regresa al lote de donde habia salido y se descuenta del
 * producto correcto, del lote mas viejo al mas nuevo (FIFO, igual que al
 * vender). El precio, el total, la fecha y los pagos no cambian; el costo
 * guardado pasa a ser el del lote nuevo. Si hace falta mas de un lote, el
 * renglon se parte en varios y lo cobrado de el se reparte por kilos.
 */
export async function corregirRenglonVenta(input: CorregirRenglonVentaInput) {
  const autorizadoPorId = await autorizarCorreccionVenta(input);

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Venta" WHERE id = ${input.ventaId} FOR UPDATE`;

    const venta = await tx.venta.findUniqueOrThrow({ where: { id: input.ventaId } });
    if (venta.cancelada) throw new CorreccionInvalidaError('La nota está cancelada.');

    const item = await tx.ventaItem.findUniqueOrThrow({
      where: { id: input.ventaItemId },
      include: { lote: { include: { variante: { include: { producto: true } } } }, pagoAsignaciones: true },
    });
    if (item.ventaId !== venta.id) throw new CorreccionInvalidaError('Ese renglón no es de esta nota.');
    if (item.lote.varianteId === input.varianteId) {
      throw new CorreccionInvalidaError('Ese renglón ya es de ese producto.');
    }

    const nueva = await tx.variante.findUniqueOrThrow({
      where: { id: input.varianteId },
      include: { producto: true },
    });

    // Mismo candado que crearVenta, para no vender dos veces el mismo stock.
    await tx.$queryRaw`SELECT id FROM "LoteInventario" WHERE "varianteId" = ${nueva.id} OR id = ${item.loteId} FOR UPDATE`;

    const lotes = await tx.loteInventario.findMany({
      where: { varianteId: nueva.id, cantidadDisponible: { gt: 0 } },
      orderBy: { fechaIngreso: 'asc' },
    });
    const cantidad = Number(item.cantidad);
    const disponible = redondearKg(lotes.reduce((acc, l) => acc + Number(l.cantidadDisponible), 0));
    if (disponible + 0.0005 < cantidad) {
      throw new StockInsuficienteCorreccionError(Math.round(disponible * 1000) / 1000, cantidad);
    }

    // Regresa la cantidad al lote equivocado.
    await tx.loteInventario.update({
      where: { id: item.loteId },
      data: { cantidadDisponible: { increment: item.cantidad } },
    });

    // Reparte la cantidad entre los lotes del producto correcto.
    const partes: { loteId: string; cantidad: number; costo: number }[] = [];
    let restante = cantidad;
    for (const l of lotes) {
      if (restante <= 0.0005) break;
      const deEste = Math.min(restante, Number(l.cantidadDisponible));
      const deEsteRedondeado = Math.round(deEste * 1000) / 1000;
      partes.push({ loteId: l.id, cantidad: deEsteRedondeado, costo: Number(l.costoUnitario) });
      await tx.loteInventario.update({
        where: { id: l.id },
        data: { cantidadDisponible: { decrement: deEsteRedondeado } },
      });
      restante = Math.round((restante - deEsteRedondeado) * 1000) / 1000;
    }

    // La primera parte se queda en el renglon original.
    const [primera, ...resto] = partes;
    await tx.ventaItem.update({
      where: { id: item.id },
      data: { loteId: primera.loteId, cantidad: primera.cantidad, costoUnitarioSnapshot: primera.costo },
    });

    if (resto.length > 0) {
      // Lo cobrado del renglon se reparte por kilos entre las partes.
      const fraccionPrimera = primera.cantidad / cantidad;
      const asignacionesOriginales = item.pagoAsignaciones.map((a) => ({
        id: a.id,
        pagoId: a.pagoId,
        monto: Number(a.montoAsignado),
        restante: Number(a.montoAsignado),
      }));
      for (const a of asignacionesOriginales) {
        const enPrimera = a.monto * fraccionPrimera;
        await tx.pagoAsignacion.update({ where: { id: a.id }, data: { montoAsignado: enPrimera } });
        a.restante -= enPrimera;
      }

      for (let i = 0; i < resto.length; i++) {
        const parte = resto[i];
        const nuevo = await tx.ventaItem.create({
          data: {
            ventaId: venta.id,
            loteId: parte.loteId,
            cantidad: parte.cantidad,
            precioLista: item.precioLista,
            precioUnitario: item.precioUnitario,
            costoUnitarioSnapshot: parte.costo,
            autorizadoPorId: item.autorizadoPorId,
            motivoAutorizacion: item.motivoAutorizacion,
          },
        });
        const esUltima = i === resto.length - 1;
        for (const a of asignacionesOriginales) {
          const monto = esUltima ? a.restante : a.monto * (parte.cantidad / cantidad);
          if (monto <= 0) continue;
          await tx.pagoAsignacion.create({
            data: { pagoId: a.pagoId, ventaItemId: nuevo.id, montoAsignado: monto },
          });
          a.restante -= monto;
        }
      }
    }

    return {
      ventaId: venta.id,
      folio: venta.folio,
      ventaItemId: item.id,
      cantidad,
      productoAntes: nombreVariante(item.lote.variante),
      productoDespues: nombreVariante(nueva),
      costoAntes: Number(item.costoUnitarioSnapshot),
      partes,
      autorizadoPorId,
    };
  });
}

// ---------- HISTORIAL ----------

/** Correcciones registradas en la bitacora para una compra o nota. */
export async function correccionesDe(objetivo: string) {
  const eventos = await prisma.bitacoraSeguridad.findMany({
    where: { objetivo, evento: { in: ['compra.corregida', 'venta.corregida'] }, resultado: 'ok' },
    orderBy: { creadoEn: 'asc' },
  });
  const ids = [
    ...new Set(
      eventos.flatMap((e) => [e.usuarioId, (e.detalle as any)?.autorizadoPorId]).filter(Boolean) as string[]
    ),
  ];
  const usuarios = await prisma.usuario.findMany({ where: { id: { in: ids } }, select: { id: true, nombre: true } });
  const nombre = (id?: string | null) => usuarios.find((u) => u.id === id)?.nombre ?? '—';

  return eventos.map((e) => {
    const d = (e.detalle ?? {}) as Record<string, any>;
    return {
      fecha: e.creadoEn,
      hizo: nombre(e.usuarioId),
      autorizo: nombre(d.autorizadoPorId),
      productoAntes: d.productoAntes ?? null,
      productoDespues: d.productoDespues ?? null,
      costoAntes: d.costoAntes ?? null,
      costoDespues: d.costoDespues ?? null,
      cantidad: d.cantidad ?? null,
    };
  });
}
