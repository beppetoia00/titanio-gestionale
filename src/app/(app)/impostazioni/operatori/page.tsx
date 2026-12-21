import Link from "next/link";
import { prisma } from "@/lib/db";
import { saveOperator, toggleOperator, saveUser, toggleUser } from "@/lib/actions/impostazioni";
import { Field } from "@/components/ClientForm";

export const dynamic = "force-dynamic";

const DAYS: [string, string][] = [
  ["lunedi", "Lun"],
  ["martedi", "Mar"],
  ["mercoledi", "Mer"],
  ["giovedi", "Gio"],
  ["venerdi", "Ven"],
  ["sabato", "Sab"],
  ["domenica", "Dom"],
];
type Shifts = Record<string, { stato: string; inizio?: string; fine?: string }>;

export default async function Operatori({ searchParams }: { searchParams: Promise<{ op?: string; nuovo?: string; user?: string; nuovoUser?: string; error?: string }> }) {
  const sp = await searchParams;
  const [operators, users, editOp, editUser] = await Promise.all([
    prisma.operator.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], include: { user: true } }),
    prisma.user.findMany({ orderBy: { name: "asc" }, include: { operator: true } }),
    sp.op ? prisma.operator.findUnique({ where: { id: sp.op } }) : null,
    sp.user ? prisma.user.findUnique({ where: { id: sp.user } }) : null,
  ]);
  const shifts = (editOp?.shifts ?? {}) as Shifts;

  return (
    <div className="space-y-6">
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-2xl">Operatori</h2>
          <Link href="/impostazioni/operatori?nuovo=1" className="btn-primary">
            Nuovo operatore
          </Link>
        </div>
        {(sp.nuovo || editOp) && (
          <form action={saveOperator.bind(null, editOp?.id ?? null)} className="card space-y-4 p-5">
            <h3 className="text-xl">{editOp ? `Modifica ${editOp.name}` : "Nuovo operatore"}</h3>
            <div className="grid gap-4 md:grid-cols-5">
              <div className="md:col-span-2">
                <Field label="Nome *">
                  <input name="name" required defaultValue={editOp?.name} className="input" />
                </Field>
              </div>
              <Field label="Sigla">
                <input name="initials" defaultValue={editOp?.initials ?? ""} className="input" maxLength={3} />
              </Field>
              <Field label="Colore agenda">
                <input type="color" name="color" defaultValue={editOp?.color ?? "#C9A75A"} className="input h-10 p-1" />
              </Field>
              <Field label="Ordine">
                <input type="number" name="sortOrder" defaultValue={editOp?.sortOrder ?? operators.length} className="input" />
              </Field>
            </div>
            <div className="flex flex-wrap gap-5 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" name="showInAgenda" defaultChecked={editOp?.showInAgenda ?? true} /> In agenda
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" name="showInCassa" defaultChecked={editOp?.showInCassa ?? true} /> In cassa
              </label>
              <label className="flex items-center gap-2">
                Coefficiente provvigione <input name="coefficient" defaultValue={editOp?.coefficient ?? 1} className="input w-20 py-1" />
              </label>
            </div>
            <div>
              <p className="label">Turni settimanali</p>
              <div className="grid gap-2 md:grid-cols-7">
                {DAYS.map(([k, l]) => {
                  const s = shifts[k];
                  const on = s ? s.stato === "lavora" : !["lunedi", "domenica"].includes(k);
                  return (
                    <div key={k} className="rounded-xl bg-ivory p-2 text-xs">
                      <label className="flex items-center gap-1 font-medium">
                        <input type="checkbox" name={`${k}_on`} defaultChecked={on} /> {l}
                      </label>
                      <input type="time" name={`${k}_i`} defaultValue={s?.inizio ?? "10:00"} className="input mt-1 py-0.5 text-xs" />
                      <input type="time" name={`${k}_f`} defaultValue={s?.fine ?? "20:00"} className="input mt-1 py-0.5 text-xs" />
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Link href="/impostazioni/operatori" className="btn-ghost">
                Annulla
              </Link>
              <button className="btn-primary">Salva operatore</button>
            </div>
          </form>
        )}
        <div className="card overflow-hidden">
          <table className="table">
            <thead>
              <tr>
                <th>Operatore</th>
                <th>Turni</th>
                <th>Agenda</th>
                <th>Cassa</th>
                <th>Accesso</th>
                <th>Stato</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {operators.map((o) => {
                const sh = (o.shifts ?? {}) as Shifts;
                return (
                  <tr key={o.id} className={o.active ? "" : "opacity-50"}>
                    <td className="font-medium">
                      <span className="mr-2 inline-block h-3 w-3 rounded-full align-middle" style={{ background: o.color ?? "#C9A75A" }} />
                      {o.name}
                    </td>
                    <td className="text-xs text-grey">
                      {DAYS.filter(([k]) => sh[k]?.stato === "lavora")
                        .map(([, l]) => l)
                        .join(" ") || "—"}
                    </td>
                    <td>{o.showInAgenda ? "sì" : "no"}</td>
                    <td>{o.showInCassa ? "sì" : "no"}</td>
                    <td className="text-xs">{o.user ? `${o.user.email} (${o.user.role === "ADMIN" ? "admin" : "dipendente"})` : "—"}</td>
                    <td>
                      <form action={toggleOperator.bind(null, o.id)}>
                        <button className={`badge ${o.active ? "bg-ok/10 text-ok" : "bg-grey/10 text-grey"}`}>{o.active ? "attivo" : "disattivo"}</button>
                      </form>
                    </td>
                    <td className="text-right">
                      <Link href={`/impostazioni/operatori?op=${o.id}`} className="text-xs text-gold-dark hover:underline">
                        Modifica
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-2xl">Accessi al gestionale</h2>
            <p className="text-xs text-grey">Gli amministratori vedono tutto. I dipendenti non vedono i pagamenti in contanti, le spese, le statistiche e le impostazioni.</p>
          </div>
          <Link href="/impostazioni/operatori?nuovoUser=1" className="btn-primary">
            Nuovo accesso
          </Link>
        </div>
        {sp.error && <p className="text-sm text-danger">{sp.error}</p>}
        {(sp.nuovoUser || editUser) && (
          <form action={saveUser.bind(null, editUser?.id ?? null)} className="card space-y-4 p-5">
            <h3 className="text-xl">{editUser ? `Modifica accesso di ${editUser.name}` : "Nuovo accesso"}</h3>
            <div className="grid gap-4 md:grid-cols-5">
              <Field label="Nome *">
                <input name="name" required defaultValue={editUser?.name} className="input" />
              </Field>
              <Field label="Email (login) *">
                <input name="email" type="email" required defaultValue={editUser?.email} className="input" />
              </Field>
              <Field label={editUser ? "Nuova password (vuota = invariata)" : "Password * (min. 8)"}>
                <input name="password" type="password" minLength={editUser ? 0 : 8} className="input" autoComplete="new-password" />
              </Field>
              <Field label="Ruolo">
                <select name="role" defaultValue={editUser?.role ?? "STAFF"} className="input">
                  <option value="STAFF">Dipendente</option>
                  <option value="ADMIN">Amministratore</option>
                </select>
              </Field>
              <Field label="Operatore collegato">
                <select name="operatorId" defaultValue={editUser?.operatorId ?? ""} className="input">
                  <option value="">—</option>
                  {operators.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="flex justify-end gap-2">
              <Link href="/impostazioni/operatori" className="btn-ghost">
                Annulla
              </Link>
              <button className="btn-primary">Salva accesso</button>
            </div>
          </form>
        )}
        <div className="card overflow-hidden">
          <table className="table">
            <thead>
              <tr>
                <th>Nome</th>
                <th>Email</th>
                <th>Ruolo</th>
                <th>Operatore</th>
                <th>Ultimo accesso</th>
                <th>Stato</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className={u.active ? "" : "opacity-50"}>
                  <td className="font-medium">{u.name}</td>
                  <td>{u.email}</td>
                  <td>
                    <span className={`badge ${u.role === "ADMIN" ? "bg-gold/20 text-gold-dark" : "bg-ivory text-stone"}`}>{u.role === "ADMIN" ? "Amministratore" : "Dipendente"}</span>
                  </td>
                  <td>{u.operator?.name ?? "—"}</td>
                  <td className="text-xs text-grey">{u.lastLoginAt ? u.lastLoginAt.toLocaleString("it-IT") : "mai"}</td>
                  <td>
                    <form action={toggleUser.bind(null, u.id)}>
                      <button className={`badge ${u.active ? "bg-ok/10 text-ok" : "bg-grey/10 text-grey"}`}>{u.active ? "attivo" : "bloccato"}</button>
                    </form>
                  </td>
                  <td className="text-right">
                    <Link href={`/impostazioni/operatori?user=${u.id}`} className="text-xs text-gold-dark hover:underline">
                      Modifica
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
