-- Invito Google Calendar via email alla cliente
ALTER TABLE "GoogleCalendarConfig" ADD COLUMN "inviteClients" BOOLEAN NOT NULL DEFAULT true;
