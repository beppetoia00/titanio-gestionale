-- Blacklist clienti (visibile solo all'amministratore)
ALTER TABLE "Client" ADD COLUMN "blacklist" BOOLEAN NOT NULL DEFAULT false;
