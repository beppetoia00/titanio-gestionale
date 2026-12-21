import Link from "next/link";
import { format, parseISO, isValid, startOfMonth, endOfMonth, startOfDay, endOfDay } from "date-fns";
import { it } from "date-fns/locale";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { eur, num } from "@/lib/money";
import { saveExpense, toggleExpensePaid, deleteExpense } from "@/lib/actions/spese";
import { Field } from "@/components/ClientForm";

export const dynamic = "force-dynamic";

export default async function SpesePage({
  searchParams,
}: {
  searchParams: Promise<{ dal?: string; al?: string; q?: string; tipo?: string; edit?: string; nuova?: string; error?: string }>;
}) {
  await requireAdmin();
  const sp = await searchParams;
  const dal = sp.dal && isValid(parseISO(sp.dal)) ? parseISO(sp.dal) : startOfMonth(new Date());
  const al = sp.al && isValid(parseISO(sp.al)) ? parseISO(sp.al) : endOfMonth(new Date());
  const [expenses, items, areas, editing] = await Promise.all([
    prisma.expense.findMany({
      where: {
        date: { gte: startOfDay(dal), lte: endOfDay(al) },
        ...(sp.tipo === "pagate" ? { paid: true } : sp.tipo === "scadenze" ? { paid: false } : {}),
        ...(sp.q ? { OR: [{ description: { contains: sp.q, mode: "insensitive" } }, { item: { name: { contains: sp.q, mode: "insensitive" } } }] } : {}),
      },
      include: { item: { include: { area: true } } },
      orderBy: { date: "desc" },
    }),
    prisma.expenseItem.findMany({ include: { area: true }, orderBy: { name: "asc" } }),
    prisma.expenseArea.findMany({ orderBy: { name: "asc" } }),
    sp.edit ? prisma.expense.findUnique({ where: { id: sp.edit } }) : null,
  ]);
  const total = expenses.reduce((a, e) => a + num(e.amount), 0);
  const unpaid = expenses.filter((e) => !e.paid).reduce((a, e) => a + num(e.amount), 0);
  const byArea = new Map<string, number>();
  for (const e of expenses) byArea.set(e.item?.area?.name ?? "Altro", (byArea.get(e.item?.area?.name ?? "Altro") ?? 0) + num(e.amount));
  const showForm = !!sp.nuova || !!editing;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-4xl">
            Spese <span className="text-lg text-grey">({expenses.length})</span>
          </h1>
          <p className="text-sm text-grey">
            Totale periodo {eur(total)} · da pagare {eur(unpaid)}
          </p>
        </div>
        <div className="flex gap-2">
          <Link href="/impostazioni/spese" className="btn-outline">
            Voci e aree di spesa
          </Link>
          <Link href="/spese?nuova=1" className="btn-primary">
            Aggiungi spesa
          </Link>
        </div>
      </div>

      {showForm && (
        <form action={saveExpense.bind(null, editing?.id ?? null)} className="card space-y-4 p-5">
          <h2 className="text-xl">{editing ? "Modifica spesa" : "Nuova spesa o scadenza"}</h2>
          {sp.error && <p className="text-sm text-danger">{sp.error}</p>}
          <div className="grid gap-4 md:grid-cols-4">
            <Field label="Voce di spesa">
              <select name="itemId" defaultValue={editing?.itemId ?? ""} className="input">
                <option value="">—</option>
                {areas.map((a) => (
                  <optgroup key={a.id} label={a.name}>
                    {items.filter((i) => i.areaId === a.id).map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
                {items.filter((i) => !i.areaId).map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Descrizione">
              <input name="description" defaultValue={editing?.description ?? ""} className="input" placeholder="es. prima rata" />
            </Field>
            <Field label="Importo *">
              <input name="amount" required defaultValue={editing ? num(editing.amount) : ""} className="input" />
            </Field>
            <Field label="Metodo di pagamento">
              <select name="method" defaultValue={editing?.method ?? ""} className="input">
                <option value="">—</option>
                {["Bonifico", "Contanti", "Carta", "RID/SDD", "Assegno", "Altro"].map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </Field>
            <Field label="Tipo">
              <select name="paid" defaultValue={editing ? String(editing.paid) : "true"} className="input">
                <option value="true">Spesa pagata</option>
                <option value="false">Scadenza da pagare</option>
              </select>
            </Field>
            <Field label="Data pagamento / scadenza *">
              <input type="date" name="date" required defaultValue={editing ? format(editing.date, "yyyy-MM-dd") : format(new Date(), "yyyy-MM-dd")} className="input" />
            </Field>
            {!editing && (
              <Field label="Ripeti mensilmente (n. rate successive)">
                <input name="repeat" type="number" min={0} defaultValue={0} className="input" />
              </Field>
            )}
            <label className="flex items-end gap-2 pb-2 text-sm">
              <input type="checkbox" name="visibleToStaff" value="true" defaultChecked={editing?.visibleToStaff} /> Visibile alla reception
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <Link href="/spese" className="btn-ghost">
              Annulla
            </Link>
            <button className="btn-primary">{editing ? "Aggiorna spesa" : "Aggiungi spesa"}</button>
          </div>
        </form>
      )}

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
          <span className="label">Cerca</span>
          <input name="q" defaultValue={sp.q ?? ""} className="input" />
        </label>
        <label>
          <span className="label">Tipo</span>
          <select name="tipo" defaultValue={sp.tipo ?? ""} className="input">
            <option value="">Spese e scadenze</option>
            <option value="pagate">Solo spese pagate</option>
            <option value="scadenze">Solo scadenze</option>
          </select>
        </label>
        <button className="btn-primary">Filtra</button>
      </form>

      <div className="grid gap-5 lg:grid-cols-[1fr_280px]">
        <div className="card overflow-hidden">
          <table className="table">
            <thead>
              <tr>
                <th>Data</th>
                <th>Voce</th>
                <th>Descrizione</th>
                <th>Metodo</th>
                <th>Stato</th>
                <th className="text-right">Importo</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {expenses.map((e) => (
                <tr key={e.id}>
                  <td className="whitespace-nowrap">{format(e.date, "d MMM yyyy", { locale: it })}</td>
                  <td>
                    <p className="font-medium">{e.item?.name ?? "—"}</p>
                    <p className="text-xs text-grey">{e.item?.area?.name}</p>
                  </td>
                  <td className="text-grey">{e.description}</td>
                  <td>{e.method}</td>
                  <td>
                    <form action={toggleExpensePaid.bind(null, e.id)}>
                      <button className={`badge ${e.paid ? "bg-ok/10 text-ok" : "bg-warn/15 text-warn"}`}>{e.paid ? "pagata" : "da pagare"}</button>
                    </form>
                  </td>
                  <td className="text-right font-medium">{eur(e.amount)}</td>
                  <td className="whitespace-nowrap text-right text-xs">
                    <Link href={`/spese?edit=${e.id}`} className="text-gold-dark hover:underline">
                      Modifica
                    </Link>
                    <form action={deleteExpense.bind(null, e.id)} className="inline">
                      <button className="ml-2 text-danger hover:underline">Elimina</button>
                    </form>
                  </td>
                </tr>
              ))}
              {expenses.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-grey">
                    Nessuna spesa nel periodo. Aggiungine una con il pulsante in alto.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <aside className="card p-5">
          <h2 className="mb-3 text-xl">Per area di spesa</h2>
          <ul className="space-y-2 text-sm">
            {[...byArea.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => (
              <li key={k} className="flex justify-between">
                <span>{k}</span>
                <b>{eur(v)}</b>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  );
}
