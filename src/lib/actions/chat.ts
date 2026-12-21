"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requireSession } from "@/lib/auth";
import { flushQueue } from "@/lib/messaging/automations";
import { parseChatKey } from "@/lib/messaging/chat";
import { normalizePhone } from "@/lib/messaging/whatsapp";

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
