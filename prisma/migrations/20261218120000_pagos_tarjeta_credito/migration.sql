-- Pagos de la tarjeta de credito del negocio (transferencia del banco a la tarjeta).
-- Idempotente: se puede correr a mano antes del despliegue y de nuevo despues.

-- CreateTable
CREATE TABLE IF NOT EXISTS "PagoTarjetaCredito" (
    "id" TEXT NOT NULL,
    "monto" DECIMAL(12,2) NOT NULL,
    "notas" TEXT,
    "fotoComprobanteKey" TEXT,
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "registradoPorId" TEXT NOT NULL,
    "cancelado" BOOLEAN NOT NULL DEFAULT false,
    "canceladoEn" TIMESTAMP(3),
    "canceladoPorId" TEXT,
    "autorizadoPorId" TEXT,

    CONSTRAINT "PagoTarjetaCredito_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "PagoTarjetaCredito_fecha_idx" ON "PagoTarjetaCredito"("fecha");

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PagoTarjetaCredito_registradoPorId_fkey') THEN
    ALTER TABLE "PagoTarjetaCredito" ADD CONSTRAINT "PagoTarjetaCredito_registradoPorId_fkey"
      FOREIGN KEY ("registradoPorId") REFERENCES "Usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PagoTarjetaCredito_canceladoPorId_fkey') THEN
    ALTER TABLE "PagoTarjetaCredito" ADD CONSTRAINT "PagoTarjetaCredito_canceladoPorId_fkey"
      FOREIGN KEY ("canceladoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PagoTarjetaCredito_autorizadoPorId_fkey') THEN
    ALTER TABLE "PagoTarjetaCredito" ADD CONSTRAINT "PagoTarjetaCredito_autorizadoPorId_fkey"
      FOREIGN KEY ("autorizadoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
