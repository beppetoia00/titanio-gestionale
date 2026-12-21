import Link from "next/link";
import { format, isToday, isYesterday } from "date-fns";
import { it } from "date-fns/locale";
import { MessageCircle, Search } from "lucide-react";
import { requireSession } from "@/lib/auth";
import { listConversations } from "@/lib/messaging/chat";
import { MessaggiNav } from "@/components/chat/MessaggiNav";
import { AutoRefresh } from "@/components/chat/AutoRefresh";

export const dynamic = "force-dynamic";

const when = (d: Date) => (isToday(d) ? format(d, "HH:mm") : isYesterday(d) ? "ieri" : format(d, "d MMM", { locale: it }));

export default async function Conversazioni({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const session = await requireSession();
  const { q } = await searchParams;
  const convs = await listConversations(session, q);
  const provider = process.env.WHATSAPP_PROVIDER ?? "log";
  const from = process.env.TWILIO_WHATSAPP_FROM ?? "";
  return (
    <div className="space-y-4">
      <AutoRefresh ms={15000} />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-4xl">WhatsApp</h1>
          <p className="text-sm text-grey">
            Conversazioni con le clienti dal numero del salone{session.role === "ADMIN" && from ? ` (${from.replace(/^whatsapp:/, "")})` : ""}.
            {provider === "log" && " Modalità test: nessun invio reale."}
          </p>
        </div>
        <form className="flex w-full gap-2 sm:w-auto">
          <div className="relative flex-1 sm:w-72">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-grey" />
            <input name="q" defaultValue={q ?? ""} placeholder="Cerca cliente" className="input pl-9" />
          </div>
          <button className="btn-outline">Cerca</button>
        </form>
      </div>
      <MessaggiNav />

      <div className="card divide-y divide-ivory overflow-hidden">
        {convs.map((c) => (
          <Link key={c.key} href={`/messaggi/chat/${c.key}`} className={`flex items-center gap-3 px-4 py-3 transition hover:bg-cream/60 ${c.unread ? "bg-gold/5" : ""}`}>
            <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${c.blacklist ? "bg-black text-danger" : c.clientId ? "bg-ivory text-black" : "bg-sand/60 text-stone"}`}>
              {c.name
                .split(" ")
                .slice(0, 2)
                .map((w) => w[0])
                .join("")
                .toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <p className={`truncate ${c.unread ? "font-semibold" : "font-medium"}`}>
                  {c.name}
                  {c.blacklist && <span className="ml-2 rounded bg-black px-1.5 py-0.5 text-[10px] font-bold uppercase text-danger">Blacklist</span>}
                </p>
                <span className="shrink-0 text-xs text-grey">{when(c.last.createdAt)}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <p className={`truncate text-sm ${c.unread ? "text-black" : "text-grey"}`}>
                  {c.last.inbound ? "" : "Tu: "}
                  {c.last.body}
                </p>
                {c.unread > 0 && <span className="shrink-0 rounded-full bg-wa px-2 py-0.5 text-xs font-semibold text-white">{c.unread}</span>}
              </div>
              {session.role === "ADMIN" && <p className="text-xs text-grey/80">{c.phone}</p>}
            </div>
          </Link>
        ))}
        {convs.length === 0 && (
          <div className="flex flex-col items-center gap-2 py-16 text-center text-grey">
            <MessageCircle size={32} strokeWidth={1.25} />
            <p>Nessuna conversazione{q ? ` per "${q}"` : ""}.</p>
            <p className="text-xs">I messaggi delle clienti compariranno qui. Per scrivere a una cliente apri la sua scheda e premi "Chat WhatsApp".</p>
          </div>
        )}
      </div>
    </div>
  );
}
