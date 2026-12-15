-- Cuanto efectivo y banco debia haber al cerrar el corte (ver src/services/cuadre.ts).
ALTER TABLE "CorteCaja" ADD COLUMN "efectivoEsperado" DECIMAL(12,2);
ALTER TABLE "CorteCaja" ADD COLUMN "bancoEsperado" DECIMAL(12,2);
