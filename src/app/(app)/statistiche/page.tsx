import { format, parseISO, isValid, startOfDay, endOfDay, startOfMonth, endOfMonth, subMonths, differenceInDays } from "date-fns";
import { it } from "date-fns/locale";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { eur, num, PAYMENT_LABEL } from "@/lib/money";
import type { PaymentMethod } from "@/generated/prisma/client";

export const dynamic = "force-dynamic";

function Bar({ value, max, label, right }: { value: number; max: number; label: string; right: string }) {
  const w = max > 0 ? Math.max(2, Math.round((value / max) * 100)) : 0;
  return (
    <li>
      <div className="flex justify-between text-sm">
        <span className="truncate">{label}</span>
        <b className="ml-3 shrink-0">{right}</b>
      </div>
      <div className="mt-1 h-2 rounded-full bg-ivory">
        <div className="h-2 rounded-full bg-gold" style={{ width: `${w}%` }} />
      </div>
    </li>
  );
}

export default async function Statistiche({ searchParams }: { searchParams: Promise<{ dal?: string; al?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const dal = sp.dal && isValid(parseISO(sp.dal)) ? parseISO(sp.dal) : startOfMonth(new Date());
  const al = sp.al && isValid(parseISO(sp.al)) ? parseISO(sp.al) : endOfMonth(new Date());
  const range = { gte: startOfDay(dal), lte: endOfDay(al) };
  const days = Math.max(1, differenceInDays(al, dal) + 1);
  const prevRange = { gte: startOfDay(subMonths(dal, 1)), lte: endOfDay(subMonths(al, 1)) };

  const [sales, prevSales, items, payments, appts, newClients, expenses, operators] = await Promise.all([
    prisma.sale.findMany({ where: { date: range, status: { not: "ANNULLATO" } }, select: { id: true, total: true, clientId: true, date: true } }),
    prisma.sale.findMany({ where: { date: prevRange, status: { not: "ANNULLATO" } }, select: { total: true } }),
    prisma.saleItem.findMany({ where: { sale: { date: range, status: { not: "ANNULLATO" } } }, include: { operator: true, service: { include: { category: true } }, product: true } }),
    prisma.payment.findMany({ where: { sale: { date: range, status: { not: "ANNULLATO" } } } }),
    prisma.appointment.groupBy({ by: ["status"], where: { startAt: range }, _count: true }),
    prisma.client.count({ where: { registeredAt: range } }),
    prisma.expense.aggregate({ where: { date: range }, _sum: { amount: true } }),
    prisma.operator.findMany({ where: { active: true }, orderBy: { sortOrder: "asc" } }),
  ]);

  const revenue = sales.reduce((a, s) => a + num(s.total), 0);
  const prevRevenue = prevSales.reduce((a, s) => a + num(s.total), 0);
  const delta = prevRevenue > 0 ? ((revenue - prevRevenue) / prevRevenue) * 100 : null;
  const clientsServed = new Set(sales.map((s) => s.clientId).filter(Boolean)).size;
  const ticket = sales.length ? revenue / sales.length : 0;
  const services = items.filter((i) => i.type === "SERVIZIO");
  const products = items.filter((i) => i.type === "PRODOTTO");
  const servRev = services.reduce((a, i) => a + num(i.price), 0);
  const prodRev = products.reduce((a, i) => a + num(i.price), 0);
  const expenseTotal = num(expenses._sum.amount);

  const byOp = operators.map((o) => {
    const mine = items.filter((i) => i.operatorId === o.id);
    const rev = mine.reduce((a, i) => a + num(i.price), 0);
    const clients = new Set(mine.map((i) => i.saleId)).size;
    const proposals = mine.filter((i) => i.proposal).length;
    const prods = mine.filter((i) => i.type === "PRODOTTO").reduce((a, i) => a + num(i.price), 0);
    return { o, rev, clients, proposals, prods, servs: mine.filter((i) => i.type === "SERVIZIO").length };
  });
  const topServices = Object.values(
    services.reduce<Record<string, { name: string; n: number; rev: number }>>((acc, i) => {
      const k = i.serviceId ?? i.name;
      acc[k] ??= { name: i.name, n: 0, rev: 0 };
      acc[k].n += i.quantity;
      acc[k].rev += num(i.price);
      return acc;
    }, {}),
  )
    .sort((a, b) => b.rev - a.rev)
    .slice(0, 12);
  const topProducts = Object.values(
    products.reduce<Record<string, { name: string; n: number; rev: number }>>((acc, i) => {
      const k = i.productId ?? i.name;
      acc[k] ??= { name: i.name, n: 0, rev: 0 };
      acc[k].n += i.quantity;
      acc[k].rev += num(i.price);
      return acc;
    }, {}),
  )
    .sort((a, b) => b.rev - a.rev)
    .slice(0, 10);
  const byCat = Object.values(
    services.reduce<Record<string, { name: string; rev: number }>>((acc, i) => {
      const k = i.service?.category?.name ?? "Senza categoria";
      acc[k] ??= { name: k, rev: 0 };
      acc[k].rev += num(i.price);
      return acc;
    }, {}),
  ).sort((a, b) => b.rev - a.rev);
  const byMethod = (Object.keys(PAYMENT_LABEL) as PaymentMethod[])
    .map((m) => ({ m, v: payments.filter((p) => p.method === m).reduce((a, p) => a + num(p.amount), 0) }))
    .filter((x) => x.v > 0);
  const apptTotal = appts.reduce((a, x) => a + x._count, 0);
  const noShow = appts.find((a) => a.status === "NON_PRESENTATO")?._count ?? 0;
  const cancelled = appts.find((a) => a.status === "ANNULLATO")?._count ?? 0;

  // andamento giornaliero
  const perDay = new Map<string, number>();
  for (const s of sales) perDay.set(format(s.date, "yyyy-MM-dd"), (perDay.get(format(s.date, "yyyy-MM-dd")) ?? 0) + num(s.total));
  const dayMax = Math.max(0, ...perDay.values());

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-4xl">Statistiche</h1>
          <p className="text-sm text-grey">
            {format(dal, "d MMM yyyy", { locale: it })} – {format(al, "d MMM yyyy", { locale: it })} · {days} giorni
          </p>
        </div>
        <form className="flex flex-wrap items-end gap-2">
          <label>
            <span className="label">Dal</span>
            <input type="date" name="dal" defaultValue={format(dal, "yyyy-MM-dd")} className="input" />
          </label>
          <label>
            <span className="label">Al</span>
            <input type="date" name="al" defaultValue={format(al, "yyyy-MM-dd")} className="input" />
          </label>
          <button className="btn-primary">Aggiorna</button>
        </form>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { l: "Incasso", v: eur(revenue), s: delta === null ? "nessun confronto" : `${delta >= 0 ? "+" : ""}${delta.toFixed(1)}% vs periodo precedente` },
          { l: "Scontrino medio", v: eur(ticket), s: `${sales.length} documenti` },
          { l: "Clienti serviti", v: String(clientsServed), s: `${newClients} nuovi clienti` },
          { l: "Margine lordo", v: eur(revenue - expenseTotal), s: `spese ${eur(expenseTotal)}` },
          { l: "Servizi", v: eur(servRev), s: `${services.length} righe` },
          { l: "Prodotti", v: eur(prodRev), s: revenue ? `${((prodRev / revenue) * 100).toFixed(0)}% dell'incasso` : "—" },
          { l: "Appuntamenti", v: String(apptTotal), s: `${noShow} assenti · ${cancelled} annullati` },
          { l: "Incasso medio / giorno", v: eur(revenue / days), s: "sui giorni del periodo" },
        ].map((k) => (
          <div key={k.l} className="card p-5">
            <p className="text-xs uppercase tracking-widest text-grey">{k.l}</p>
            <p className="mt-1 font-display text-3xl">{k.v}</p>
            <p className="text-xs text-grey">{k.s}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <section className="card p-5">
          <h2 className="mb-4 text-2xl">Operatori</h2>
          <table className="table">
            <thead>
              <tr>
                <th>Operatore</th>
                <th className="text-right">Incasso</th>
                <th className="text-right">Servizi</th>
                <th className="text-right">Prodotti</th>
                <th className="text-right">Proposte</th>
                <th className="text-right">Clienti</th>
              </tr>
            </thead>
            <tbody>
              {byOp.sort((a, b) => b.rev - a.rev).map(({ o, rev, servs, prods, proposals, clients }) => (
                <tr key={o.id}>
                  <td className="font-medium">
                    <span className="mr-2 inline-block h-2.5 w-2.5 rounded-full" style={{ background: o.color ?? "#C9A75A" }} />
                    {o.name}
                  </td>
                  <td className="text-right">{eur(rev)}</td>
                  <td className="text-right">{servs}</td>
                  <td className="text-right">{eur(prods)}</td>
                  <td className="text-right">{proposals}</td>
                  <td className="text-right">{clients}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="card p-5">
          <h2 className="mb-4 text-2xl">Metodi di pagamento</h2>
          <ul className="space-y-3">
            {byMethod.map((x) => (
              <Bar key={x.m} label={PAYMENT_LABEL[x.m]} value={x.v} max={byMethod[0] ? Math.max(...byMethod.map((y) => y.v)) : 0} right={eur(x.v)} />
            ))}
            {byMethod.length === 0 && <li className="text-sm text-grey">Nessun incasso nel periodo.</li>}
          </ul>
          <h2 className="mb-4 mt-8 text-2xl">Categorie di servizio</h2>
          <ul className="space-y-3">
            {byCat.map((c) => (
              <Bar key={c.name} label={c.name} value={c.rev} max={byCat[0]?.rev ?? 0} right={eur(c.rev)} />
            ))}
          </ul>
        </section>

        <section className="card p-5">
          <h2 className="mb-4 text-2xl">Servizi più venduti</h2>
          <ul className="space-y-3">
            {topServices.map((s) => (
              <Bar key={s.name} label={`${s.name} · ${s.n}`} value={s.rev} max={topServices[0]?.rev ?? 0} right={eur(s.rev)} />
            ))}
          </ul>
        </section>

        <section className="card p-5">
          <h2 className="mb-4 text-2xl">Prodotti più venduti</h2>
          <ul className="space-y-3">
            {topProducts.map((s) => (
              <Bar key={s.name} label={`${s.name} · ${s.n}`} value={s.rev} max={topProducts[0]?.rev ?? 0} right={eur(s.rev)} />
            ))}
            {topProducts.length === 0 && <li className="text-sm text-grey">Nessun prodotto venduto.</li>}
          </ul>
        </section>
      </div>

      <section className="card p-5">
        <h2 className="mb-4 text-2xl">Andamento giornaliero</h2>
        <div className="flex h-40 items-end gap-1">
          {[...perDay.entries()].sort().map(([d, v]) => (
            <div key={d} className="group relative flex-1">
              <div className="rounded-t bg-black/80 transition group-hover:bg-gold" style={{ height: `${dayMax ? (v / dayMax) * 150 : 0}px` }} />
              <span className="pointer-events-none absolute -top-6 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded bg-black px-1.5 py-0.5 text-[10px] text-white group-hover:block">
                {format(parseISO(d), "d MMM", { locale: it })} · {eur(v)}
              </span>
            </div>
          ))}
          {perDay.size === 0 && <p className="text-sm text-grey">Nessuna vendita nel periodo.</p>}
        </div>
      </section>
    </div>
  );
}
