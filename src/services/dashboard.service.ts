import { prisma } from '../prisma';
import { fechaLocalDesdeString } from '../utils/fecha';

interface DashboardFilters {
  periodo?: string;
  desde?: string;
  hasta?: string;
}

function sumaPagosPorMetodo(pagos: { metodoPago: string; monto: unknown }[], metodo: string) {
  return pagos
    .filter((p) => p.metodoPago === metodo)
    .reduce((acc, p) => acc + Number(p.monto), 0);
}

function fechaKey(fecha: Date) {
  const d = new Date(fecha);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseDate(value: string, endOfDay = false) {
  const date = fechaLocalDesdeString(value);
  if (Number.isNaN(date.getTime())) {
    return null;
  }

  if (endOfDay) {
    date.setHours(23, 59, 59, 999);
  } else {
    date.setHours(0, 0, 0, 0);
  }

  return date;
}

// Semana calendario de lunes a domingo, "semanasAtras" semanas atras de
// la semana actual (0 = esta semana, 1 = semana pasada, 2 = hace 2
// semanas, etc.) -- no son "los ultimos 7 dias", son semanas calendario.
function calcularSemana(hoy: Date, semanasAtras: number) {
  const diaSemana = hoy.getDay(); // 0=domingo ... 6=sabado
  const diffLunes = diaSemana === 0 ? 6 : diaSemana - 1;
  const lunesEstaSemana = new Date(hoy);
  lunesEstaSemana.setDate(hoy.getDate() - diffLunes);
  const lunes = new Date(lunesEstaSemana);
  lunes.setDate(lunesEstaSemana.getDate() - semanasAtras * 7);
  lunes.setHours(0, 0, 0, 0);
  const domingo = new Date(lunes);
  domingo.setDate(lunes.getDate() + 6);
  domingo.setHours(23, 59, 59, 999);
  return { inicio: lunes, fin: domingo };
}

function obtenerRango(periodo: string, desde?: string, hasta?: string) {
  const hoy = new Date();
  const fin = new Date(hoy);
  const inicio = new Date(hoy);

  switch (periodo) {
    case 'todos':
      inicio.setFullYear(2000, 0, 1);
      inicio.setHours(0, 0, 0, 0);
      fin.setFullYear(2100, 0, 1);
      fin.setHours(23, 59, 59, 999);
      break;
    case 'dia':
      inicio.setHours(0, 0, 0, 0);
      fin.setHours(23, 59, 59, 999);
      break;
    case 'ayer': {
      const ayer = new Date(hoy);
      ayer.setDate(hoy.getDate() - 1);
      ayer.setHours(0, 0, 0, 0);
      const finAyer = new Date(ayer);
      finAyer.setHours(23, 59, 59, 999);
      inicio.setTime(ayer.getTime());
      fin.setTime(finAyer.getTime());
      break;
    }
    case 'antier': {
      const antier = new Date(hoy);
      antier.setDate(hoy.getDate() - 2);
      antier.setHours(0, 0, 0, 0);
      const finAntier = new Date(antier);
      finAntier.setHours(23, 59, 59, 999);
      inicio.setTime(antier.getTime());
      fin.setTime(finAntier.getTime());
      break;
    }
    case 'semana': {
      const r = calcularSemana(hoy, 0);
      inicio.setTime(r.inicio.getTime());
      fin.setTime(r.fin.getTime());
      break;
    }
    case 'semana_pasada': {
      const r = calcularSemana(hoy, 1);
      inicio.setTime(r.inicio.getTime());
      fin.setTime(r.fin.getTime());
      break;
    }
    case 'hace_2_semanas': {
      const r = calcularSemana(hoy, 2);
      inicio.setTime(r.inicio.getTime());
      fin.setTime(r.fin.getTime());
      break;
    }
    case 'hace_3_semanas': {
      const r = calcularSemana(hoy, 3);
      inicio.setTime(r.inicio.getTime());
      fin.setTime(r.fin.getTime());
      break;
    }
    case 'mes':
      inicio.setDate(1);
      inicio.setHours(0, 0, 0, 0);
      fin.setHours(23, 59, 59, 999);
      break;
    case 'anio':
      inicio.setMonth(0, 1);
      inicio.setHours(0, 0, 0, 0);
      fin.setHours(23, 59, 59, 999);
      break;
    case 'rango': {
      const desdeDate = desde ? parseDate(desde, false) : null;
      const hastaDate = hasta ? parseDate(hasta, true) : null;
      if (desdeDate) inicio.setTime(desdeDate.getTime());
      else {
        inicio.setDate(1);
        inicio.setHours(0, 0, 0, 0);
      }
      if (hastaDate) fin.setTime(hastaDate.getTime());
      else fin.setHours(23, 59, 59, 999);
      break;
    }
    default:
      inicio.setDate(1);
      inicio.setHours(0, 0, 0, 0);
      fin.setHours(23, 59, 59, 999);
      break;
  }

  return { inicio, fin };
}

export async function obtenerDashboard(filters: DashboardFilters = {}) {
  const periodo = filters.periodo || 'todos';
  const { inicio, fin } = obtenerRango(periodo, filters.desde, filters.hasta);

  const [ventas, gastos, clientesNuevos] = await Promise.all([
    prisma.venta.findMany({
      where: {
        fecha: {
          gte: inicio,
          lte: fin,
        },
        cancelada: false,
      },
      include: {
        items: {
          include: {
            lote: {
              include: {
                variante: {
                  include: { producto: true },
                },
              },
            },
            // Necesario para "utilidad cobrada": cuanto de este producto
            // ya se pago de verdad, no solo lo que dice la nota completa
            // (una venta a credito puede tener parte pagada y parte no).
            pagoAsignaciones: true,
          },
        },
        pagos: { orderBy: { fecha: 'asc' } },
        cliente: true,
        vendedor: true,
      },
    }),
    prisma.gasto.findMany({
      where: {
        fecha: {
          gte: inicio,
          lte: fin,
        },
        cancelado: false,
      },
      include: { categoria: true, proveedor: true },
      orderBy: { fecha: 'desc' },
    }),
    // Clientes dados de alta en el periodo, con cuantas ventas (no
    // canceladas, de cualquier fecha) tienen -- para "Ventas por origen":
    // de los que llegaron por anuncio, cuantos ya compraron.
    prisma.cliente.findMany({
      where: { fechaAlta: { gte: inicio, lte: fin } },
      select: { origen: true, _count: { select: { ventas: { where: { cancelada: false } } } } },
    }),
  ]);

  // Utilidad por FECHA DE PAGO: lo que se cobro en el periodo (de ventas
  // de cualquier fecha, incluidas notas viejas), convertido a utilidad con
  // el margen de cada producto al que se asigno el pago. A diferencia de
  // utilidadCobrada (que se queda en el periodo de la venta), esta no
  // cambia despues: un abono de hoy cuenta hoy.
  const pagosDelPeriodo = await prisma.pagoVenta.findMany({
    where: { fecha: { gte: inicio, lte: fin }, cancelado: false, venta: { cancelada: false } },
    include: {
      asignaciones: { include: { ventaItem: true } },
      venta: { select: { id: true, folio: true, fecha: true, cliente: { select: { nombre: true } } } },
    },
    orderBy: { fecha: 'desc' },
  });
  const pagosConUtilidad = pagosDelPeriodo.map((pago) => {
    const utilidad = pago.asignaciones.reduce((acc, a) => {
      const precio = Number(a.ventaItem.precioUnitario);
      const margen = precio > 0 ? (precio - Number(a.ventaItem.costoUnitarioSnapshot)) / precio : 0;
      return acc + Number(a.montoAsignado) * margen;
    }, 0);
    return {
      pagoId: pago.id,
      fecha: pago.fecha,
      metodoPago: pago.metodoPago,
      monto: Number(pago.monto),
      utilidad,
      ventaId: pago.venta.id,
      folio: pago.venta.folio,
      fechaVenta: pago.venta.fecha,
      cliente: pago.venta.cliente.nombre,
    };
  });
  const utilidadPorPagos = pagosConUtilidad.reduce((acc, p) => acc + p.utilidad, 0);

  const totalVentas = ventas.reduce((acc, venta) => acc + Number(venta.total), 0);
  const totalCobrado = ventas.reduce(
    (acc, venta) => acc + (Number(venta.total) - Number(venta.saldoPendiente)),
    0
  );

  // kg vendidos y las dos utilidades se calculan juntas, item por item:
  // - utilidadBruta ("en papel"): el margen completo de cada producto,
  //   se haya cobrado o no todavia (venta a credito sin abonar cuenta
  //   igual que una de contado).
  // - utilidadCobrada: ese mismo margen, pero prorrateado por cuanto de
  //   ESE producto en especifico ya se pago de verdad (via
  //   PagoAsignacion) -- misma logica que calcularUtilidadVenta() usa
  //   para una sola nota, aqui sumada sobre todo el periodo.
  let kgVendidos = 0;
  let utilidadBruta = 0;
  let utilidadCobrada = 0;
  for (const venta of ventas) {
    for (const item of venta.items) {
      const cantidad = Number(item.cantidad);
      const subtotal = cantidad * Number(item.precioUnitario);
      const costo = cantidad * Number(item.costoUnitarioSnapshot);
      const margenItem = subtotal - costo;

      kgVendidos += cantidad;
      utilidadBruta += margenItem;

      const totalAsignado = item.pagoAsignaciones.reduce((acc, a) => acc + Number(a.montoAsignado), 0);
      const porcentajeCobrado = subtotal > 0 ? totalAsignado / subtotal : 0;
      utilidadCobrada += margenItem * porcentajeCobrado;
    }
  }

  const totalGastos = gastos.reduce((acc, gasto) => acc + Number(gasto.monto), 0);

  const ventasCantidad = ventas.length;
  const ticketMedio = ventasCantidad > 0 ? totalVentas / ventasCantidad : 0;

  // % de efectivo vs transferencia: se calcula del dinero REALMENTE
  // cobrado por cada metodo (suma de PagoVenta.monto), no del total de la
  // venta bajo un solo metodo "adivinado" -- un pago inicial se puede
  // repartir entre efectivo y transferencia en la misma venta. Lo que
  // sigue a credito sin cobrar no cuenta para este porcentaje.
  const ventasEfectivo = ventas.reduce((acc, v) => acc + sumaPagosPorMetodo(v.pagos, 'efectivo'), 0);
  const ventasTransferencia = ventas.reduce((acc, v) => acc + sumaPagosPorMetodo(v.pagos, 'transferencia'), 0);
  const baseConMetodoPago = ventasEfectivo + ventasTransferencia;
  const porcentajeEfectivo = baseConMetodoPago > 0 ? (ventasEfectivo / baseConMetodoPago) * 100 : 0;

  const productosMasVendidos = ventas.reduce<Record<string, number>>((acc, venta) => {
    venta.items.forEach((item) => {
      const nombre = item.lote.variante.producto.nombre;
      acc[nombre] = (acc[nombre] || 0) + Number(item.cantidad);
    });
    return acc;
  }, {});

  const productosMasVendidosPorValor = ventas.reduce<Record<string, number>>((acc, venta) => {
    venta.items.forEach((item) => {
      const nombre = item.lote.variante.producto.nombre;
      const subtotal = Number(item.cantidad) * Number(item.precioUnitario);
      acc[nombre] = (acc[nombre] || 0) + subtotal;
    });
    return acc;
  }, {});

  const mejoresClientesPorValor = ventas.reduce<Record<string, number>>((acc, venta) => {
    const nombre = venta.cliente.nombre;
    acc[nombre] = (acc[nombre] || 0) + Number(venta.total);
    return acc;
  }, {});

  // Desglose para el detalle al hacer click en un producto o un cliente
  // de las dos listas de arriba: por cada producto, cuanto le compro
  // cada cliente (y viceversa) -- mismo valor por linea (cantidad x
  // precioUnitario) que ya usa productosMasVendidosPorValor.
  const productoPorCliente: Record<string, Record<string, number>> = {};
  const clientePorProducto: Record<string, Record<string, number>> = {};
  // Mismo desglose que clientePorProducto, pero en kg en vez de valor --
  // para la pestaña "por volumen" del detalle de un cliente.
  const clientePorProductoVolumen: Record<string, Record<string, number>> = {};
  for (const venta of ventas) {
    const nombreCliente = venta.cliente.nombre;
    for (const item of venta.items) {
      const nombreProducto = item.lote.variante.producto.nombre;
      const cantidad = Number(item.cantidad);
      const subtotal = cantidad * Number(item.precioUnitario);

      (productoPorCliente[nombreProducto] ??= {})[nombreCliente] =
        (productoPorCliente[nombreProducto]?.[nombreCliente] || 0) + subtotal;

      (clientePorProducto[nombreCliente] ??= {})[nombreProducto] =
        (clientePorProducto[nombreCliente]?.[nombreProducto] || 0) + subtotal;

      (clientePorProductoVolumen[nombreCliente] ??= {})[nombreProducto] =
        (clientePorProductoVolumen[nombreCliente]?.[nombreProducto] || 0) + cantidad;
    }
  }

  const ventasPorVendedor = ventas.reduce<Record<string, number>>((acc, venta) => {
    const nombre = venta.vendedor.nombre;
    acc[nombre] = (acc[nombre] || 0) + Number(venta.total);
    return acc;
  }, {});

  // Desglose dia por dia de cada metrica principal, para que el
  // frontend pueda mostrar el detalle al hacer click en una tarjeta.
  interface AcumuladoDia {
    facturacion: number;
    ventasCantidad: number;
    ganancia: number;
    utilidadCobrada: number;
    kgVendidos: number;
    totalCobrado: number;
    gastos: number;
    ventasEfectivo: number;
    ventasTransferencia: number;
  }
  const porDiaMap = new Map<string, AcumuladoDia>();
  function obtenerDia(key: string): AcumuladoDia {
    let dia = porDiaMap.get(key);
    if (!dia) {
      dia = {
        facturacion: 0,
        ventasCantidad: 0,
        ganancia: 0,
        utilidadCobrada: 0,
        kgVendidos: 0,
        totalCobrado: 0,
        gastos: 0,
        ventasEfectivo: 0,
        ventasTransferencia: 0,
      };
      porDiaMap.set(key, dia);
    }
    return dia;
  }

  for (const venta of ventas) {
    const dia = obtenerDia(fechaKey(venta.fecha));
    dia.facturacion += Number(venta.total);
    dia.ventasCantidad += 1;
    dia.totalCobrado += Number(venta.total) - Number(venta.saldoPendiente);
    for (const item of venta.items) {
      const cantidad = Number(item.cantidad);
      const subtotal = cantidad * Number(item.precioUnitario);
      const costo = cantidad * Number(item.costoUnitarioSnapshot);
      const margenItem = subtotal - costo;
      dia.kgVendidos += cantidad;
      dia.ganancia += margenItem;
      const totalAsignado = item.pagoAsignaciones.reduce((acc, a) => acc + Number(a.montoAsignado), 0);
      const porcentajeCobrado = subtotal > 0 ? totalAsignado / subtotal : 0;
      dia.utilidadCobrada += margenItem * porcentajeCobrado;
    }
    dia.ventasEfectivo += sumaPagosPorMetodo(venta.pagos, 'efectivo');
    dia.ventasTransferencia += sumaPagosPorMetodo(venta.pagos, 'transferencia');
  }
  for (const gasto of gastos) {
    obtenerDia(fechaKey(gasto.fecha)).gastos += Number(gasto.monto);
  }

  const detallePorDia = Array.from(porDiaMap.entries())
    .map(([fecha, d]) => {
      const baseMetodoDia = d.ventasEfectivo + d.ventasTransferencia;
      return {
        fecha,
        facturacion: d.facturacion,
        ventasCantidad: d.ventasCantidad,
        ticketMedio: d.ventasCantidad > 0 ? d.facturacion / d.ventasCantidad : 0,
        ganancia: d.ganancia,
        utilidadCobrada: d.utilidadCobrada,
        kgVendidos: d.kgVendidos,
        totalCobrado: d.totalCobrado,
        gastos: d.gastos,
        utilidadNeta: d.ganancia - d.gastos,
        utilidadNetaCobrada: d.utilidadCobrada - d.gastos,
        porcentajeEfectivo: baseMetodoDia > 0 ? (d.ventasEfectivo / baseMetodoDia) * 100 : 0,
      };
    })
    .sort((a, b) => b.fecha.localeCompare(a.fecha)); // mas reciente primero

  // Se manda la lista COMPLETA ordenada (no solo un top-N) -- el frontend
  // decide cuantos mostrar por default y ofrece "mostrar todos" sin tener
  // que pedirle nada nuevo al servidor.
  const productosMasVendidosPorValorTodos = Object.entries(productosMasVendidosPorValor).sort((a, b) => b[1] - a[1]);
  const mejoresClientesPorValorTodos = Object.entries(mejoresClientesPorValor).sort((a, b) => b[1] - a[1]);

  // El detalle se arma para todos los productos/clientes, no solo los
  // primeros -- al usar "mostrar todos" cualquiera debe poder clickearse.
  const detalleProductosPorValor = Object.fromEntries(
    productosMasVendidosPorValorTodos.map(([nombre]) => [
      nombre,
      Object.entries(productoPorCliente[nombre] ?? {}).sort((a, b) => b[1] - a[1]),
    ])
  );
  const detalleClientesPorValor = Object.fromEntries(
    mejoresClientesPorValorTodos.map(([nombre]) => [
      nombre,
      Object.entries(clientePorProducto[nombre] ?? {}).sort((a, b) => b[1] - a[1]),
    ])
  );
  const detalleClientesPorVolumen = Object.fromEntries(
    mejoresClientesPorValorTodos.map(([nombre]) => [
      nombre,
      Object.entries(clientePorProductoVolumen[nombre] ?? {}).sort((a, b) => b[1] - a[1]),
    ])
  );

  // Seccion "Ventas por origen": como llegaron los clientes (anuncio,
  // vendedor, ...) y cuanto compraron en el periodo. Sirve para comparar
  // contra lo que reporta Meta. Los clientes sin origen capturado (los
  // dados de alta antes de existir el campo) caen en "sin_dato".
  interface AcumuladoOrigen {
    origen: string;
    totalVentas: number;
    utilidadBruta: number;
    ventasCantidad: number;
    clientes: Map<string, number>;
    clientesNuevos: number;
    clientesNuevosQueCompraron: number;
  }
  const porOrigenMap = new Map<string, AcumuladoOrigen>();
  function obtenerOrigen(origen: string | null): AcumuladoOrigen {
    const clave = origen || 'sin_dato';
    let grupo = porOrigenMap.get(clave);
    if (!grupo) {
      grupo = {
        origen: clave,
        totalVentas: 0,
        utilidadBruta: 0,
        ventasCantidad: 0,
        clientes: new Map(),
        clientesNuevos: 0,
        clientesNuevosQueCompraron: 0,
      };
      porOrigenMap.set(clave, grupo);
    }
    return grupo;
  }
  for (const venta of ventas) {
    const grupo = obtenerOrigen(venta.cliente.origen);
    grupo.totalVentas += Number(venta.total);
    grupo.ventasCantidad += 1;
    grupo.clientes.set(venta.cliente.nombre, (grupo.clientes.get(venta.cliente.nombre) || 0) + Number(venta.total));
    for (const item of venta.items) {
      const cantidad = Number(item.cantidad);
      grupo.utilidadBruta += cantidad * Number(item.precioUnitario) - cantidad * Number(item.costoUnitarioSnapshot);
    }
  }
  for (const cliente of clientesNuevos) {
    const grupo = obtenerOrigen(cliente.origen);
    grupo.clientesNuevos += 1;
    if (cliente._count.ventas > 0) grupo.clientesNuevosQueCompraron += 1;
  }
  const ventasPorOrigen = [...porOrigenMap.values()]
    .map((g) => ({
      origen: g.origen,
      totalVentas: g.totalVentas,
      utilidadBruta: g.utilidadBruta,
      ventasCantidad: g.ventasCantidad,
      clientesConCompra: g.clientes.size,
      clientesNuevos: g.clientesNuevos,
      clientesNuevosQueCompraron: g.clientesNuevosQueCompraron,
      clientes: [...g.clientes.entries()].sort((a, b) => b[1] - a[1]),
    }))
    .sort((a, b) => b.totalVentas - a.totalVentas || b.clientesNuevos - a.clientesNuevos);

  // Seccion "Gastos" del dashboard: total por categoria (de mayor a
  // menor), cada una con sus gastos individuales para el detalle al
  // hacer click -- los gastos ya vienen del mas reciente al mas viejo.
  const gastosPorCategoriaMap = new Map<
    string,
    {
      categoria: string;
      departamento: string;
      total: number;
      gastos: { id: string; fecha: Date; concepto: string; monto: number; metodoPago: string; proveedor: string | null }[];
    }
  >();
  for (const gasto of gastos) {
    let grupo = gastosPorCategoriaMap.get(gasto.categoriaId);
    if (!grupo) {
      grupo = { categoria: gasto.categoria.nombre, departamento: gasto.categoria.departamento, total: 0, gastos: [] };
      gastosPorCategoriaMap.set(gasto.categoriaId, grupo);
    }
    grupo.total += Number(gasto.monto);
    grupo.gastos.push({
      id: gasto.id,
      fecha: gasto.fecha,
      concepto: gasto.concepto,
      monto: Number(gasto.monto),
      metodoPago: gasto.metodoPago,
      proveedor: gasto.proveedor?.nombre ?? null,
    });
  }
  const gastosPorCategoria = [...gastosPorCategoriaMap.values()].sort((a, b) => b.total - a.total);

  return {
    totalVentas,
    totalCobrado,
    utilidadBruta,
    utilidadCobrada,
    kgVendidos,
    totalGastos,
    gastosCantidad: gastos.length,
    gastosPorCategoria,
    utilidadNeta: utilidadBruta - totalGastos,
    // Igual que utilidadNeta, pero restando los gastos de la utilidad
    // COBRADA en vez de la "en papel" -- cuanto dinero real le queda al
    // negocio despues de gastos, sin contar lo que todavia esta pendiente
    // de cobro en ventas a credito.
    utilidadNetaCobrada: utilidadCobrada - totalGastos,
    utilidadPorPagos,
    utilidadNetaPorPagos: utilidadPorPagos - totalGastos,
    pagosConUtilidad,
    ventasCantidad,
    ticketMedio,
    porcentajeEfectivo,
    productosMasVendidos: Object.entries(productosMasVendidos).sort((a, b) => b[1] - a[1]),
    productosMasVendidosPorValor: productosMasVendidosPorValorTodos,
    mejoresClientesPorValor: mejoresClientesPorValorTodos,
    detalleProductosPorValor,
    detalleClientesPorValor,
    detalleClientesPorVolumen,
    ventasPorVendedor: Object.entries(ventasPorVendedor).sort((a, b) => b[1] - a[1]),
    ventasPorOrigen,
    detallePorDia,
  };
}
