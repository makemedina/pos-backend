-- CreateTable
CREATE TABLE "SolicitudAutorizacion" (
    "id" TEXT NOT NULL,
    "creadaEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiraEn" TIMESTAMP(3) NOT NULL,
    "tipo" TEXT NOT NULL,
    "huella" TEXT NOT NULL,
    "descripcion" TEXT NOT NULL,
    "detalle" JSONB,
    "solicitadoPorId" TEXT NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'pendiente',
    "resueltaPorId" TEXT,
    "resueltaEn" TIMESTAMP(3),
    "codigoHash" TEXT,
    "codigoExpira" TIMESTAMP(3),
    "codigoGeneradoPorId" TEXT,
    "usadaEn" TIMESTAMP(3),

    CONSTRAINT "SolicitudAutorizacion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SolicitudAutorizacion_estado_creadaEn_idx" ON "SolicitudAutorizacion"("estado", "creadaEn");

-- CreateIndex
CREATE INDEX "SolicitudAutorizacion_solicitadoPorId_huella_idx" ON "SolicitudAutorizacion"("solicitadoPorId", "huella");

