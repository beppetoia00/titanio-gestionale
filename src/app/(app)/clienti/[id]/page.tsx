import Link from "next/link";
import { notFound } from "next/navigation";
import { format, differenceInDays } from "date-fns";
import { it } from "date-fns/locale";
import { prisma } from "@/lib/db";
import { requireSession } from "@/lib/auth";
import { contactsVisibleTo, eur, num, filterPayments, PAYMENT_LABEL, saleHiddenFor, appointmentsWhereFor } from "@/lib/money";
import { waLink } from "@/lib/messaging/whatsapp";
import { hideCashAppointments } from "@/lib/staff-visibility";
import { addTechnicalNote, updateTechnicalNote, deleteTechnicalNote, deleteClient, movePoints, moveCredit, toggleBlacklist } from "@/lib/actions/clienti";
import { ConfirmButton } from "@/components/ui/ConfirmButton";

export const dynamic = "force-dynamic";

const TABS = [
  ["riepilogo", "Riepilogo"],
  ["storico", "Storico"],
  ["note", "Note tecniche"],
  ["appuntamenti", "Appuntamenti"],
  ["punti", "Punti e premi"],
  ["credito", "Credito"],
  ["abbonamenti", "Abbonamenti"],
  ["messaggi", "Messaggi"],
] as const;

export default async function SchedaCliente({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string; nota?: string }>;
}) {
  const session = await requireSession();
  const showContacts = contactsVisibleTo(session);
  const { id } = await params;
  const { tab = "riepilogo", nota } = await searchParams;
  const c = await prisma.client.findUnique({
    where: { id },
    include: {
      source: true,
      preferredOperator: true,
      tags: { include: { tag: true } },
      sales: {
        where: { status: { in: ["COMPLETATO", "SOSPESO"] } },
        orderBy: { date: "desc" },
        include: { items: { include: { operator: true } }, payments: true },
      },
      techNotes: { orderBy: { createdAt: "desc" }, include: { type: true, operator: true } },
      appointments: { where: appointmentsWhereFor(session), orderBy: { startAt: "desc" }, take: 60, include: { operator: true, services: { orderBy: { sortOrder: "asc" } } } },
      pointsMovements: { orderBy: { createdAt: "desc" }, take: 50 },
      creditMovements: { orderBy: { createdAt: "desc" }, take: 50 },
      subscriptions: { include: { plan: true }, orderBy: { createdAt: "desc" } },
      messages: { orderBy: { createdAt: "desc" }, take: 50 },
    },
  });
  if (!c || !c.active) notFound();

  // Regola contanti: i dipendenti non vedono i pagamenti in contanti, nemmeno nello storico.
  const sales = c.sales
    .map((s) => ({ ...s, visiblePayments: filterPayments(session, s.payments) }))
    .filter((s) => !saleHiddenFor(session, s.payments));
  const visibleRevenue = sales.reduce((a, s) => a + s.visiblePayments.reduce((x, p) => x + num(p.amount), 0), 0);
  const last = sales[0];
  const lastDays = last ? differenceInDays(new Date(), last.date) : null;
  const avg = sales.length ? visibleRevenue / sales.length : 0;
  const credit = c.creditMovements.reduce((a, m) => a + num(m.amount), 0);
  const suspended = c.sales.reduce((a, s) => a + num(s.suspended), 0);
  // staff: spariscono anche gli appuntamenti nei giorni con un passaggio in contanti
  c.appointments = await hideCashAppointments(session, c.appointments);
  const nextApp = c.appointments.find((a) => a.startAt > new Date() && a.status !== "ANNULLATO");
  const byMonth = new Map<string, typeof sales>();
  for (const s of sales) {
    const k = format(s.date, "yyyy MMMM", { locale: it });
    byMonth.set(k, [...(byMonth.get(k) ?? []), s]);
  }

  return (
    <div className="space-y-5">
      <div className="card">
        <div className="flex flex-wrap items-start justify-between gap-4 px-6 pt-5">
          <div>
            <p className="text-xs uppercase tracking-wider text-grey">Scheda cliente</p>
            <h1 className="text-3xl capitalize">
              {c.lastName} {c.firstName}
            </h1>
            <p className="mt-1 text-sm text-grey">
              Frequenza {c.frequency ?? "—"} · {lastDays !== null ? `ultimo passaggio ${lastDays} giorni fa` : "nessun passaggio"}
              {nextApp && ` · prossimo appuntamento ${format(nextApp.startAt, "d MMM HH:mm", { locale: it })}`}
            </p>
            <div className="mt-2 flex flex-wrap gap-1">
              {c.blacklist && <span className="badge bg-black font-bold uppercase tracking-wider text-danger">Blacklist</span>}
              {c.tags.map((t) => (
                <span key={t.tagId} className="badge bg-ivory text-stone">
                  {t.tag.name}
                </span>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {showContacts && c.mobile && (
              <a className="btn-wa" target="_blank" rel="noreferrer" href={waLink(`${c.mobilePrefix}${c.mobile}`, `Ciao ${cap(c.firstName)}, `)}>
                WhatsApp
              </a>
            )}
            <Link href={`/agenda?cliente=${c.id}`} className="btn-outline">
              Prenota
            </Link>
            <Link href={`/cassa?cliente=${c.id}`} className="btn-primary">
              Passa in cassa
            </Link>
            <form action={toggleBlacklist.bind(null, c.id)}>
              <ConfirmButton
                className={c.blacklist ? "btn-outline" : "btn-outline border-danger/40 text-danger"}
                message={c.blacklist ? "Togliere la cliente dalla blacklist?" : "Mettere la cliente in blacklist? In agenda, chat e ricerche comparirà in nero con la scritta rossa BLACKLIST."}
              >
                {c.blacklist ? "Togli dalla blacklist" : "Blacklist"}
              </ConfirmButton>
            </form>
            <Link href={`/clienti/${c.id}/modifica`} className="btn-outline">
              Modifica profilo
            </Link>
          </div>
        </div>
        <nav className="mt-4 flex gap-1 overflow-x-auto px-4">
          {TABS.map(([k, l]) => (
            <Link key={k} href={`/clienti/${c.id}?tab=${k}`} className={`tab whitespace-nowrap ${tab === k ? "tab-active" : ""}`}>
              {l}
            </Link>
          ))}
        </nav>
      </div>

      {tab === "riepilogo" && (
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="space-y-4">
            <Card>
              <Row label="Cellulare" value={showContacts ? (c.mobile ? `${c.mobilePrefix} ${c.mobile}` : "– –") : c.mobile ? "•••• riservato" : "– –"} />
              {showContacts && <Row label="Telefono" value={c.phone ?? "– –"} />}
              <Row label="Email" value={c.email ?? "– –"} />
              <Row label="Indirizzo" value={[c.address, c.cap, c.city, c.province].filter(Boolean).join(", ") || "– –"} />
              <Row label="Data di nascita" value={c.birthDate ? format(c.birthDate, "d MMMM yyyy", { locale: it }) : "– –"} />
              <Row label="Fidelity card" value={c.fidelityCard ?? "– –"} />
              <Row label="Come ci ha conosciuto" value={c.source?.name ?? "– –"} />
            </Card>
            <Card>
              <p className="font-medium">{c.privacyAccepted ? `Privacy accettata il ${c.privacyDate ? format(c.privacyDate, "d/MM/yyyy") : ""}` : "Privacy non accettata"}</p>
              <div className="mt-2 flex flex-wrap gap-2 text-xs">
                <Pill on={c.privacyMarketing}>Marketing</Pill>
                <Pill on={c.privacyProfiling}>Profilazione</Pill>
                <Pill on={c.privacyHealth}>Dati sulla salute</Pill>
                <Pill on={c.whatsappOptIn}>Promemoria WhatsApp</Pill>
              </div>
            </Card>
            {c.notes && (
              <Card>
                <p className="label">Note personali</p>
                <p className="whitespace-pre-wrap text-sm">{c.notes}</p>
              </Card>
            )}
          </div>
          <Card>
            <Row label="Data di acquisizione" value={format(c.registeredAt, "dd/MM/yyyy")} />
            <Row label="Punti" value={String(c.points)} />
            <Row label="Passaggi in cassa" value={String(sales.length)} />
            {session.role === "ADMIN" && <Row label="Media fiche" value={eur(avg)} />}
            {session.role === "ADMIN" && <Row label="Fatturato totale" value={eur(visibleRevenue)} />}
            <Row label="Sospeso" value={eur(suspended)} />
            <Row label="Credito prepagato" value={eur(credit)} />
            <Row label="Operatore preferito" value={c.preferredOperator?.name ?? "– –"} />
          </Card>
        </div>
      )}

      {tab === "storico" && (
        <div className="space-y-6">
          {sales.length === 0 && <Empty>Nessun passaggio in cassa.</Empty>}
          {[...byMonth.entries()].map(([month, list]) => (
            <section key={month}>
              <h2 className="mb-2 text-2xl capitalize">{month}</h2>
              <div className="space-y-3">
                {list.map((s, i) => (
                  <div key={s.id} className="card p-4">
                    <div className="mb-2 flex items-center justify-between text-sm">
                      <span className="badge bg-ivory text-stone">{list.length - i}</span>
                      <span className="flex items-center gap-3 text-grey">
                        {format(s.date, "d MMMM yyyy · HH:mm", { locale: it })}
                        {s.status !== "ANNULLATO" && (session.role === "ADMIN" || !s.payments.some((p) => p.method === "CONTANTI")) && (
                          <Link href={`/cassa?modifica=${s.id}`} className="text-xs text-gold-dark hover:underline">
                            Modifica
                          </Link>
                        )}
                      </span>
                    </div>
                    <table className="table">
                      <tbody>
                        {s.items.map((it) => (
                          <tr key={it.id}>
                            <td>
                              <p className="font-medium">{it.name}</p>
                              <p className="text-xs text-grey">{it.type.toLowerCase()}</p>
                            </td>
                            <td className="text-xs text-grey">{it.proposal ? "proposta" : ""}</td>
                            <td className="uppercase">{it.operator?.name ?? "—"}</td>
                            <td>{it.quantity} q.tà</td>
                            <td>{eur(it.listPrice)} listino</td>
                            <td>{num(it.discountPct) ? `${num(it.discountPct)}% sconto` : ""}</td>
                            <td className="text-right font-medium">{eur(it.price)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <div className="mt-2 flex items-center justify-end gap-3 border-t border-ivory pt-2 text-sm">
                      {s.visiblePayments.map((p) => (
                        <span key={p.id}>
                          {PAYMENT_LABEL[p.method]} <b>{eur(p.amount)}</b>
                        </span>
                      ))}
                      {num(s.suspended) > 0 && <span className="text-warn">Sospeso {eur(s.suspended)}</span>}
                      {s.visiblePayments.length === 0 && session.role !== "ADMIN" && <span className="text-grey">—</span>}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {tab === "note" && (
        <div className="grid gap-5 lg:grid-cols-3">
          {(() => {
            const editingNote = nota ? c.techNotes.find((n) => n.id === nota) : undefined;
            return editingNote ? (
              <form key={editingNote.id} action={updateTechnicalNote.bind(null, editingNote.id)} className="card space-y-3 p-5 ring-1 ring-gold">
                <h2 className="text-xl">Modifica nota tecnica</h2>
                <p className="text-xs text-grey">del {format(editingNote.createdAt, "d MMMM yyyy", { locale: it })}</p>
                <textarea name="text" rows={6} required className="input" defaultValue={editingNote.text} />
                <div className="flex gap-2">
                  <Link href={`/clienti/${c.id}?tab=note`} className="btn-ghost flex-1 text-center">
                    Annulla
                  </Link>
                  <button className="btn-primary flex-1">Salva modifiche</button>
                </div>
              </form>
            ) : (
              <form action={addTechnicalNote.bind(null, c.id)} className="card space-y-3 p-5">
                <h2 className="text-xl">Aggiungi nota tecnica</h2>
                <textarea name="text" rows={6} required className="input" placeholder="Formula colore, ossigeno, tempi di posa, extension, note su cute e capelli…" />
                <button className="btn-primary w-full">Salva nota</button>
              </form>
            );
          })()}
          <div className="space-y-3 lg:col-span-2">
            {c.techNotes.length === 0 && <Empty>Non hai ancora inserito note tecniche.</Empty>}
            {c.techNotes.map((n) => (
              <div key={n.id} className="card p-4">
                <div className="mb-1 flex justify-between text-xs text-grey">
                  <span>
                    {format(n.createdAt, "d MMMM yyyy · HH:mm", { locale: it })} {n.operator && `· ${n.operator.name}`}
                  </span>
                  <span className="flex items-center gap-3">
                    {n.type && <span className="badge bg-ivory text-stone">{n.type.name}</span>}
                    <Link href={`/clienti/${c.id}?tab=note&nota=${n.id}`} className="text-gold-dark hover:underline">
                      Modifica
                    </Link>
                    <form action={deleteTechnicalNote.bind(null, n.id)}>
                      <ConfirmButton className="text-danger hover:underline" message="Eliminare questa nota tecnica?">
                        Elimina
                      </ConfirmButton>
                    </form>
                  </span>
                </div>
                <p className="whitespace-pre-wrap text-sm">{n.text}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === "appuntamenti" && (
        <div className="card overflow-hidden">
          <table className="table">
            <thead>
              <tr>
                <th>Data</th>
                <th>Ora</th>
                <th>Operatore</th>
                <th>Servizi</th>
                <th>Stato</th>
                <th>Promemoria</th>
              </tr>
            </thead>
            <tbody>
              {c.appointments.map((a) => (
                <tr key={a.id}>
                  <td>{format(a.startAt, "EEE d MMM yyyy", { locale: it })}</td>
                  <td>
                    {format(a.startAt, "HH:mm")}–{format(a.endAt, "HH:mm")}
                  </td>
                  <td>{a.operator?.name}</td>
                  <td>{a.services.map((s) => s.name).join(", ")}</td>
                  <td>
                    <span className="badge bg-ivory text-stone">{a.status.toLowerCase().replace("_", " ")}</span>
                  </td>
                  <td className="text-xs text-grey">{a.reminderSentAt ? `inviato ${format(a.reminderSentAt, "d/MM HH:mm")}` : "—"}</td>
                </tr>
              ))}
              {c.appointments.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-grey">
                    Nessun appuntamento.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === "punti" && (
        <div className="grid gap-5 lg:grid-cols-3">
          <form action={movePoints.bind(null, c.id)} className="card space-y-3 p-5">
            <h2 className="text-xl">Punti disponibili: {c.points}</h2>
            <input name="points" type="number" className="input" placeholder="+10 carica · -10 scarica" required />
            <input name="note" className="input" placeholder="Nota (es. premio assegnato)" />
            <button className="btn-primary w-full">Movimenta punti</button>
          </form>
          <div className="card p-5 lg:col-span-2">
            <h2 className="mb-3 text-xl">Storico movimenti punti</h2>
            {c.pointsMovements.length === 0 && <p className="text-sm text-grey">Nessun movimento.</p>}
            <ul className="divide-y divide-ivory text-sm">
              {c.pointsMovements.map((m) => (
                <li key={m.id} className="flex justify-between py-2">
                  <span>
                    {format(m.createdAt, "d/MM/yyyy HH:mm")} · {m.note ?? (m.points > 0 ? "accredito" : "addebito")}
                  </span>
                  <b className={m.points > 0 ? "text-ok" : "text-danger"}>
                    {m.points > 0 ? "+" : ""}
                    {m.points}
                  </b>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {tab === "credito" && (
        <div className="grid gap-5 lg:grid-cols-3">
          <form action={moveCredit.bind(null, c.id)} className="card space-y-3 p-5">
            <h2 className="text-xl">Credito: {eur(credit)}</h2>
            <input name="amount" className="input" placeholder="+50 accredito · -20 addebito" required />
            <select name="kind" className="input">
              <option value="prepagato">Credito prepagato</option>
              <option value="gift_card">Gift card</option>
              <option value="sospeso">Saldo sospeso</option>
            </select>
            <input name="note" className="input" placeholder="Nota" />
            <button className="btn-primary w-full">Movimenta credito</button>
          </form>
          <div className="card p-5 lg:col-span-2">
            <h2 className="mb-3 text-xl">Storico movimenti credito</h2>
            <ul className="divide-y divide-ivory text-sm">
              {c.creditMovements.map((m) => (
                <li key={m.id} className="flex justify-between py-2">
                  <span>
                    {format(m.createdAt, "d/MM/yyyy HH:mm")} · {m.kind} {m.note && `· ${m.note}`}
                  </span>
                  <b className={num(m.amount) > 0 ? "text-ok" : "text-danger"}>{eur(m.amount)}</b>
                </li>
              ))}
              {c.creditMovements.length === 0 && <li className="py-2 text-grey">Nessun movimento.</li>}
            </ul>
          </div>
        </div>
      )}

      {tab === "abbonamenti" && (
        <div className="card p-5">
          {c.subscriptions.length === 0 && <Empty>Non hai ancora assegnato un abbonamento.</Empty>}
          <ul className="divide-y divide-ivory text-sm">
            {c.subscriptions.map((s) => (
              <li key={s.id} className="flex items-center justify-between py-3">
                <div>
                  <p className="font-medium">{s.plan.name}</p>
                  <p className="text-xs text-grey">
                    valido dal {format(s.validFrom, "d/MM/yyyy")} {s.validTo && `al ${format(s.validTo, "d/MM/yyyy")}`} · {eur(s.pricePaid)}
                  </p>
                </div>
                <span className={`badge ${s.active ? "bg-ok/10 text-ok" : "bg-ivory text-grey"}`}>{s.active ? "Attivo" : "Disattivato"}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {tab === "messaggi" && (
        <div className="card overflow-hidden">
          <div className="flex items-center justify-between gap-3 border-b border-ivory px-4 py-3">
            <p className="text-sm text-grey">Messaggi automatici, manuali e ricevuti.</p>
            <Link href={`/messaggi/chat/c_${c.id}`} className="btn-wa px-4 py-2 text-xs">
              Chat WhatsApp
            </Link>
          </div>
          <table className="table">
            <thead>
              <tr>
                <th>Data</th>
                <th>Tipo</th>
                <th>Testo</th>
                <th>Stato</th>
              </tr>
            </thead>
            <tbody>
              {c.messages.map((m) => (
                <tr key={m.id}>
                  <td className="whitespace-nowrap">{format(m.sentAt ?? m.scheduledFor ?? m.createdAt, "d/MM/yyyy HH:mm")}</td>
                  <td className="text-xs">{m.trigger?.toLowerCase().replace(/_/g, " ") ?? "manuale"}</td>
                  <td className="max-w-md truncate text-xs text-grey">{m.body}</td>
                  <td>
                    <span className={`badge ${m.status === "ERRORE" ? "bg-danger/10 text-danger" : "bg-ivory text-stone"}`}>{m.status.toLowerCase()}</span>
                  </td>
                </tr>
              ))}
              {c.messages.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-10 text-center text-grey">
                    Nessun messaggio inviato.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex items-center justify-between pt-2">
        <Link href="/clienti" className="text-xs uppercase tracking-wider text-gold-dark hover:underline">
          ← Chiudi scheda cliente
        </Link>
        {session.role === "ADMIN" && (
          <form action={deleteClient.bind(null, c.id)}>
            <button className="btn-danger">Elimina cliente</button>
          </form>
        )}
      </div>
    </div>
  );
}

const cap = (s: string) => s.replace(/\b\w/g, (m) => m.toUpperCase());
const Card = ({ children }: { children: React.ReactNode }) => <div className="card space-y-3 p-5">{children}</div>;
const Row = ({ label, value }: { label: string; value: string }) => (
  <div>
    <p className="text-base">{value}</p>
    <p className="text-xs text-grey">{label}</p>
  </div>
);
const Pill = ({ on, children }: { on: boolean; children: React.ReactNode }) => (
  <span className={`badge ${on ? "bg-ok/10 text-ok" : "bg-ivory text-grey line-through"}`}>{children}</span>
);
const Empty = ({ children }: { children: React.ReactNode }) => <p className="py-10 text-center text-xl text-grey">{children}</p>;
