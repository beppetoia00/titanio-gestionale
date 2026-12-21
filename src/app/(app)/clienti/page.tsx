import Link from "next/link";
import { format } from "date-fns";
import { it } from "date-fns/locale";
import { prisma } from "@/lib/db";
import { requireSession } from "@/lib/auth";
import { contactsVisibleTo, eur, num, paymentsWhereFor } from "@/lib/money";

export const dynamic = "force-dynamic";
const PAGE = 50;

export default async function ClientiPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; p?: string; f?: string }>;
}) {
  const session = await requireSession();
  const showContacts = contactsVisibleTo(session);
  const { q = "", p = "1", f = "" } = await searchParams;
  const page = Math.max(1, Number(p) || 1);
  const parts = q.trim().split(/\s+/).filter(Boolean);

  const where = {
    active: true,
    ...(f === "senza_privacy" ? { privacyAccepted: false } : {}),
    ...(f === "con_cellulare" ? { mobile: { not: null } } : {}),
    AND: parts.map((part) => ({
      OR: [
        { firstName: { contains: part, mode: "insensitive" as const } },
        { lastName: { contains: part, mode: "insensitive" as const } },
        { mobile: { contains: part } },
        { email: { contains: part, mode: "insensitive" as const } },
        { fidelityCard: { contains: part } },
      ],
    })),
  };

  const [total, clients] = await Promise.all([
    prisma.client.count({ where }),
    prisma.client.findMany({
      where,
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      skip: (page - 1) * PAGE,
      take: PAGE,
      include: {
        _count: { select: { sales: true } },
        sales: {
          where: { status: "COMPLETATO" },
          orderBy: { date: "desc" },
          take: 1,
          select: { date: true },
        },
      },
    }),
  ]);

  // fatturato visibile per cliente (rispetta la regola contanti)
  const ids = clients.map((c) => c.id);
  const pays = ids.length
    ? await prisma.payment.groupBy({
        by: ["saleId"],
        where: { ...paymentsWhereFor(session), sale: { clientId: { in: ids }, status: "COMPLETATO" } },
        _sum: { amount: true },
      })
    : [];
  const saleToClient = ids.length
    ? await prisma.sale.findMany({ where: { clientId: { in: ids } }, select: { id: true, clientId: true } })
    : [];
  const revenue = new Map<string, number>();
  const s2c = new Map(saleToClient.map((s) => [s.id, s.clientId!]));
  for (const p of pays) {
    const cid = s2c.get(p.saleId);
    if (cid) revenue.set(cid, (revenue.get(cid) ?? 0) + num(p._sum.amount));
  }

  const pages = Math.max(1, Math.ceil(total / PAGE));
  let letter = "";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-4xl">
            Anagrafica clienti <span className="text-lg text-grey">({total})</span>
          </h1>
        </div>
        <Link href="/clienti/nuovo" className="btn-primary">
          Nuovo cliente
        </Link>
      </div>

      <form className="card flex flex-wrap gap-3 p-4">
        <input name="q" defaultValue={q} placeholder="Cerca per nome, cellulare, email o fidelity card" className="input flex-1" />
        <select name="f" defaultValue={f} className="input w-48">
          <option value="">Tutti</option>
          <option value="senza_privacy">Senza privacy</option>
          <option value="con_cellulare">Con cellulare</option>
        </select>
        <button className="btn-primary">Cerca</button>
      </form>

      <div className="card overflow-hidden">
        <table className="table">
          <thead>
            <tr>
              <th>Nome</th>
              {showContacts && <th>Cellulare</th>}
              <th>Punti</th>
              <th>Frequenza</th>
              <th>Passaggi</th>
              <th>Ultimo</th>
              <th>Privacy</th>
              <th className="text-right">Fatturato</th>
            </tr>
          </thead>
          <tbody>
            {clients.map((c) => {
              const L = (c.lastName[0] ?? "").toUpperCase();
              const showLetter = L !== letter && !q;
              letter = L;
              return (
                <Fragment key={c.id}>
                  {showLetter && (
                    <tr>
                      <td colSpan={showContacts ? 8 : 7} className="bg-cream/70 py-1.5 text-base font-semibold">
                        {L}
                      </td>
                    </tr>
                  )}
                  <tr>
                    <td>
                      <Link href={`/clienti/${c.id}`} className="font-medium capitalize hover:underline">
                        {c.lastName} {c.firstName}
                      </Link>
                      <p className="text-xs text-grey">{c.email || "– –"}</p>
                    </td>
                    {showContacts && <td>{c.mobile ?? "–"}</td>}
                    <td>{c.points}</td>
                    <td className="capitalize">{c.frequency ?? "–"}</td>
                    <td>{c._count.sales}</td>
                    <td>{c.sales[0] ? format(c.sales[0].date, "d MMM yyyy", { locale: it }) : "–"}</td>
                    <td>
                      <span className={`badge ${c.privacyAccepted ? "bg-ok/10 text-ok" : "bg-ivory text-grey"}`}>
                        {c.privacyAccepted ? "sì" : "no"}
                      </span>
                    </td>
                    <td className="text-right">{eur(revenue.get(c.id) ?? 0)}</td>
                  </tr>
                </Fragment>
              );
            })}
            {clients.length === 0 && (
              <tr>
                <td colSpan={8} className="py-12 text-center text-grey">
                  Nessun cliente trovato.
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {pages > 1 && (
          <div className="flex items-center justify-between border-t border-ivory px-4 py-3 text-sm">
            <span className="text-grey">
              Pagina {page} di {pages}
            </span>
            <div className="flex gap-2">
              {page > 1 && (
                <Link className="btn-outline py-1.5" href={`/clienti?q=${encodeURIComponent(q)}&f=${f}&p=${page - 1}`}>
                  Precedente
                </Link>
              )}
              {page < pages && (
                <Link className="btn-outline py-1.5" href={`/clienti?q=${encodeURIComponent(q)}&f=${f}&p=${page + 1}`}>
                  Successiva
                </Link>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

import { Fragment } from "react";
