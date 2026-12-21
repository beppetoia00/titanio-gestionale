import Link from "next/link";
import { format, parseISO, isValid, startOfDay, endOfDay, subDays } from "date-fns";
import { it } from "date-fns/locale";
import { prisma } from "@/lib/db";
import { requireSession } from "@/lib/auth";
import { eur, num, filterPayments, PAYMENT_LABEL, saleHiddenFor } from "@/lib/money";
import { cancelSale, settleSuspended, canEditSale } from "@/lib/actions/cassa";

export const dynamic = "force-dynamic";

export default async function StoricoCassa({
  searchParams,
}: {
  searchParams: Promise<{ dal?: string; al?: string; q?: string; stato?: string; errore?: string }>;
}) {
  const session = await requireSession();
  const sp = await searchParams;
  const dal = sp.dal && isValid(parseISO(sp.dal)) ? parseISO(sp.dal) : subDays(new Date(), 30);
  const al = sp.al && isValid(parseISO(sp.al)) ? parseISO(sp.al) : new Date();
  const q = sp.q?.trim() ?? "";
  const stato = sp.stato ?? "";

  const sales = await prisma.sale.findMany({
    where: {
      date: { gte: startOfDay(dal), lte: endOfDay(al) },
      ...(stato ? { status: stato as "COMPLETATO" | "SOSPESO" | "ANNULLATO" } : { status: { not: "ANNULLATO" } }),
      ...(q
        ? {
            client: {
              OR: [{ firstName: { contains: q, mode: "insensitive" } }, { lastName: { contains: q, mode: "insensitive" } }],
            },
          }
        : {}),
    },
    include: { client: true, items: { include: { operator: true } }, payments: true, cashier: true },
    orderBy: { date: "desc" },
    take: 500,
  });

  // Regola contanti: i dipendenti non vedono i pagamenti in contanti; i passaggi pagati solo in contanti scompaiono dall'elenco.
  const rows = (await Promise.all(sales.map(async (s) => ({ ...s, vis: filterPayments(session, s.payments), editable: await canEditSale(session, s.payments, s.status) }))))
    .filter((s) => !saleHiddenFor(session, s.payments));
  const totals = new Map<string, number>();
  for (const s of rows) for (const p of s.vis) totals.set(p.method, (totals.get(p.method) ?? 0) + num(p.amount));
  const grand = [...totals.values()].reduce((a, b) => a + b, 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-4xl">Documenti emessi</h1>
        {sp.errore === "modifica" && <p className="w-full text-sm text-danger">Questo passaggio contiene contanti: può modificarlo solo l&apos;amministratore.</p>}
        <Link href="/cassa" className="btn-primary">
          Torna in cassa
        </Link>
      </div>
      <form className="card flex flex-wrap items-end gap-3 p-4">
        <label>
          <span className="label">Dal</span>
          <input type="date" name="dal" defaultValue={format(dal, "yyyy-MM-dd")} className="input" />
        </label>
        <label>
          <span className="label">Al</span>
          <input type="date" name="al" defaultValue={format(al, "yyyy-MM-dd")} className="input" />
        </label>
        <label className="flex-1">
          <span className="label">Cliente</span>
          <input name="q" defaultValue={q} className="input" placeholder="Nome o cognome" />
        </label>
        <label>
          <span className="label">Stato</span>
          <select name="stato" defaultValue={stato} className="input">
            <option value="">Tutti</option>
            <option value="COMPLETATO">Completati</option>
            <option value="SOSPESO">Con sospeso</option>
            {session.role === "ADMIN" && <option value="ANNULLATO">Annullati</option>}
          </select>
        </label>
        <button className="btn-primary">Cerca</button>
      </form>

      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <div className="card kpi p-4">
          <p className="kpi-label">{session.role === "ADMIN" ? "Totale incassato" : "Totale (elettronico)"}</p>
          <p className="kpi-value">{eur(grand)}</p>
        </div>
        {[...totals.entries()].map(([m, v]) => (
          <div key={m} className="card kpi p-4">
            <p className="kpi-label">{PAYMENT_LABEL[m as keyof typeof PAYMENT_LABEL]}</p>
            <p className="kpi-value">{eur(v)}</p>
          </div>
        ))}
      </div>

      <div className="card overflow-hidden">
        <table className="table">
          <thead>
            <tr>
              <th>N.</th>
              <th>Data</th>
              <th>Cliente</th>
              <th>Voci</th>
              <th>Pagamenti</th>
              <th className="text-right">Importo</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.id} className={s.status === "ANNULLATO" ? "opacity-50 line-through" : ""}>
                <td className="text-grey">#{s.number}</td>
                <td className="whitespace-nowrap">{format(s.date, "d MMM yyyy · HH:mm", { locale: it })}</td>
                <td className="capitalize">
                  {s.client ? (
                    <Link href={`/clienti/${s.clientId}`} className="font-medium hover:underline">
                      {s.client.lastName} {s.client.firstName}
                    </Link>
                  ) : (
                    <span className="text-grey">Occasionale</span>
                  )}
                </td>
                <td className="max-w-xs text-xs text-grey">
                  {s.items.map((i) => `${i.name}${i.operator ? ` (${i.operator.name})` : ""}`).join(", ")}
                </td>
                <td className="text-xs">
                  {s.vis.map((p) => (
                    <span key={p.id} className="badge mr-1 mb-1 bg-ivory text-stone">
                      {PAYMENT_LABEL[p.method]} {eur(p.amount)}
                    </span>
                  ))}
                  {num(s.suspended) > 0 && <span className="badge bg-warn/15 text-warn">sospeso {eur(s.suspended)}</span>}
                </td>
                <td className="text-right font-medium">{eur(s.vis.reduce((a, p) => a + num(p.amount), 0))}</td>
                <td className="text-right">
                  {num(s.suspended) > 0 && s.status !== "ANNULLATO" && (
                    <form action={settleSuspended.bind(null, s.id)} className="flex items-center gap-1">
                      <input name="amount" defaultValue={num(s.suspended)} className="input w-20 py-1 text-xs" />
                      <select name="method" className="input w-24 py-1 text-xs">
                        <option value="CONTANTI">Contanti</option>
                        <option value="BANCOMAT">Bancomat</option>
                        <option value="CARTA">Carta</option>
                      </select>
                      <button className="btn-outline py-1 text-xs">Salda</button>
                    </form>
                  )}
                  <div className="mt-1 flex items-center justify-end gap-3">
                    {s.editable && (
                      <Link href={`/cassa?modifica=${s.id}`} className="text-xs text-gold-dark hover:underline">
                        Modifica
                      </Link>
                    )}
                    {session.role === "ADMIN" && s.status !== "ANNULLATO" && (
                      <form action={cancelSale.bind(null, s.id)}>
                        <button className="text-xs text-danger hover:underline">Annulla</button>
                      </form>
                    )}
                  </div>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={7} className="py-12 text-center text-grey">
                  Nessun documento nel periodo.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
