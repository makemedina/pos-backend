-- Catalogo de talleres de mantenimiento y campos de servicio (taller, notas).
-- Idempotente: se puede correr a mano antes del despliegue y de nuevo despues.

-- CreateTable
CREATE TABLE IF NOT EXISTS "TallerMantenimiento" (
    "id" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "telefono" TEXT,
    "direccion" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TallerMantenimiento_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "MantenimientoAutomovil" ADD COLUMN IF NOT EXISTS "tallerId" TEXT,
ADD COLUMN IF NOT EXISTS "notas" TEXT;

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'MantenimientoAutomovil_tallerId_fkey') THEN
    ALTER TABLE "MantenimientoAutomovil" ADD CONSTRAINT "MantenimientoAutomovil_tallerId_fkey"
      FOREIGN KEY ("tallerId") REFERENCES "TallerMantenimiento"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
