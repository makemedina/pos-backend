-- AlterTable
ALTER TABLE "Automovil" ADD COLUMN "kilometraje" INTEGER NOT NULL DEFAULT 0;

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
    "proximoKilometraje" INTEGER,
    "proximaFecha" TIMESTAMP(3),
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
