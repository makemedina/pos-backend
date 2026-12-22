-- Vehiculos sin odometro (ej. la Tornado): no se les pide kilometraje al cargar
-- gasolina ni al registrar servicios. Idempotente.
ALTER TABLE "Automovil" ADD COLUMN IF NOT EXISTS "sinOdometro" BOOLEAN NOT NULL DEFAULT false;

UPDATE "Automovil" SET "sinOdometro" = true WHERE "nombre" ILIKE '%tornado%';
