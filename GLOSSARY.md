# Glosario de Mr Carnes POS

Palabras del negocio y qué significan exactamente en el sistema. Las reglas
de dinero de clientes viven en un solo módulo: `src/services/cuentas.ts`.
Si una regla cambia, cambia ahí.

## Dinero de clientes

**Nota**: una venta (`Venta`). Puede ser de contado o a crédito.

**Saldo pendiente de una nota**: lo que falta por pagar de esa nota.
Si es negativo, el cliente pagó de más y ese excedente es **saldo a favor**.

**Saldo a favor**: dinero que el cliente pagó de más (saldo pendiente
negativo en alguna nota). Se resta de lo que debe y puede usarse como
forma de pago en otra nota.

**Nota que cuenta para el saldo**: nota no cancelada que es a crédito, o
que es de contado pero quedó con saldo a favor.

**Saldo total del cliente**: todo lo que debe el cliente: la suma del
saldo pendiente de sus notas que cuentan para el saldo (incluye la cartera
vencida y el saldo a favor, que resta) más su saldo inicial viejo.
Es el que se ve en Clientes, en el recibo de la venta y en la balanza del corte.

**Cartera vencida**: notas a crédito de más de 1 año, notas sin productos
(saldos heredados de antes del sistema) y el saldo inicial viejo del
cliente. Se siguen cobrando, pero se ven aparte.

**Cartera vigente**: lo que se ve en Cartera: el saldo total sin la
cartera vencida.

**Estado de pago de una nota**: `pagada` si ya no debe nada (saldo ≤ 0),
`pendiente` si no ha pagado nada, `parcial` si pagó una parte.

**Cobrado**: lo que ya se pagó de una nota: total − saldo pendiente.

## Ganancia (utilidad)

**Ganancia de lo vendido**: por cada producto vendido, (precio − costo) ×
cantidad, más el cargo a domicilio completo. Se cuenta el día de la venta,
aunque sea a crédito. La usa el corte del día.

**Ganancia de lo cobrado**: la parte de ganancia que trae cada pago: por
cada peso asignado a un producto, su margen (precio − costo) / precio, más
la parte del pago que cubre el cargo a domicilio. Se cuenta el día del
pago. La usa el dashboard.

Las dos son la misma ganancia vista en días distintos; nunca se suman entre sí.

**Cargo a domicilio**: lo que se cobra por llevar el pedido. Cuenta
completo como ganancia (el costo del envío va en Gastos). Cada pago de una
nota lleva su parte proporcional del cargo (desde el 2026-12-15; los pagos
anteriores no la tienen).

## Corte de caja

Las cuentas del corte viven en `src/services/cuadre.ts`. El servidor hace
las cuentas; la pantalla solo resta lo que se va contando.

**Efectivo que debía haber**: mientras el corte no se cierra, el saldo de
efectivo en vivo del sistema (lo mueven ventas, abonos, compras, gastos,
pagos a proveedores y depósitos). Al guardar el corte (o volver a contar)
se guarda ese número con el corte, y ya cerrado se muestra siempre el
guardado. Los cortes anteriores al 2026-12-15 no lo tienen: se calcula con
el efectivo del corte anterior más los movimientos del día.

**Banco que debía haber**: igual, con el saldo de banco en vivo; se guarda
cuando se captura el banco (el vendedor no lo captura, lo completa el admin).

**Balanza**: todo lo que tiene el negocio menos lo que debe: efectivo +
banco + cartera (saldo total de todos los clientes) + inventario a costo −
lo que se debe a proveedores − lo que se debe a la tarjeta de crédito.
**Balanza esperada**: la del corte anterior +
ganancia de lo vendido − gastos.

## Tarjeta de crédito del negocio

La regla vive en `src/services/cuentas.ts` (`deudaTarjetaCredito`,
`validarPagoTarjeta`) y el servicio en `src/services/tarjetaCredito.service.ts`.
Hay una sola tarjeta.

**Tarjeta de crédito (gastos)**: forma de pago `tarjeta_credito` de un
gasto. El gasto cuenta como gasto del día (utilidad, gastos del corte) pero
no mueve banco ni efectivo: crece lo que se debe a la tarjeta. La forma de
pago "Tarjeta" a secas es de débito y sí resta del banco.

**Lo que se debe a la tarjeta**: gastos con tarjeta de crédito no cancelados
− pagos de tarjeta no cancelados. Se calcula en vivo, no se guarda. Resta en
la balanza, igual que lo que se debe a proveedores. Puede quedar negativo
(saldo a favor en la tarjeta, por ejemplo si se cancela un gasto ya pagado).

**Pago de tarjeta**: transferencia del banco a la tarjeta de crédito. Resta
del saldo de banco y baja lo que se debe a la tarjeta. No es un gasto (el
gasto ya se contó al registrarlo). No puede ser mayor que lo que se debe ni
que el saldo del banco; lleva foto del comprobante y se puede cancelar (con
las reglas de Cancelaciones).

## Cancelaciones

La regla vive en `src/services/cancelaciones.ts` y la usan ventas, compras,
pagos de clientes, pagos a proveedores, gastos, depósitos y pagos de tarjeta.

**Cancelar libre**: algo de hoy, con el corte de hoy todavía abierto.
**Necesita autorización**: algo de un día anterior, o algo de hoy cuando el
corte de hoy ya se cerró (completado), porque cambiaría un corte que ya se
cuadró. Ver "Autorización" abajo.

**Corte guardado con el banco pendiente**: cuenta como abierto (decisión del
dueño, 2026-12-15). Solo el corte completado pide autorización para cancelar.

## Proveedores (cuentas por pagar)

Las facturas de proveedores usan las mismas reglas de Cuentas que las notas
de clientes: **pagada / parcial / pendiente** con `estadoPagoNota`.

**Saldo a favor de un proveedor**: lo que se le pagó de más (excedente de
cada pago) menos lo que ya se usó para pagar otras facturas (pagos
"saldo a favor"), sin contar cancelados. Se guarda en
`Proveedor.saldoAFavor` y siempre debe ser igual a esa suma
(`saldoAFavorDePagosProveedor`).

## Lo que puede ver cada quien

Vive en un solo módulo: `src/services/visibilidad.ts`. Toda respuesta del
servidor pasa por ahí y se le quitan los campos que la persona no puede ver.

**Visibilidad**: la tabla de quién ve qué. Costos (de lotes, compras, lo
vendido y el valor de un ajuste) → quien tenga *ver costos*. Utilidad o
ganancia → quien tenga *ver utilidad*. Banco (saldo, contado, lo que debía
haber) → solo el administrador. Resultado del negocio en el corte (balanza,
utilidad del día, gastos del día, valor del inventario) → solo el
administrador, aunque el vendedor tenga *ver utilidad*.

**Precio bajo costo**: el precio queda debajo del costo de alguno de los
lotes que gastaría la venta (del más viejo al más nuevo). Necesita
autorización. A quien no ve costos el servidor solo le contesta sí o no
(`POST /api/ventas/revisar-precio`), nunca el costo.

## Autorización

Permiso de un administrador (o de alguien con "puede autorizar") para hacer
algo que el vendedor solo no puede: vender bajo costo, cancelar algo de un
día anterior o con el corte cerrado, ajustar inventario y corregir un
renglón. Vive en `src/services/autorizacion.ts` (servidor) y
`src/autorizacion.ts` + `EsperaAutorizacion.tsx` (pantalla). Decidido por el
dueño el 2026-12-15; el PIN de entrada ya **no** autoriza nada.

**Solicitud**: lo que crea el servidor cuando alguien sin permiso intenta la
acción (`REQUIERE_AUTORIZACION`). Avisa por push a quien puede aprobar y
aparece en la pantalla **Autorizaciones** (con contador). Caduca en 10 min.

**Aprobación**: desde el celular de quien aprueba; el primero que contesta
gana. Sirve **una sola vez** y solo para esa acción exacta (huella de lo que
se iba a hacer: si cambia el precio, la cantidad o el producto, se pide otra).

**Código**: 6 dígitos que quien aprueba genera desde la solicitud para
dictarlo por teléfono. Mismas reglas: una vez, esa solicitud, 10 min. 5
códigos equivocados bloquean al vendedor 15 min.

**Quien puede autorizar** no pide nada: el servidor le aprueba lo suyo y lo
anota como autorizado por él mismo.

**Descripción vs. detalle**: la descripción (lo que lee el vendedor) nunca
lleva costos; los costos van en `detalle` con nombre `costo*`, y Visibilidad
los quita a quien no puede verlos.

Todo queda en la bitácora: `autorizacion.solicitada`, `.aprobada`,
`.rechazada`, `.codigo_generado`, `.codigo_invalido`, `.usada`.
