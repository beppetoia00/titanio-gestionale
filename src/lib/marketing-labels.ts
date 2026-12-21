import type { AutomationTrigger, MessageStatus } from "@/generated/prisma/client";

export const TRIGGER_LABEL: Record<AutomationTrigger, { title: string; desc: string; kind: "appointment" | "daily" | "event" }> = {
  PROMEMORIA_APPUNTAMENTO: { title: "Promemoria appuntamento", desc: "Inviato prima dell'appuntamento (es. 24 ore prima).", kind: "appointment" },
  CONFERMA_PRENOTAZIONE: { title: "Conferma prenotazione", desc: "Inviato subito quando l'appuntamento viene fissato.", kind: "event" },
  BENVENUTO: { title: "Benvenuto", desc: "Inviato quando si registra un nuovo cliente.", kind: "event" },
  COMPLEANNO: { title: "Auguri di compleanno", desc: "Inviato il giorno del compleanno all'ora scelta.", kind: "daily" },
  POST_VISITA: { title: "Ringraziamento post visita", desc: "Inviato dopo il pagamento in cassa (es. 2 ore dopo).", kind: "appointment" },
  RECUPERO_ASSENTI: { title: "Recupero clienti assenti", desc: "Inviato ai clienti che non vengono da X giorni.", kind: "daily" },
  RECENSIONE: { title: "Richiesta recensione", desc: "Inviato dopo la visita per chiedere una recensione Google.", kind: "appointment" },
  SCADENZA_ABBONAMENTO: { title: "Scadenza abbonamento", desc: "Inviato X giorni prima della scadenza dell'abbonamento.", kind: "daily" },
  PROMEMORIA_RITORNO: { title: "Promemoria di ritorno", desc: "Inviato in base alla frequenza abituale del cliente.", kind: "daily" },
};

export const STATUS_LABEL: Record<MessageStatus, { label: string; cls: string }> = {
  IN_CODA: { label: "in coda", cls: "bg-ivory text-stone" },
  INVIATO: { label: "inviato", cls: "bg-ok/10 text-ok" },
  CONSEGNATO: { label: "consegnato", cls: "bg-ok/10 text-ok" },
  LETTO: { label: "letto", cls: "bg-ok/15 text-ok" },
  ERRORE: { label: "errore", cls: "bg-danger/10 text-danger" },
  ANNULLATO: { label: "annullato", cls: "bg-grey/10 text-grey" },
};
