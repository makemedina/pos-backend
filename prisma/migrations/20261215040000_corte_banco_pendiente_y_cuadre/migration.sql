-- Banco pendiente (corte hecho por vendedor) y casilla "el efectivo cuadra".
ALTER TABLE "CorteCaja" ALTER COLUMN "saldoBancoContado" DROP NOT NULL;
ALTER TABLE "CorteCaja" ADD COLUMN "efectivoCuadra" BOOLEAN;
