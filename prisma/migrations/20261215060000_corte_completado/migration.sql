-- Paso 2 del corte: el administrador lo completa (captura banco y cierra).
ALTER TABLE "CorteCaja" ADD COLUMN "completadoEn" TIMESTAMP(3);
ALTER TABLE "CorteCaja" ADD COLUMN "completadoPorNombre" TEXT;

-- Los cortes anteriores que ya tienen banco se dan por completados.
UPDATE "CorteCaja" SET "completadoEn" = "actualizadoEn" WHERE "saldoBancoContado" IS NOT NULL;
