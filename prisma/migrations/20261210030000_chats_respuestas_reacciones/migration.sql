-- Respuestas citando un mensaje y reacciones con emoji en los chats.
ALTER TABLE "MensajeChatWhatsapp" ADD COLUMN "contextoWaId" TEXT;
ALTER TABLE "MensajeChatWhatsapp" ADD COLUMN "reaccionCliente" TEXT;
ALTER TABLE "MensajeChatWhatsapp" ADD COLUMN "reaccionNegocio" TEXT;
