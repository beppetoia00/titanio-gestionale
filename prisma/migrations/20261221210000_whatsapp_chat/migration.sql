-- Chat WhatsApp a due vie: messaggi ricevuti, stato lettura, allegati
ALTER TABLE "MessageLog" ADD COLUMN "inbound" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "MessageLog" ADD COLUMN "readAt" TIMESTAMP(3);
ALTER TABLE "MessageLog" ADD COLUMN "mediaUrl" TEXT;
ALTER TABLE "MessageLog" ADD COLUMN "fromName" TEXT;
CREATE INDEX "MessageLog_to_createdAt_idx" ON "MessageLog"("to", "createdAt");
CREATE INDEX "MessageLog_inbound_readAt_idx" ON "MessageLog"("inbound", "readAt");
