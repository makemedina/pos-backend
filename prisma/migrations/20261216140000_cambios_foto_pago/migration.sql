-- Historial de cambios de foto de comprobante de pagos por transferencia.
-- Idempotente: se puede correr a mano antes del despliegue y de nuevo despues.

-- CreateTable
CREATE TABLE IF NOT EXISTS "CambioFotoPago" (
    "id" TEXT NOT NULL,
    "pagoId" TEXT NOT NULL,
    "keyAnterior" TEXT NOT NULL,
    "keyNueva" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CambioFotoPago_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CambioFotoPago_pagoId_idx" ON "CambioFotoPago"("pagoId");

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CambioFotoPago_pagoId_fkey') THEN
    ALTER TABLE "CambioFotoPago" ADD CONSTRAINT "CambioFotoPago_pagoId_fkey"
      FOREIGN KEY ("pagoId") REFERENCES "PagoVenta"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CambioFotoPago_usuarioId_fkey') THEN
    ALTER TABLE "CambioFotoPago" ADD CONSTRAINT "CambioFotoPago_usuarioId_fkey"
      FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
