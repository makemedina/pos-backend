-- El cargo a domicilio cuenta como ganancia en las notas nuevas (ver
-- src/services/cuentas.ts). Las notas existentes quedan en false.
ALTER TABLE "Venta" ADD COLUMN "cargoEsUtilidad" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "PagoVenta" ADD COLUMN "montoCargoDomicilio" DECIMAL(12,2) NOT NULL DEFAULT 0;
