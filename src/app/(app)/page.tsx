import Link from "next/link";
import { startOfDay, endOfDay, subDays, format, startOfMonth } from "date-fns";
import { it } from "date-fns/locale";
import { prisma } from "@/lib/db";
import { requireSession } from "@/lib/auth";
import { eur, num, paymentsWhereFor, salesWhereFor, appointmentsWhereFor } from "@/lib/money";
import { hideCashAppointments } from "@/lib/staff-visibility";

export const dynamic = "force-dynamic";

export default async function Dashboard() {
  const session = await requireSession();
  const now = new Date();
  const [todayAll, lastSales, absent, inProgress, monthPayments, msgQueue, birthdays] = await Promise.all([
    prisma.appointment.findMany({
      where: { startAt: { gte: startOfDay(now), lte: endOfDay(now) }, status: { notIn: ["ANNULLATO"] }, ...appointmentsWhereFor(session) },
      include: { client: true, operator: true, services: { orderBy: { sortOrder: "asc" } } },
      orderBy: { startAt: "asc" },
    }),
    prisma.sale.findMany({
      where: { status: "COMPLETATO", ...salesWhereFor(session) },
      include: { client: true, payments: { where: paymentsWhereFor(session) } },
      orderBy: { date: "desc" },
      take: 6,
    }),
    prisma.client.count({
      where: {
        active: true,
        sales: { none: { date: { gte: subDays(now, 60) } } },
        appointments: { none: { startAt: { gte: now } } },
      },
    }),
    prisma.appointment.count({ where: { status: "IN_LAVORAZIONE" } }),
    prisma.payment.aggregate({
      _sum: { amount: true },
      where: { ...paymentsWhereFor(session), sale: { date: { gte: startOfMonth(now) }, status: "COMPLETATO" } },
    }),
    prisma.messageLog.count({ where: { status: "IN_CODA" } }),
    prisma.$queryRaw<{ count: bigint }[]>`
      SELECT count(*)::bigint as count FROM "Client"
      WHERE active AND "birthDate" IS NOT NULL
      AND to_char("birthDate",'MM-DD') = to_char(now(),'MM-DD')`,
  ]);

  // staff: via anche gli appuntamenti di oggi di chi ha pagato in contanti (anche se il passaggio non è collegato all'appuntamento)
  const today = await hideCashAppointments(session, todayAll);
  const upcoming = today.filter((a) => a.startAt >= now).slice(0, 8);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-4xl">Dashboard</h1>
          <p className="text-sm text-grey">
            {format(now, "EEEE d MMMM yyyy", { locale: it })} · Ciao {session.name}
          </p>
        </div>
        <div className="flex gap-2">
          <Link href="/agenda" className="btn-outline">
            Apri agenda
          </Link>
          <Link href="/cassa" className="btn-primary">
            Apri cassa
          </Link>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Appuntamenti oggi" value={String(today.length)} hint={`${inProgress} in lavorazione`} />
        {session.role === "ADMIN" ? (
          <Stat label="Incasso del mese" value={eur(num(monthPayments._sum.amount))} hint={format(now, "MMMM", { locale: it })} />
        ) : (
          <Stat label="Completati oggi" value={String(today.filter((a) => a.status === "COMPLETATO").length)} hint="passaggi chiusi" />
        )}
        <Stat label="Clienti assenti da 60 giorni" value={String(absent)} hint="da recuperare" accent />
        <Stat label="WhatsApp in coda" value={String(msgQueue)} hint={`${Number(birthdays[0]?.count ?? 0)} compleanni oggi`} />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="card p-5 lg:col-span-1">
          <h2 className="mb-3 text-xl">Prossimi appuntamenti</h2>
          {upcoming.length === 0 && <p className="text-sm text-grey">Nessun altro appuntamento oggi.</p>}
          <ul className="space-y-3">
            {upcoming.map((a) => (
              <li key={a.id} className="flex items-start gap-3 text-sm">
                <span className="w-12 shrink-0 font-medium">{format(a.startAt, "HH:mm")}</span>
                <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-gold" />
                <div className="min-w-0">
                  <Link href={a.clientId ? `/clienti/${a.clientId}` : "/agenda"} className="font-medium capitalize hover:underline">
                    {a.client ? `${a.client.lastName} ${a.client.firstName}` : a.clientName ?? "—"}
                  </Link>
                  <p className="truncate text-xs text-grey">
                    {a.operator?.name} · {a.services.map((s) => s.name).join(", ")}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="card p-5 lg:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-xl">Ultimi passaggi in cassa</h2>
            <Link href="/cassa/storico" className="text-xs uppercase tracking-wider text-gold-dark hover:underline">
              Visualizza tutti
            </Link>
          </div>
          <table className="table">
            <thead>
              <tr>
                <th>Cliente</th>
                <th>Data</th>
                <th>Metodo</th>
                <th className="text-right">Importo</th>
              </tr>
            </thead>
            <tbody>
              {lastSales.map((s) => {
                const visible = s.payments.reduce((a, p) => a + num(p.amount), 0);
                return (
                  <tr key={s.id}>
                    <td className="font-medium capitalize">
                      {s.client ? `${s.client.lastName} ${s.client.firstName}` : "Cliente occasionale"}
                    </td>
                    <td className="text-grey">{format(s.date, "d MMM yyyy · HH:mm", { locale: it })}</td>
                    <td>
                      {s.payments.length === 0 ? (
                        <span className="badge bg-ivory text-grey">—</span>
                      ) : (
                        s.payments.map((p) => (
                          <span key={p.id} className="badge mr-1 bg-ivory text-stone">
                            {p.method.toLowerCase()}
                          </span>
                        ))
                      )}
                    </td>
                    <td className="text-right font-medium">{eur(visible)}</td>
                  </tr>
                );
              })}
              {lastSales.length === 0 && (
                <tr>
                  <td colSpan={4} className="text-center text-grey">
                    Nessun passaggio registrato.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  );
}

function Stat({ label, value, hint, accent }: { label: string; value: string; hint?: string; accent?: boolean }) {
  return (
    <div className="card kpi relative overflow-hidden p-5">
      <span className={`absolute right-4 top-4 h-3 w-3 rounded-full ${accent ? "bg-gold" : "bg-sand"}`} />
      <p className="kpi-label pr-5">{label}</p>
      <p className="kpi-value mt-2 font-medium">{value}</p>
      {hint && <p className="mt-1 text-xs text-grey">{hint}</p>}
    </div>
  );
}
