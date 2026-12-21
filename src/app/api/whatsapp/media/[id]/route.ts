import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { isOwnMediaUrl } from "@/lib/media-store";

export const dynamic = "force-dynamic";

/**
 * Allegati WhatsApp (foto, vocali, video…): Twilio li serve solo con le credenziali dell'account,
 * quindi il gestionale li scarica e li passa all'utente loggato, che li vede direttamente in chat.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return new NextResponse("Non autorizzato", { status: 401 });
  const { id } = await ctx.params;
  const msg = await prisma.messageLog.findUnique({ where: { id }, select: { mediaUrl: true } });
  if (!msg?.mediaUrl) return new NextResponse("Allegato non trovato", { status: 404 });

  // file inviati da noi (Blob o database): si aprono direttamente
  if (isOwnMediaUrl(msg.mediaUrl)) return NextResponse.redirect(msg.mediaUrl, 302);

  const sid = process.env.TWILIO_ACCOUNT_SID;
  const tok = process.env.TWILIO_AUTH_TOKEN;
  const isTwilio = /^https:\/\/api\.twilio\.com\//.test(msg.mediaUrl);
  const headers: Record<string, string> = {};
  if (isTwilio && sid && tok) headers.Authorization = `Basic ${Buffer.from(`${sid}:${tok}`).toString("base64")}`;

  const r = await fetch(msg.mediaUrl, { headers, redirect: "follow" });
  if (!r.ok || !r.body) return new NextResponse("Allegato non disponibile", { status: 502 });
  const type = r.headers.get("content-type") ?? "application/octet-stream";
  return new NextResponse(r.body, {
    headers: {
      "Content-Type": type,
      "Cache-Control": "private, max-age=86400",
      "Content-Disposition": "inline",
    },
  });
}
