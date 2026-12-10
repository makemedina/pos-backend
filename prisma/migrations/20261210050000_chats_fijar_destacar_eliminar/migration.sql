-- Fijar, destacar y eliminar (solo en el POS) mensajes de los chats.
ALTER TABLE "MensajeChatWhatsapp" ADD COLUMN "fijadoEn" TIMESTAMP(3);
ALTER TABLE "MensajeChatWhatsapp" ADD COLUMN "destacado" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "MensajeChatWhatsapp" ADD COLUMN "eliminadoEn" TIMESTAMP(3);
ALTER TABLE "MensajeChatWhatsapp" ADD COLUMN "eliminadoPor" TEXT;
