"use client";

import { useEffect, useRef } from "react";
import { format, isSameDay, isToday, isYesterday } from "date-fns";
import { it } from "date-fns/locale";
import { Check, CheckCheck, Clock, AlertCircle } from "lucide-react";
import { TRIGGER_LABEL } from "@/lib/marketing-labels";
import { splitMediaBody } from "@/lib/messaging/media";
import type { AutomationTrigger } from "@/generated/prisma/client";

export type ChatMsg = {
  id: string;
  body: string;
  createdAt: string;
  sentAt: string | null;
  inbound: boolean;
  status: string;
  error: string | null;
  mediaUrl: string | null;
  trigger: AutomationTrigger | null;
  fromName: string | null;
};

const dayLabel = (d: Date) => (isToday(d) ? "Oggi" : isYesterday(d) ? "Ieri" : format(d, "EEEE d MMMM yyyy", { locale: it }));

function Tick({ status }: { status: string }) {
  if (status === "IN_CODA") return <Clock size={13} className="opacity-70" />;
  if (status === "ERRORE") return <AlertCircle size={13} className="text-danger" />;
  if (status === "LETTO") return <CheckCheck size={14} className="text-[#53bdeb]" />;
  if (status === "CONSEGNATO") return <CheckCheck size={14} className="opacity-70" />;
  return <Check size={14} className="opacity-70" />;
}

export function ChatThread({ messages }: { messages: ChatMsg[] }) {
  const end = useRef<HTMLDivElement>(null);
  const lastId = messages[messages.length - 1]?.id;
  const scrollEnd = () => {
    end.current?.scrollIntoView({ block: "end" });
  };
  useEffect(() => {
    scrollEnd();
  }, [lastId]);
  return (
    <div className="chat-bg flex-1 overflow-y-auto px-3 py-4 sm:px-6">
      <div className="mx-auto flex max-w-3xl flex-col gap-1.5">
        {messages.length === 0 && <p className="py-16 text-center text-sm text-grey">Nessun messaggio. Scrivi qui sotto per iniziare la conversazione.</p>}
        {messages.map((m, i) => {
          const d = new Date(m.createdAt);
          const prev = messages[i - 1];
          const newDay = !prev || !isSameDay(new Date(prev.createdAt), d);
          return (
            <div key={m.id}>
              {newDay && (
                <div className="my-3 flex justify-center">
                  <span className="rounded-full bg-white/90 px-3 py-1 text-[11px] font-medium uppercase tracking-wider text-stone shadow-sm">{dayLabel(d)}</span>
                </div>
              )}
              <div className={`flex ${m.inbound ? "justify-start" : "justify-end"}`}>
                <div className={`relative max-w-[85%] rounded-2xl px-3.5 py-2 text-sm shadow-sm sm:max-w-[70%] ${m.inbound ? "rounded-tl-sm bg-white text-black" : "rounded-tr-sm bg-black text-white"}`}>
                  {m.trigger && <p className={`mb-0.5 text-[10px] font-semibold uppercase tracking-wider ${m.inbound ? "text-gold-dark" : "text-gold"}`}>Automatico · {TRIGGER_LABEL[m.trigger].title}</p>}
                  {!m.inbound && !m.trigger && m.fromName && <p className="mb-0.5 text-[10px] font-semibold uppercase tracking-wider text-gold">{m.fromName}</p>}
                  {m.mediaUrl ? <Media id={m.id} body={m.body} inbound={m.inbound} onReady={i === messages.length - 1 ? scrollEnd : undefined} /> : <p className="whitespace-pre-wrap break-words">{m.body}</p>}
                  <div className={`mt-1 flex items-center justify-end gap-1 text-[10px] ${m.inbound ? "text-grey" : "text-white/70"}`}>
                    {format(d, "HH:mm")}
                    {!m.inbound && <Tick status={m.status} />}
                  </div>
                  {m.error && <p className="mt-1 text-[11px] text-danger">{m.error}</p>}
                </div>
              </div>
            </div>
          );
        })}
        <div ref={end} />
      </div>
    </div>
  );
}

/** Allegato in chat: passa dal gestionale (/api/whatsapp/media) così non serve l'accesso a Twilio. */
function Media({ id, body, inbound, onReady }: { id: string; body: string; inbound: boolean; onReady?: () => void }) {
  const src = `/api/whatsapp/media/${id}`;
  const { kind, caption } = splitMediaBody(body);
  const cap = caption && <p className="mt-1 whitespace-pre-wrap break-words">{caption}</p>;
  if (kind === "image") {
    return (
      <div className="mb-1">
        <a href={src} target="_blank" rel="noreferrer" className="block">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt="Foto" className="max-h-72 w-auto max-w-full rounded-xl object-cover" loading="lazy" onLoad={onReady} />
        </a>
        {cap}
      </div>
    );
  }
  if (kind === "audio") {
    return (
      <div className="mb-1 min-w-[220px]">
        <p className={`mb-1 text-[10px] font-semibold uppercase tracking-wider ${inbound ? "text-grey" : "text-white/70"}`}>Messaggio vocale</p>
        <audio controls preload="metadata" src={src} className="h-9 w-full" onLoadedMetadata={onReady} />
        {cap}
      </div>
    );
  }
  if (kind === "video") {
    return (
      <div className="mb-1">
        <video controls playsInline preload="metadata" src={src} className="max-h-72 w-full rounded-xl" onLoadedMetadata={onReady} />
        {cap}
      </div>
    );
  }
  return (
    <div className="mb-1">
      <a href={src} target="_blank" rel="noreferrer" className="block text-xs underline">
        Apri allegato
      </a>
      {cap}
    </div>
  );
}
