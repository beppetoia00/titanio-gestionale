"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requireSession } from "@/lib/auth";
import { flushQueue } from "@/lib/messaging/automations";
import { parseChatKey } from "@/lib/messaging/chat";
import { normalizePhone } from "@/lib/messaging/whatsapp";
import { createMeetLink } from "@/lib/google-calendar";

/** Destinatario WhatsApp di una conversazione (numero normalizzato) oppure null. */
export async function chatRecipient(key: string) {
  const { clientId, phone } = parseChatKey(key);
  let to = phone ?? "";
  if (clientId) {
    const c = await prisma.client.findUnique({ where: { id: clientId }, select: { mobile: true, mobilePrefix: true } });
    if (!c?.mobile) return null;
    to = normalizePhone(c.mobile, c.mobilePrefix);
  }
  return to ? { clientId: clientId ?? null, to } : null;
}

/** Invia un messaggio libero dalla chat (entro 24h dall'ultimo messaggio della cliente, come richiede WhatsApp). */
export async function sendChatMessage(key: string, formData: FormData) {
  const session = await requireSession();
  const body = String(formData.get("body") ?? "").trim();
  if (!body) return;
  const { clientId, phone } = parseChatKey(key);
  let to = phone ?? "";
  if (clientId) {
    const c = await prisma.client.findUnique({ where: { id: clientId }, select: { mobile: true, mobilePrefix: true } });
    if (!c?.mobile) return;
    to = normalizePhone(c.mobile, c.mobilePrefix);
  }
  if (!to) return;
  await prisma.messageLog.create({
    data: { clientId: clientId ?? null, to, channel: "WHATSAPP", body, status: "IN_CODA", scheduledFor: new Date(), relatedEntity: clientId ? `chat:${clientId}` : `chat:${to}`, fromName: session.name },
  });
  await flushQueue(5);
  revalidatePath(`/messaggi/chat/${key}`);
  revalidatePath("/messaggi");
}

/**
 * Videochiamata con la cliente: crea una stanza Google Meet (calendario del salone), manda il link su WhatsApp
 * e lo ritorna per aprirlo subito sul dispositivo dell'operatore.
 */
export async function startVideoCall(key: string): Promise<{ url?: string; error?: string }> {
  const session = await requireSession();
  const to = await chatRecipient(key);
  if (!to) return { error: "Nessun numero WhatsApp per questa conversazione" };
  const c = to.clientId ? await prisma.client.findUnique({ where: { id: to.clientId }, select: { firstName: true, lastName: true } }) : null;
  const who = c ? `${c.lastName} ${c.firstName}` : to.to;
  const meet = await createMeetLink(`Videochiamata · ${who}`);
  if ("error" in meet) return { error: meet.error };
  const nome = c?.firstName ? c.firstName.charAt(0).toUpperCase() + c.firstName.slice(1).toLowerCase() : "";
  const body = `Ciao${nome ? " " + nome : ""}! Ti stiamo chiamando in videochiamata da Titanio Parrucchieri 💇‍♀️\nEntra da qui: ${meet.url}`;
  await prisma.messageLog.create({
    data: { clientId: to.clientId, to: to.to, channel: "WHATSAPP", body, status: "IN_CODA", scheduledFor: new Date(), relatedEntity: to.clientId ? `chat:${to.clientId}` : `chat:${to.to}`, fromName: session.name },
  });
  await flushQueue(5);
  revalidatePath(`/messaggi/chat/${key}`);
  revalidatePath("/messaggi");
  return { url: meet.url };
}
