-- CreateTable
CREATE TABLE "CredencialFaceId" (
    "id" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "credencialId" TEXT NOT NULL,
    "llavePublica" BYTEA NOT NULL,
    "contador" BIGINT NOT NULL DEFAULT 0,
    "transportes" TEXT[],
    "dispositivo" TEXT NOT NULL,
    "dominio" TEXT NOT NULL,
    "creadaEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ultimoUsoEn" TIMESTAMP(3),

    CONSTRAINT "CredencialFaceId_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CredencialFaceId_credencialId_key" ON "CredencialFaceId"("credencialId");

-- CreateIndex
CREATE INDEX "CredencialFaceId_usuarioId_idx" ON "CredencialFaceId"("usuarioId");

-- AddForeignKey
ALTER TABLE "CredencialFaceId" ADD CONSTRAINT "CredencialFaceId_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
