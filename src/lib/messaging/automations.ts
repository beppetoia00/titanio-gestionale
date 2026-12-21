import { format, addMinutes, subDays, startOfDay } from "date-fns";
import { it } from "date-fns/locale";
import { prisma } from "@/lib/db";
import { sendWhatsApp } from "./whatsapp";
import { splitMediaBody } from "./media";
import type { AutomationTrigger } from "@/generated/prisma/client";

type Ctx = { clientId?: string; appointmentId?: string; saleId?: string };

export function renderTemplate(body: string, vars: Record<string, string | undefined>) {
  return body.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) => vars[k] ?? "");
}

async function varsFor(ctx: Ctx) {
  const salon = await prisma.salon.findUnique({ where: { id: "default" } });
  const vars: Record<string, string | undefined> = { salone: salon?.name ?? "Titanio" };
  let clientId = ctx.clientId;
  if (ctx.appointmentId) {
    const a = await prisma.appointment.findUnique({
      where: { id: ctx.appointmentId },
      include: { client: true, operator: true, services: true },
    });
    if (a) {
      clientId = a.clientId ?? clientId;
      vars.data = format(a.startAt, "EEEE d MMMM", { locale: it });
      vars.ora = format(a.startAt, "HH:mm");
      vars.operatore = a.operator?.name ?? "";
      vars.servizi = a.services.map((s) => s.name).join(", ");
    }
  }
  if (clientId) {
    const c = await prisma.client.findUnique({ where: { id: clientId } });
    if (c) {
      vars.nome = cap(c.firstName);
      vars.cognome = cap(c.lastName);
      vars.punti = String(c.points);
    }
  }
  return { vars, clientId };
}

const cap = (s: string) => s.replace(/\b\w/g, (m) => m.toUpperCase());

/**
 * Mette in coda un messaggio automatico se l'automazione è attiva.
 * Non invia subito: il cron (/api/cron/messaggi) spedisce quando arriva il momento.
 */
export async function enqueueAutomation(trigger: AutomationTrigger, ctx: Ctx, when?: Date) {
  const auto = await prisma.automation.findUnique({ where: { trigger }, include: { template: true } });
  if (!auto?.active || !auto.template) return null;
  const { vars, clientId } = await varsFor(ctx);
  if (!clientId) return null;
  const client = await prisma.client.findUnique({ where: { id: clientId } });
  if (!client?.mobile || !client.whatsappOptIn || !client.active) return null;

  const related = ctx.appointmentId ? `appointment:${ctx.appointmentId}` : ctx.saleId ? `sale:${ctx.saleId}` : `client:${clientId}`;
  // evita duplicati per lo stesso trigger/entità
  const dup = await prisma.messageLog.findFirst({ where: { trigger, relatedEntity: related, status: { in: ["IN_CODA", "INVIATO", "CONSEGNATO", "LETTO"] } } });
  if (dup) return dup;

  let scheduledFor = when ?? new Date();
  if (!when && ctx.appointmentId && auto.offsetMinutes) {
    const a = await prisma.appointment.findUnique({ where: { id: ctx.appointmentId } });
    if (a) scheduledFor = addMinutes(a.startAt, auto.offsetMinutes);
  } else if (!when && auto.offsetMinutes) {
    scheduledFor = addMinutes(new Date(), auto.offsetMinutes);
  }
  if (scheduledFor < new Date() && trigger === "PROMEMORIA_APPUNTAMENTO") return null; // troppo tardi

  return prisma.messageLog.create({
    data: {
      clientId,
      to: `${client.mobilePrefix}${client.mobile}`,
      channel: auto.channel,
      trigger,
      body: renderTemplate(auto.template.body, vars),
      status: "IN_CODA",
      scheduledFor,
      relatedEntity: related,
    },
  });
}

/** Annulla i messaggi in coda legati a un'entità (es. appuntamento cancellato). */
export async function cancelQueued(relatedEntity: string) {
  await prisma.messageLog.updateMany({ where: { relatedEntity, status: "IN_CODA" }, data: { status: "ANNULLATO" } });
}

/** Riprogramma il promemoria di un appuntamento spostato. */
export async function rescheduleReminder(appointmentId: string) {
  await cancelQueued(`appointment:${appointmentId}`);
  await enqueueAutomation("PROMEMORIA_APPUNTAMENTO", { appointmentId });
}

/** Eseguito dal cron: spedisce i messaggi in coda arrivati a scadenza. */
/**
 * Variabili per i template approvati (Twilio Content {{1}}…{{n}} / Meta):
 * seguono l'ordine in cui i segnaposto compaiono nel testo del modello
 * (es. {{nome}}, {{data}}, {{ora}}, {{servizi}}; {{operatore}} resta disponibile ma non è usato nel promemoria).
 */
const placeholdersInOrder = (body: string) => [...new Set([...body.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]))];

async function templateParamsFor(templateBody: string, m: { relatedEntity: string | null; clientId: string | null }) {
  const [kind, id] = (m.relatedEntity ?? "").split(":");
  const ctx: Ctx =
    kind === "appointment" ? { appointmentId: id } : kind === "sale" ? { saleId: id, clientId: m.clientId ?? undefined } : { clientId: m.clientId ?? id };
  const { vars } = await varsFor(ctx);
  return placeholdersInOrder(templateBody).map((k) => vars[k] ?? "");
}

export async function flushQueue(limit = 100) {
  const due = await prisma.messageLog.findMany({
    where: { status: "IN_CODA", OR: [{ scheduledFor: null }, { scheduledFor: { lte: new Date() } }] },
    orderBy: { scheduledFor: "asc" },
    take: limit,
  });
  let sent = 0;
  for (const m of due) {
    // se è un promemoria di un appuntamento annullato, salta
    if (m.relatedEntity?.startsWith("appointment:")) {
      const a = await prisma.appointment.findUnique({ where: { id: m.relatedEntity.split(":")[1] } });
      if (!a || a.status === "ANNULLATO") {
        await prisma.messageLog.update({ where: { id: m.id }, data: { status: "ANNULLATO" } });
        continue;
      }
    }
    // se l'automazione usa un template approvato (Meta: nome, Twilio: Content SID HX…), lo passa al provider
    const auto = m.trigger ? await prisma.automation.findUnique({ where: { trigger: m.trigger }, include: { template: true } }) : null;
    const tpl = auto?.template?.metaTemplateName || undefined;
    const r = await sendWhatsApp(
      m.to,
      m.mediaUrl && !m.inbound ? splitMediaBody(m.body).caption : m.body,
      tpl && auto?.template ? { templateName: tpl, params: await templateParamsFor(auto.template.body, m) } : m.mediaUrl && !m.inbound ? { mediaUrl: m.mediaUrl } : undefined,
    );
    await prisma.messageLog.update({
      where: { id: m.id },
      data: r.ok ? { status: "INVIATO", sentAt: new Date(), providerId: r.providerId } : { status: "ERRORE", error: r.error },
    });
    if (r.ok) {
      sent++;
      if (m.relatedEntity?.startsWith("appointment:") && m.trigger === "PROMEMORIA_APPUNTAMENTO") {
        await prisma.appointment.update({ where: { id: m.relatedEntity.split(":")[1] }, data: { reminderSentAt: new Date() } });
      }
    }
  }
  return { processed: due.length, sent };
}

/** Eseguito dal cron una volta al giorno: compleanni, recupero assenti, promemoria mancanti. */
export async function runDailyAutomations() {
  const now = new Date();
  const out: Record<string, number> = {};

  // promemoria per appuntamenti futuri che non hanno ancora un messaggio in coda
  const reminder = await prisma.automation.findUnique({ where: { trigger: "PROMEMORIA_APPUNTAMENTO" } });
  if (reminder?.active) {
    const horizon = addMinutes(now, -reminder.offsetMinutes + 60);
    const apps = await prisma.appointment.findMany({
      where: { startAt: { gte: now, lte: horizon }, status: { in: ["PRENOTATO", "CONFERMATO"] }, clientId: { not: null }, reminderSentAt: null },
      select: { id: true },
    });
    let n = 0;
    for (const a of apps) if (await enqueueAutomation("PROMEMORIA_APPUNTAMENTO", { appointmentId: a.id })) n++;
    out.promemoria = n;
  }

  const bday = await prisma.automation.findUnique({ where: { trigger: "COMPLEANNO" } });
  if (bday?.active) {
    const rows = await prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM "Client" WHERE active AND "whatsappOptIn" AND mobile IS NOT NULL
      AND "birthDate" IS NOT NULL AND to_char("birthDate",'MM-DD') = to_char(now(),'MM-DD')`;
    const when = new Date(startOfDay(now));
    when.setHours(bday.sendHour ?? 9, 0, 0, 0);
    let n = 0;
    for (const r of rows) if (await enqueueAutomation("COMPLEANNO", { clientId: r.id }, when < now ? now : when)) n++;
    out.compleanni = n;
  }

  const win = await prisma.automation.findUnique({ where: { trigger: "RECUPERO_ASSENTI" } });
  if (win?.active) {
    const days = win.daysThreshold ?? 60;
    const since = subDays(now, days);
    const clients = await prisma.client.findMany({
      where: {
        active: true,
        whatsappOptIn: true,
        mobile: { not: null },
        sales: { some: {}, none: { date: { gte: since } } },
        appointments: { none: { startAt: { gte: now } } },
        messages: { none: { trigger: "RECUPERO_ASSENTI", createdAt: { gte: subDays(now, days) } } },
      },
      select: { id: true },
      take: 200,
    });
    const when = new Date(startOfDay(now));
    when.setHours(win.sendHour ?? 10, 0, 0, 0);
    let n = 0;
    for (const c of clients) if (await enqueueAutomation("RECUPERO_ASSENTI", { clientId: c.id }, when < now ? now : when)) n++;
    out.recupero = n;
  }
  return out;
}
