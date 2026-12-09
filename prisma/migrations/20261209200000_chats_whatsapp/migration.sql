-- Numero conectado directo a la API (sin app del celular).
ALTER TABLE "ConexionWhatsapp" ADD COLUMN "coexistencia" BOOLEAN NOT NULL DEFAULT true;

-- Chats del numero de la API, atendidos desde el POS.
CREATE TABLE "ChatWhatsapp" (
    "id" TEXT NOT NULL,
    "telefono" TEXT NOT NULL,
    "nombre" TEXT,
    "ultimoMensajeEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ultimoEntranteEn" TIMESTAMP(3),
    "ultimoTexto" TEXT,
    "noLeidos" INTEGER NOT NULL DEFAULT 0,
    "anuncio" TEXT,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChatWhatsapp_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MensajeChatWhatsapp" (
    "id" TEXT NOT NULL,
    "chatId" TEXT NOT NULL,
    "waId" TEXT,
    "entrante" BOOLEAN NOT NULL,
    "tipo" TEXT NOT NULL,
    "texto" TEXT,
    "mediaId" TEXT,
    "mediaMime" TEXT,
    "nombreArchivo" TEXT,
    "estado" TEXT,
    "error" TEXT,
    "usuarioId" TEXT,
    "usuarioNombre" TEXT,
    "enviadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MensajeChatWhatsapp_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ChatWhatsapp_telefono_key" ON "ChatWhatsapp"("telefono");
CREATE INDEX "ChatWhatsapp_ultimoMensajeEn_idx" ON "ChatWhatsapp"("ultimoMensajeEn");
CREATE UNIQUE INDEX "MensajeChatWhatsapp_waId_key" ON "MensajeChatWhatsapp"("waId");
CREATE INDEX "MensajeChatWhatsapp_chatId_enviadoEn_idx" ON "MensajeChatWhatsapp"("chatId", "enviadoEn");
CREATE INDEX "MensajeChatWhatsapp_mediaId_idx" ON "MensajeChatWhatsapp"("mediaId");

ALTER TABLE "MensajeChatWhatsapp" ADD CONSTRAINT "MensajeChatWhatsapp_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "ChatWhatsapp"("id") ON DELETE CASCADE ON UPDATE CASCADE;
