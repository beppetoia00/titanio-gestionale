import Link from "next/link";
import { notFound } from "next/navigation";
import { differenceInHours } from "date-fns";
import { ArrowLeft, User, Phone } from "lucide-react";
import { prisma } from "@/lib/db";
import { requireSession } from "@/lib/auth";
import { maskPhone, parseChatKey } from "@/lib/messaging/chat";
import { normalizePhone } from "@/lib/messaging/whatsapp";
import { sendChatMessage } from "@/lib/actions/chat";
import { ChatThread } from "@/components/chat/ChatThread";
import { ChatComposer } from "@/components/chat/ChatComposer";
import { VideoCallButton } from "@/components/chat/VideoCallButton";
import { blobEnabled } from "@/lib/media-store";
import { AutoRefresh } from "@/components/chat/AutoRefresh";

export const dynamic = "force-dynamic";

export default async function Chat({ params }: { params: Promise<{ key: string }> }) {
  const session = await requireSession();
  const { key } = await params;
  const { clientId, phone } = parseChatKey(key);
  if (!clientId && !phone) notFound();

  const client = clientId ? await prisma.client.findUnique({ where: { id: clientId }, select: { id: true, firstName: true, lastName: true, mobile: true, mobilePrefix: true, blacklist: true, whatsappOptIn: true } }) : null;
  if (clientId && !client) notFound();
  const to = client?.mobile ? normalizePhone(client.mobile, client.mobilePrefix) : phone ?? "";

  const msgs = await prisma.messageLog.findMany({
    where: { channel: "WHATSAPP", status: { not: "ANNULLATO" }, ...(clientId ? { OR: [{ clientId }, ...(to ? [{ to }] : [])] } : { to }) },
    orderBy: { createdAt: "asc" },
    take: 500,
    select: { id: true, body: true, createdAt: true, sentAt: true, inbound: true, status: true, error: true, mediaUrl: true, trigger: true, fromName: true },
  });
  // segna come letti i messaggi ricevuti (aggiornamento diretto: durante il render non si può usare revalidatePath)
  await prisma.messageLog.updateMany({ where: { inbound: true, readAt: null, ...(clientId ? { OR: [{ clientId }, ...(to ? [{ to }] : [])] } : { to }) }, data: { readAt: new Date() } });

  const lastIn = [...msgs].reverse().find((m) => m.inbound);
  const hoursSinceIn = lastIn ? differenceInHours(new Date(), lastIn.createdAt) : null;
  const windowOpen = hoursSinceIn !== null && hoursSinceIn < 24;
  const title = client ? `${client.lastName} ${client.firstName}` : msgs.find((m) => m.fromName && m.inbound)?.fromName ?? "Numero non in anagrafica";

  return (
    <div className="-m-3 flex h-[calc(100dvh-3.4rem)] flex-col sm:-m-4 sm:h-[calc(100dvh-3.9rem)] lg:-m-6 lg:h-[calc(100dvh-4.2rem)]">
      <AutoRefresh ms={8000} />
      <header className="flex items-center gap-2 border-b border-sand/60 bg-white px-3 py-2.5 sm:px-5">
        <Link href="/messaggi" className="btn-ghost -ml-2 px-2" aria-label="Torna alle conversazioni">
          <ArrowLeft size={20} />
        </Link>
        <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${client?.blacklist ? "bg-black text-danger" : "bg-ivory"}`}>
          <User size={18} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">
            {title}
            {client?.blacklist && <span className="ml-2 rounded bg-black px-1.5 py-0.5 text-[10px] font-bold uppercase text-danger">Blacklist</span>}
          </p>
          <p className="truncate text-xs text-grey">{to ? maskPhone(to, session) : ""}{!to && "nessun numero in scheda"}</p>
        </div>
        {to && (
          <a
            href={`https://wa.me/${to.replace(/\D/g, "")}`}
            target="_blank"
            rel="noopener"
            className="btn-outline flex items-center gap-1.5 px-2.5 py-1.5 text-xs sm:px-3"
            title="Chiamata WhatsApp: apre la chat della cliente nell'app WhatsApp del telefono, da lì tocca la cornetta"
            aria-label="Chiamata WhatsApp"
          >
            <Phone size={16} />
            <span className="hidden sm:inline">Chiama</span>
          </a>
        )}
        <VideoCallButton chatKey={key} disabled={!to} />
        {client && (
          <Link href={`/clienti/${client.id}`} className="btn-outline px-2.5 py-1.5 text-xs sm:px-3" title="Scheda cliente">
            <User size={16} className="sm:hidden" />
            <span className="hidden sm:inline">Scheda cliente</span>
          </Link>
        )}
      </header>

      <ChatThread messages={msgs.map((m) => ({ ...m, createdAt: m.createdAt.toISOString(), sentAt: m.sentAt?.toISOString() ?? null }))} />

      <div className="border-t border-sand/60 bg-white px-3 py-2 sm:px-5">
        {!windowOpen && (
          <p className="mb-2 rounded-lg bg-warn/10 px-3 py-1.5 text-xs text-warn">
            {lastIn ? `L'ultimo messaggio della cliente risale a più di 24 ore fa` : "La cliente non ha ancora scritto"}: WhatsApp consegna solo i modelli approvati (promemoria, auguri…) finché non risponde. Un testo libero potrebbe risultare "non consegnato".
          </p>
        )}
        {client && !client.whatsappOptIn && <p className="mb-2 rounded-lg bg-danger/10 px-3 py-1.5 text-xs text-danger">La cliente ha il consenso WhatsApp disattivato in scheda.</p>}
        <ChatComposer action={sendChatMessage.bind(null, key)} chatKey={key} disabled={!to} directUpload={blobEnabled()} />
      </div>
    </div>
  );
}
