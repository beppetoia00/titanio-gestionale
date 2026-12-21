-- Tempo operatore per ogni servizio dell'appuntamento (la differenza con durationMin è il tempo di posa)
ALTER TABLE "AppointmentService" ADD COLUMN "operatorMin" INTEGER;
-- Valorizza gli appuntamenti esistenti dal listino servizi
UPDATE "AppointmentService" aps SET "operatorMin" = LEAST(s."durationOperator", aps."durationMin")
FROM "Service" s WHERE aps."serviceId" = s.id AND aps."operatorMin" IS NULL AND s."durationOperator" > 0;
