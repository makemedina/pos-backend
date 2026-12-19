-- Modulo de Pedidos: lo que el cliente encarga para un dia agendado.
-- Idempotente: se puede correr a mano antes del despliegue y de nuevo despues.

-- CreateTable
CREATE TABLE IF NOT EXISTS "Pedido" (
    "id" TEXT NOT NULL,
    "folio" SERIAL NOT NULL,
    "clienteId" TEXT NOT NULL,
    "vendedorId" TEXT NOT NULL,
    "fechaEntrega" TIMESTAMP(3) NOT NULL,
    "notas" TEXT,
    "estado" TEXT NOT NULL DEFAULT 'pendiente',
    "ventaId" TEXT,
    "canceladoEn" TIMESTAMP(3),
    "canceladoPorId" TEXT,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadoEn" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Pedido_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "PedidoItem" (
    "id" TEXT NOT NULL,
    "pedidoId" TEXT NOT NULL,
    "varianteId" TEXT NOT NULL,
    "cantidad" DECIMAL(10,3) NOT NULL,
    "unidad" TEXT NOT NULL,
    "pesoReal" DECIMAL(10,3),
    "precioUnitario" DECIMAL(10,2) NOT NULL,
    "proveedorId" TEXT,
    "orden" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PedidoItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Pedido_ventaId_key" ON "Pedido"("ventaId");
CREATE INDEX IF NOT EXISTS "Pedido_fechaEntrega_idx" ON "Pedido"("fechaEntrega");
CREATE INDEX IF NOT EXISTS "Pedido_estado_idx" ON "Pedido"("estado");
CREATE INDEX IF NOT EXISTS "Pedido_clienteId_idx" ON "Pedido"("clienteId");
CREATE INDEX IF NOT EXISTS "PedidoItem_pedidoId_idx" ON "PedidoItem"("pedidoId");

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Pedido_clienteId_fkey') THEN
    ALTER TABLE "Pedido" ADD CONSTRAINT "Pedido_clienteId_fkey"
      FOREIGN KEY ("clienteId") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Pedido_vendedorId_fkey') THEN
    ALTER TABLE "Pedido" ADD CONSTRAINT "Pedido_vendedorId_fkey"
      FOREIGN KEY ("vendedorId") REFERENCES "Usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Pedido_ventaId_fkey') THEN
    ALTER TABLE "Pedido" ADD CONSTRAINT "Pedido_ventaId_fkey"
      FOREIGN KEY ("ventaId") REFERENCES "Venta"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Pedido_canceladoPorId_fkey') THEN
    ALTER TABLE "Pedido" ADD CONSTRAINT "Pedido_canceladoPorId_fkey"
      FOREIGN KEY ("canceladoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PedidoItem_pedidoId_fkey') THEN
    ALTER TABLE "PedidoItem" ADD CONSTRAINT "PedidoItem_pedidoId_fkey"
      FOREIGN KEY ("pedidoId") REFERENCES "Pedido"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PedidoItem_varianteId_fkey') THEN
    ALTER TABLE "PedidoItem" ADD CONSTRAINT "PedidoItem_varianteId_fkey"
      FOREIGN KEY ("varianteId") REFERENCES "Variante"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PedidoItem_proveedorId_fkey') THEN
    ALTER TABLE "PedidoItem" ADD CONSTRAINT "PedidoItem_proveedorId_fkey"
      FOREIGN KEY ("proveedorId") REFERENCES "Proveedor"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
