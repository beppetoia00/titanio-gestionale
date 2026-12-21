"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireAdmin, requireSession } from "@/lib/auth";
import { renderTemplate, flushQueue } from "@/lib/messaging/automations";
import { normalizePhone } from "@/lib/messaging/whatsapp";
import type { AutomationTrigger, MessageChannel } from "@/generated/prisma/client";

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();

export async function saveTemplate(id: string | null, formData: FormData) {
  await requireAdmin();
  const data = {
    name: str(formData.get("name")),
    body: str(formData.get("body")),
    channel: (str(formData.get("channel")) || "WHATSAPP") as MessageChannel,
    metaTemplateName: str(formData.get("metaTemplateName")) || null,
  };
  if (!data.name || !data.body) return;
  if (id) await prisma.messageTemplate.update({ where: { id }, data });
  else await prisma.messageTemplate.create({ data });
  revalidatePath("/marketing");
  redirect("/marketing/modelli");
}

export async function deleteTemplate(id: string) {
  await requireAdmin();
  await prisma.automation.updateMany({ where: { templateId: id }, data: { templateId: null, active: false } });
  await prisma.messageTemplate.delete({ where: { id } });
  revalidatePath("/marketing");
}

export async function saveAutomation(trigger: AutomationTrigger, formData: FormData) {
  await requireAdmin();
  const templateId = str(formData.get("templateId")) || null;
  const data = {
    active: formData.get("active") === "on" && !!templateId,
    templateId,
    offsetMinutes: Number(formData.get("offsetHours") ?? 0) * 60 * (str(formData.get("offsetSign")) === "+" ? 1 : -1),
    sendHour: formData.has("sendHour") ? Number(formData.get("sendHour")) : null,
    daysThreshold: formData.has("daysThreshold") ? Number(formData.get("daysThreshold")) : null,
    skipIfAppointment: formData.get("skipIfAppointment") !== "off",
  };
  await prisma.automation.upsert({ where: { trigger }, update: data, create: { trigger, ...data } });
  revalidatePath("/marketing");
}

/** Invio manuale a un singolo cliente (dalla scheda o dalla pagina messaggi). */
export async function sendManualMessage(formData: FormData) {
  const session = await requireSession();
  const clientId = str(formData.get("clientId"));
  const body = str(formData.get("body"));
  if (!clientId || !body) return;
  const c = await prisma.client.findUniqueOrThrow({ where: { id: clientId } });
  if (!c.mobile) return;
  const salon = await prisma.salon.findUnique({ where: { id: "default" } });
  const text = renderTemplate(body, { nome: cap(c.firstName), cognome: cap(c.lastName), salone: salon?.name ?? "Titanio", punti: String(c.points) });
  await prisma.messageLog.create({
    data: { clientId, to: normalizePhone(c.mobile, c.mobilePrefix), channel: "WHATSAPP", body: text, status: "IN_CODA", scheduledFor: new Date(), relatedEntity: `manual:${session.userId}` },
  });
  await flushQueue(5);
  revalidatePath(`/clienti/${clientId}`);
  revalidatePath("/messaggi");
}

/** Campagna: accoda lo stesso messaggio a un segmento di clienti. */
export async function sendCampaign(formData: FormData) {
  await requireAdmin();
  const body = str(formData.get("body"));
  const segment = str(formData.get("segment"));
  const tagId = str(formData.get("tagId"));
  const when = str(formData.get("when")) ? new Date(str(formData.get("when"))) : new Date();
  if (!body) return;
  const since = (days: number) => new Date(Date.now() - days * 86400000);
  const where: Record<string, unknown> = { active: true, whatsappOptIn: true, mobile: { not: null }, privacyMarketing: true };
  if (segment === "inattivi90") where.sales = { none: { date: { gte: since(90) } } };
  if (segment === "inattivi180") where.sales = { none: { date: { gte: since(180) } } };
  if (segment === "attivi30") where.sales = { some: { date: { gte: since(30) } } };
  if (segment === "nuovi30") where.registeredAt = { gte: since(30) };
  if (segment === "compleanno_mese") {
    /* filtrato sotto */
  }
  if (tagId) where.tags = { some: { tagId } };
  let clients = await prisma.client.findMany({ where });
  if (segment === "compleanno_mese") {
    const m = new Date().getMonth();
    clients = clients.filter((c) => c.birthDate && c.birthDate.getMonth() === m);
  }
  const salon = await prisma.salon.findUnique({ where: { id: "default" } });
  const campaign = `campaign:${Date.now()}`;
  await prisma.messageLog.createMany({
    data: clients.map((c) => ({
      clientId: c.id,
      to: normalizePhone(c.mobile!, c.mobilePrefix),
      channel: "WHATSAPP" as const,
      body: renderTemplate(body, { nome: cap(c.firstName), cognome: cap(c.lastName), salone: salon?.name ?? "Titanio", punti: String(c.points) }),
      status: "IN_CODA" as const,
      scheduledFor: when,
      relatedEntity: campaign,
    })),
  });
  revalidatePath("/messaggi");
  redirect(`/messaggi?campagna=${encodeURIComponent(campaign)}&n=${clients.length}`);
}

export async function previewCampaignCount(segment: string, tagId: string) {
  await requireAdmin();
  const since = (days: number) => new Date(Date.now() - days * 86400000);
  const where: Record<string, unknown> = { active: true, whatsappOptIn: true, mobile: { not: null }, privacyMarketing: true };
  if (segment === "inattivi90") where.sales = { none: { date: { gte: since(90) } } };
  if (segment === "inattivi180") where.sales = { none: { date: { gte: since(180) } } };
  if (segment === "attivi30") where.sales = { some: { date: { gte: since(30) } } };
  if (segment === "nuovi30") where.registeredAt = { gte: since(30) };
  if (tagId) where.tags = { some: { tagId } };
  return prisma.client.count({ where });
}

export async function cancelMessage(id: string) {
  await requireSession();
  await prisma.messageLog.updateMany({ where: { id, status: "IN_CODA" }, data: { status: "ANNULLATO" } });
  revalidatePath("/messaggi");
}

export async function retryMessage(id: string) {
  await requireSession();
  await prisma.messageLog.updateMany({ where: { id, status: "ERRORE" }, data: { status: "IN_CODA", error: null, scheduledFor: new Date() } });
  await flushQueue(5);
  revalidatePath("/messaggi");
}

export async function flushNow() {
  await requireAdmin();
  await flushQueue(50);
  revalidatePath("/messaggi");
}

export async function saveLead(id: string | null, formData: FormData) {
  await requireSession();
  const data = {
    name: str(formData.get("name")),
    phone: str(formData.get("phone")) || null,
    email: str(formData.get("email")) || null,
    source: str(formData.get("source")) || null,
    status: str(formData.get("status")) || "nuovo",
    notes: str(formData.get("notes")) || null,
  };
  if (!data.name) return;
  if (id) await prisma.lead.update({ where: { id }, data });
  else await prisma.lead.create({ data });
  revalidatePath("/marketing/lead");
}

export async function convertLead(id: string) {
  await requireSession();
  const l = await prisma.lead.findUniqueOrThrow({ where: { id } });
  const [firstName, ...rest] = l.name.split(" ");
  const c = await prisma.client.create({
    data: { firstName: firstName ?? l.name, lastName: rest.join(" ") || "-", mobile: l.phone?.replace(/\D/g, "") || null, email: l.email, notes: l.notes },
  });
  await prisma.lead.update({ where: { id }, data: { status: "convertito" } });
  redirect(`/clienti/${c.id}`);
}

const cap = (s: string) => s.replace(/\b\w/g, (m) => m.toUpperCase());
