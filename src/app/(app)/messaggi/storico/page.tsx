import Link from "next/link";
import { format } from "date-fns";
import { it } from "date-fns/locale";
import { prisma } from "@/lib/db";
import { requireSession } from "@/lib/auth";
import { cancelMessage, retryMessage, flushNow, sendManualMessage } from "@/lib/actions/marketing";
import { STATUS_LABEL, TRIGGER_LABEL } from "@/lib/marketing-labels";
import type { MessageStatus } from "@/generated/prisma/client";
import { MessaggiNav } from "@/components/chat/MessaggiNav";
import { contactsVisibleTo } from "@/lib/money";

export const dynamic = "force-dynamic";

export default async function Messaggi({ searchParams }: { searchParams: Promise<{ stato?: string; q?: string; campagna?: string; n?: string; cliente?: string }> }) {
  const session = await requireSession();
  const sp = await searchParams;
  const provider = process.env.WHATSAPP_PROVIDER ?? "log";
  const configured = provider === "meta" ? !!process.env.WHATSAPP_ACCESS_TOKEN && !!process.env.WHATSAPP_PHONE_NUMBER_ID : provider === "twilio" ? !!process.env.TWILIO_AUTH_TOKEN : false;
  const [msgs, counts, client] = await Promise.all([
    prisma.messageLog.findMany({
      where: {
        ...(sp.stato ? { status: sp.stato as MessageStatus } : {}),
        ...(sp.campagna ? { relatedEntity: sp.campagna } : {}),
        ...(sp.q ? { OR: [{ to: { contains: sp.q } }, { body: { contains: sp.q, mode: "insensitive" } }, { client: { lastName: { contains: sp.q, mode: "insensitive" } } }] } : {}),
      },
      include: { client: true },
      orderBy: [{ createdAt: "desc" }],
      take: 200,
    }),
    prisma.messageLog.groupBy({ by: ["status"], _count: true }),
    sp.cliente ? prisma.client.findUnique({ where: { id: sp.cliente } }) : null,
  ]);
  const cnt = (s: MessageStatus) => counts.find((c) => c.status === s)?._count ?? 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-4xl">WhatsApp</h1>
          <p className="text-sm text-grey">Coda e storico di tutti i messaggi automatici, manuali e ricevuti.</p>
        </div>
        <div className="flex items-center gap-2">
          <span className={`badge ${configured ? "bg-ok/10 text-ok" : "bg-warn/15 text-warn"}`}>
            {provider === "log" ? "modalità test (nessun invio reale)" : configured ? `collegato · ${provider === "meta" ? "WhatsApp Business API" : "Twilio"}` : "provider non configurato"}
          </span>
          {session.role === "ADMIN" && (
            <>
              <Link href="/impostazioni/integrazioni" className="btn-outline">
                Configura
              </Link>
              <form action={flushNow}>
                <button className="btn-primary">Invia ora la coda</button>
              </form>
            </>
          )}
        </div>
      </div>

      <MessaggiNav />

      {sp.n && (
        <div className="rounded-xl bg-ok/10 p-4 text-sm text-ok">
          Campagna accodata per {sp.n} clienti. I messaggi partiranno all'orario programmato.
        </div>
      )}

      {client && (
        <form action={sendManualMessage} className="card space-y-3 p-5">
          <input type="hidden" name="clientId" value={client.id} />
          <h2 className="text-xl">
            Messaggio a {client.firstName} {client.lastName} {session.role === "ADMIN" && <span className="text-sm text-grey">({client.mobilePrefix} {client.mobile})</span>}
          </h2>
          <textarea name="body" rows={4} required className="input" placeholder="Ciao {{nome}}, ..." />
          <div className="flex justify-end gap-2">
            <Link href={`/clienti/${client.id}`} className="btn-ghost">
              Annulla
            </Link>
            <button className="btn-primary">Invia</button>
          </div>
        </form>
      )}

      <div className="flex flex-wrap gap-2">
        <Link href="/messaggi/storico" className={`badge ${!sp.stato ? "bg-black text-white" : "bg-white"}`}>
          Tutti
        </Link>
        {(Object.keys(STATUS_LABEL) as MessageStatus[]).map((s) => (
          <Link key={s} href={`/messaggi/storico?stato=${s}`} className={`badge ${sp.stato === s ? "bg-black text-white" : "bg-white"}`}>
            {STATUS_LABEL[s].label} · {cnt(s)}
          </Link>
        ))}
        <form className="ml-auto flex gap-2">
          <input name="q" defaultValue={sp.q ?? ""} placeholder="Cerca numero, cognome o testo" className="input w-72" />
          <button className="btn-outline">Cerca</button>
        </form>
      </div>

      <div className="card overflow-hidden">
        <table className="table">
          <thead>
            <tr>
              <th>Quando</th>
              <th>Destinatario</th>
              <th>Tipo</th>
              <th>Messaggio</th>
              <th>Stato</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {msgs.map((m) => (
              <tr key={m.id}>
                <td className="whitespace-nowrap text-xs">
                  {m.sentAt ? format(m.sentAt, "d MMM HH:mm", { locale: it }) : m.scheduledFor ? `prog. ${format(m.scheduledFor, "d MMM HH:mm", { locale: it })}` : format(m.createdAt, "d MMM HH:mm", { locale: it })}
                </td>
                <td>
                  {m.client ? (
                    <Link href={`/clienti/${m.client.id}`} className="font-medium hover:underline">
                      {m.client.lastName} {m.client.firstName}
                    </Link>
                  ) : (
                    (contactsVisibleTo(session) ? m.to : "Numero non in anagrafica")
                  )}
                  {contactsVisibleTo(session) && <p className="text-xs text-grey">{m.to}</p>}
                </td>
                <td className="text-xs">{m.inbound ? "Ricevuto" : m.trigger ? TRIGGER_LABEL[m.trigger].title : m.relatedEntity?.startsWith("campaign:") ? "Campagna" : m.relatedEntity?.startsWith("chat:") ? "Chat" : "Manuale"}</td>
                <td className="max-w-md">
                  <p className="line-clamp-2 text-sm">{m.body}</p>
                  {m.error && <p className="text-xs text-danger">{m.error}</p>}
                </td>
                <td>
                  <span className={`badge ${STATUS_LABEL[m.status].cls}`}>{STATUS_LABEL[m.status].label}</span>
                </td>
                <td className="text-right text-xs">
                  {m.status === "IN_CODA" && (
                    <form action={cancelMessage.bind(null, m.id)}>
                      <button className="text-danger hover:underline">Annulla</button>
                    </form>
                  )}
                  {m.status === "ERRORE" && (
                    <form action={retryMessage.bind(null, m.id)}>
                      <button className="text-gold-dark hover:underline">Riprova</button>
                    </form>
                  )}
                </td>
              </tr>
            ))}
            {msgs.length === 0 && (
              <tr>
                <td colSpan={6} className="py-12 text-center text-grey">
                  Nessun messaggio.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
