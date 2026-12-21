import Link from "next/link";
import { endOfDay, startOfDay, startOfMonth, subDays } from "date-fns";
import { requireAdmin } from "@/lib/auth";
import { andamentoAnnuale, riepilogo } from "@/lib/stats/queries";
import type { Periodo } from "@/lib/stats/periodo";
import { StatisticheHome } from "@/components/statistiche/StatisticheHome";
import { GRUPPI_REPORT } from "@/components/statistiche/reportIndex";

export const dynamic = "force-dynamic";
export const metadata = { title: "Statistiche" };

export default async function Statistiche() {
  await requireAdmin();
  const oggi = new Date();
  const per = (dal: Date, al: Date): Periodo => ({ dal: startOfDay(dal), al: endOfDay(al), preset: "periodico", label: "" });
  const [andamento, mese, giorno, ieri] = await Promise.all([
    andamentoAnnuale(),
    riepilogo(per(startOfMonth(oggi), oggi)),
    riepilogo(per(oggi, oggi)),
    riepilogo(per(subDays(oggi, 1), subDays(oggi, 1))),
  ]);
  const plain = <T,>(x: T) => JSON.parse(JSON.stringify(x)) as T;

  return (
    <div className="space-y-5">
      <StatisticheHome andamento={plain(andamento)} riepiloghi={{ mese: plain(mese), oggi: plain(giorno), ieri: plain(ieri) }} />

      <section className="card divide-y divide-sand/60 p-5 sm:p-6">
        {GRUPPI_REPORT.map((g) => (
          <div key={g.titolo} className="py-5 first:pt-0 last:pb-0">
            <h2 className="mb-4 text-xl">{g.titolo}</h2>
            <ul className="grid gap-x-6 gap-y-4 sm:grid-cols-2 xl:grid-cols-4">
              {g.voci.map((v) => (
                <li key={v.slug}>
                  <Link href={`/statistiche/${v.slug}`} className="group flex gap-3">
                    <span className="mt-0.5 grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-ivory text-gold transition group-hover:bg-gold group-hover:text-black">
                      <v.icona size={20} />
                    </span>
                    <span>
                      <span className="block font-medium text-black group-hover:underline">{v.titolo}</span>
                      <span className="block text-xs leading-snug text-grey">{v.descrizione}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>
    </div>
  );
}
