import { format, parseISO, isValid, startOfDay, endOfDay, eachDayOfInterval, startOfMonth, endOfMonth } from "date-fns";
import { it } from "date-fns/locale";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { eur, num } from "@/lib/money";

export const dynamic = "force-dynamic";

export default async function Corrispettivi({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  await requireAdmin();
  const { m } = await searchParams;
  const month = m && isValid(parseISO(m + "-01")) ? parseISO(m + "-01") : new Date();
  const from = startOfMonth(month);
  const to = endOfMonth(month);
  const payments = await prisma.payment.findMany({
    where: { sale: { date: { gte: startOfDay(from), lte: endOfDay(to) }, status: { not: "ANNULLATO" } } },
    include: { sale: { select: { date: true, documentType: true } } },
  });
  const days = eachDayOfInterval({ start: from, end: to > new Date() ? new Date() : to });
  const rows = days.map((d) => {
    const k = format(d, "yyyy-MM-dd");
    const ps = payments.filter((p) => format(p.sale.date, "yyyy-MM-dd") === k);
    const by = (m: string) => ps.filter((p) => p.method === m).reduce((a, p) => a + num(p.amount), 0);
    return { d, contanti: by("CONTANTI"), elettronico: by("BANCOMAT") + by("CARTA"), altro: by("ALTRO") + by("CREDITO") + by("ABBONAMENTO"), n: new Set(ps.map((p) => p.saleId)).size, tot: ps.reduce((a, p) => a + num(p.amount), 0) };
  });
  const sum = (k: "contanti" | "elettronico" | "altro" | "tot" | "n") => rows.reduce((a, r) => a + r[k], 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-4xl">Corrispettivi giornalieri</h1>
        <form className="flex items-end gap-2">
          <input type="month" name="m" defaultValue={format(month, "yyyy-MM")} className="input" />
          <button className="btn-primary">Mostra</button>
          <button formAction="/api/export/corrispettivi" formMethod="get" className="btn-outline">
            Esporta CSV
          </button>
        </form>
      </div>
      <div className="card overflow-hidden">
        <table className="table">
          <thead>
            <tr>
              <th>Giorno</th>
              <th className="text-right">Passaggi</th>
              <th className="text-right">Contanti</th>
              <th className="text-right">Elettronico</th>
              <th className="text-right">Altro</th>
              <th className="text-right">Totale</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.d.toISOString()} className={r.tot === 0 ? "text-grey/60" : ""}>
                <td className="capitalize">{format(r.d, "EEE d MMMM", { locale: it })}</td>
                <td className="text-right">{r.n}</td>
                <td className="text-right">{eur(r.contanti)}</td>
                <td className="text-right">{eur(r.elettronico)}</td>
                <td className="text-right">{eur(r.altro)}</td>
                <td className="text-right font-medium">{eur(r.tot)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="bg-cream font-semibold">
              <td>Totale {format(month, "MMMM yyyy", { locale: it })}</td>
              <td className="text-right">{sum("n")}</td>
              <td className="text-right">{eur(sum("contanti"))}</td>
              <td className="text-right">{eur(sum("elettronico"))}</td>
              <td className="text-right">{eur(sum("altro"))}</td>
              <td className="text-right">{eur(sum("tot"))}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
