-- Mantenimiento de vehiculos: odometro, historial de servicios y gasolina con kilometraje.

-- AlterTable
ALTER TABLE "Automovil" ADD COLUMN "kilometraje" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "alertaMenor" TEXT,
ADD COLUMN "alertaMayor" TEXT;

-- AlterTable
ALTER TABLE "CategoriaGasto" ADD COLUMN "exigeKilometraje" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Gasto" ADD COLUMN "kilometraje" INTEGER,
ADD COLUMN "fotoKilometrajeKey" TEXT;

-- CreateTable
CREATE TABLE "MantenimientoAutomovil" (
    "id" TEXT NOT NULL,
    "automovilId" TEXT NOT NULL,
    "fecha" TIMESTAMP(3) NOT NULL,
    "tipo" TEXT NOT NULL,
    "descripcion" TEXT NOT NULL,
    "kilometraje" INTEGER,
    "costo" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "proveedor" TEXT,
    "registradoPorId" TEXT NOT NULL,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MantenimientoAutomovil_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MantenimientoAutomovil_automovilId_fecha_idx" ON "MantenimientoAutomovil"("automovilId", "fecha");

-- AddForeignKey
ALTER TABLE "MantenimientoAutomovil" ADD CONSTRAINT "MantenimientoAutomovil_automovilId_fkey" FOREIGN KEY ("automovilId") REFERENCES "Automovil"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MantenimientoAutomovil" ADD CONSTRAINT "MantenimientoAutomovil_registradoPorId_fkey" FOREIGN KEY ("registradoPorId") REFERENCES "Usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Subcategoria de gasolina: pide vehiculo, kilometraje y foto del odometro.
INSERT INTO "CategoriaGasto" ("id", "nombre", "departamento", "activa", "usoAutomovil", "exigeKilometraje")
SELECT gen_random_uuid()::text, 'Gasolina', 'Operativos', true, 'obligatorio', true
WHERE NOT EXISTS (SELECT 1 FROM "CategoriaGasto" WHERE "nombre" = 'Gasolina');
