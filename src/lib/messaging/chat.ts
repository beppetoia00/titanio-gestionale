import { prisma } from "@/lib/db";
import { normalizePhone } from "@/lib/messaging/whatsapp";
import type { Session } from "@/lib/auth";

/** Chiave di una conversazione nell'URL: c_<clientId> (cliente in anagrafica) oppure n_<cifre> (numero sconosciuto). */
export const chatKeyFor = (m: { clientId: string | null; to: string }) => (m.clientId ? `c_${m.clientId}` : `n_${m.to.replace(/\D/g, "")}`);

export function parseChatKey(key: string): { clientId?: string; phone?: string } {
  if (key.startsWith("c_")) return { clientId: key.slice(2) };
  if (key.startsWith("n_")) return { phone: "+" + key.slice(2).replace(/\D/g, "") };
  return {};
}

/** Il dipendente non vede i numeri di telefono: mostra solo le ultime 4 cifre. */
export const maskPhone = (phone: string, session: Session | null) =>
  session?.role === "ADMIN" ? phone : phone.replace(/^(\+\d{2})\d+(\d{4})$/, "$1 ••• ••• $2");

/** Cerca la cliente a partire dal numero WhatsApp (confronto sul numero normalizzato). */
export async function findClientByPhone(phone: string) {
  const digits = phone.replace(/\D/g, "");
  const tail = digits.slice(-9);
  const candidates = await prisma.client.findMany({
    where: { OR: [{ mobile: { contains: tail } }, { mobile: { contains: tail.slice(0, 3) + " " + tail.slice(3) } }, { phone: { contains: tail } }] },
    select: { id: true, mobile: true, mobilePrefix: true, phone: true },
    take: 20,
  });
  const match = (raw: string | null, prefix: string) => !!raw && normalizePhone(raw, prefix).replace(/\D/g, "") === digits;
  return candidates.find((c) => match(c.mobile, c.mobilePrefix) || match(c.phone, c.mobilePrefix)) ?? null;
}

export type Conversation = {
  key: string;
  clientId: string | null;
  name: string;
  phone: string;
  last: { body: string; createdAt: Date; inbound: boolean; status: string };
  unread: number;
  blacklist: boolean;
};

/** Elenco conversazioni: ultimo messaggio per numero + conteggio non letti. */
export async function listConversations(session: Session | null, q?: string): Promise<Conversation[]> {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT DISTINCT ON ("to") id FROM "MessageLog"
    WHERE channel = 'WHATSAPP' AND status <> 'ANNULLATO'
    ORDER BY "to", "createdAt" DESC
    LIMIT 300`;
  const [last, unread] = await Promise.all([
    prisma.messageLog.findMany({ where: { id: { in: rows.map((r) => r.id) } }, include: { client: { select: { id: true, firstName: true, lastName: true, blacklist: true } } } }),
    prisma.messageLog.groupBy({ by: ["to"], where: { inbound: true, readAt: null }, _count: true }),
  ]);
  const unreadBy = new Map(unread.map((u) => [u.to, u._count]));
  const list = last
    .map<Conversation>((m) => ({
      key: chatKeyFor(m),
      clientId: m.clientId,
      name: m.client ? `${m.client.lastName} ${m.client.firstName}` : m.fromName ? `${m.fromName} (non in anagrafica)` : "Numero non in anagrafica",
      phone: maskPhone(m.to, session),
      last: { body: m.body, createdAt: m.createdAt, inbound: m.inbound, status: m.status },
      unread: unreadBy.get(m.to) ?? 0,
      blacklist: session?.role === "ADMIN" && !!m.client?.blacklist,
    }))
    .sort((a, b) => b.last.createdAt.getTime() - a.last.createdAt.getTime());
  if (!q) return list;
  const needle = q.toLowerCase();
  return list.filter((c) => c.name.toLowerCase().includes(needle) || (session?.role === "ADMIN" && c.phone.includes(needle)));
}

export const unreadCount = () => prisma.messageLog.count({ where: { inbound: true, readAt: null } });
