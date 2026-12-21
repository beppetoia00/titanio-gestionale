import { NextResponse } from "next/server";
import { createHmac, timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/db";
import { findClientByPhone } from "@/lib/messaging/chat";
import type { MessageStatus } from "@/generated/prisma/client";

export const dynamic = "force-dynamic";

/**
 * Webhook Twilio per WhatsApp (da impostare sul sender come "When a message comes in" e come StatusCallback):
 *  - messaggio ricevuto dalla cliente → salvato come MessageLog in ingresso (chat)
 *  - aggiornamento stato di un messaggio inviato (delivered / read / failed)
 * Risponde con TwiML vuoto: nessuna risposta automatica, si risponde dal gestionale.
 */
const EMPTY_TWIML = `<?xml version="1.0" encoding="UTF-8"?><Response></Response>`;
const twiml = (status = 200) => new NextResponse(EMPTY_TWIML, { status, headers: { "content-type": "text/xml" } });

function validSignature(req: Request, params: Record<string, string>) {
  const token = process.env.TWILIO_AUTH_TOKEN;
  if (!token) return true; // sviluppo
  const header = req.headers.get("x-twilio-signature") ?? "";
  const base = process.env.APP_URL ? `${process.env.APP_URL.replace(/\/$/, "")}/api/whatsapp/webhook` : req.url;
  const candidates = [base, req.url];
  return candidates.some((url) => {
    const data = url + Object.keys(params).sort().map((k) => k + params[k]).join("");
    const expected = createHmac("sha1", token).update(data).digest("base64");
    try {
      return expected.length === header.length && timingSafeEqual(Buffer.from(expected), Buffer.from(header));
    } catch {
      return false;
    }
  });
}

const STATUS_MAP: Record<string, MessageStatus> = { sent: "INVIATO", delivered: "CONSEGNATO", read: "LETTO", failed: "ERRORE", undelivered: "ERRORE" };

export async function POST(req: Request) {
  const form = await req.formData();
  const p: Record<string, string> = {};
  form.forEach((v, k) => (p[k] = String(v)));
  if (!validSignature(req, p)) return NextResponse.json({ error: "firma non valida" }, { status: 403 });

  // 1) aggiornamento di stato di un messaggio inviato
  if (p.MessageStatus && !p.Body && !Number(p.NumMedia ?? 0)) {
    const status = STATUS_MAP[p.MessageStatus];
    if (status && p.MessageSid) {
      await prisma.messageLog.updateMany({
        where: { providerId: p.MessageSid, status: { notIn: status === "ERRORE" ? [] : ["LETTO"] } },
        data: { status, ...(status === "ERRORE" ? { error: [p.ErrorCode, p.ErrorMessage].filter(Boolean).join(" ") || "non consegnato" } : {}) },
      });
    }
    return twiml();
  }

  // 2) messaggio ricevuto
  const from = (p.From ?? "").replace(/^whatsapp:/, "");
  if (!from) return twiml();
  const sid = p.MessageSid || p.SmsMessageSid;
  if (sid && (await prisma.messageLog.findFirst({ where: { providerId: sid }, select: { id: true } }))) return twiml(); // già ricevuto (retry Twilio)
  const client = await findClientByPhone(from);
  const nMedia = Number(p.NumMedia ?? 0);
  const mediaUrl = nMedia > 0 ? p.MediaUrl0 : undefined;
  const kind = (p.MediaContentType0 ?? "").split("/")[0];
  const body = p.Body?.trim() || (mediaUrl ? (kind === "image" ? "📷 Foto" : kind === "audio" ? "🎤 Messaggio vocale" : kind === "video" ? "🎬 Video" : "📎 Allegato") : "");
  await prisma.messageLog.create({
    data: {
      clientId: client?.id ?? null,
      to: from,
      channel: "WHATSAPP",
      body,
      status: "CONSEGNATO",
      providerId: sid,
      sentAt: new Date(),
      inbound: true,
      mediaUrl,
      fromName: p.ProfileName || null,
      relatedEntity: client ? `chat:${client.id}` : `chat:${from}`,
    },
  });
  return twiml();
}

export function GET() {
  return NextResponse.json({ ok: true, service: "Titanio WhatsApp webhook" });
}
