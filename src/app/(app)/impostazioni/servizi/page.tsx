import Link from "next/link";
import { prisma } from "@/lib/db";
import { eur, num } from "@/lib/money";
import { saveService, toggleService } from "@/lib/actions/impostazioni";
import { saveSimple, deleteSimple } from "@/lib/actions/prodotti";
import { Field } from "@/components/ClientForm";

export const dynamic = "force-dynamic";

export default async function Servizi({ searchParams }: { searchParams: Promise<{ edit?: string; nuovo?: string; cat?: string }> }) {
  const sp = await searchParams;
  const [services, categories, departments, editing] = await Promise.all([
    prisma.service.findMany({ include: { category: true }, orderBy: [{ category: { sortOrder: "asc" } }, { name: "asc" }] }),
    prisma.serviceCategory.findMany({ include: { department: true, _count: { select: { services: true } } }, orderBy: { sortOrder: "asc" } }),
    prisma.department.findMany({ orderBy: { name: "asc" } }),
    sp.edit ? prisma.service.findUnique({ where: { id: sp.edit } }) : null,
  ]);
  const list = sp.cat ? services.filter((s) => s.categoryId === sp.cat) : services;

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_300px]">
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-2xl">
            Servizi <span className="text-base text-grey">({services.length})</span>
          </h2>
          <Link href="/impostazioni/servizi?nuovo=1" className="btn-primary">
            Nuovo servizio
          </Link>
        </div>
        {(sp.nuovo || editing) && (
          <form action={saveService.bind(null, editing?.id ?? null)} className="card space-y-4 p-5">
            <h3 className="text-xl">{editing ? `Modifica ${editing.name}` : "Nuovo servizio"}</h3>
            <div className="grid gap-4 md:grid-cols-6">
              <div className="md:col-span-2">
                <Field label="Nome *">
                  <input name="name" required defaultValue={editing?.name} className="input" />
                </Field>
              </div>
              <Field label="Categoria">
                <select name="categoryId" defaultValue={editing?.categoryId ?? ""} className="input">
                  <option value="">—</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Prezzo €">
                <input name="price" defaultValue={editing ? num(editing.price) : ""} className="input" />
              </Field>
              <Field label="Durata cliente (min)">
                <input type="number" name="durationClient" defaultValue={editing?.durationClient ?? 30} step={5} className="input" />
              </Field>
              <Field label="Durata operatore (min)">
                <input type="number" name="durationOperator" defaultValue={editing?.durationOperator ?? 30} step={5} className="input" />
              </Field>
              <Field label="Colore">
                <input type="color" name="color" defaultValue={editing?.color ?? "#D9CFBF"} className="input h-10 p-1" />
              </Field>
            </div>
            <div className="flex flex-wrap gap-5 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" name="showInCassa" defaultChecked={editing?.showInCassa ?? true} /> Visibile in cassa
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" name="showInApp" defaultChecked={editing?.showInApp ?? true} /> Prenotabile online
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" name="pointsEnabled" defaultChecked={editing?.pointsEnabled} /> Accumula punti
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <Link href="/impostazioni/servizi" className="btn-ghost">
                Annulla
              </Link>
              <button className="btn-primary">Salva servizio</button>
            </div>
          </form>
        )}
        <div className="card overflow-hidden">
          <table className="table">
            <thead>
              <tr>
                <th>Servizio</th>
                <th>Categoria</th>
                <th className="text-right">Prezzo</th>
                <th className="text-right">Durata</th>
                <th>Cassa</th>
                <th>Stato</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {list.map((s) => (
                <tr key={s.id} className={s.active ? "" : "opacity-50"}>
                  <td className="font-medium">
                    <span className="mr-2 inline-block h-3 w-3 rounded align-middle" style={{ background: s.color ?? s.category?.color ?? "#D9CFBF" }} />
                    {s.name}
                  </td>
                  <td>{s.category?.name ?? "—"}</td>
                  <td className="text-right">{eur(s.price)}</td>
                  <td className="text-right">{s.durationClient} min</td>
                  <td>{s.showInCassa ? "sì" : "no"}</td>
                  <td>
                    <form action={toggleService.bind(null, s.id)}>
                      <button className={`badge ${s.active ? "bg-ok/10 text-ok" : "bg-grey/10 text-grey"}`}>{s.active ? "attivo" : "disattivo"}</button>
                    </form>
                  </td>
                  <td className="text-right">
                    <Link href={`/impostazioni/servizi?edit=${s.id}`} className="text-xs text-gold-dark hover:underline">
                      Modifica
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <aside className="space-y-4">
        <div className="card p-5">
          <h3 className="mb-3 text-xl">Categorie</h3>
          <ul className="space-y-1 text-sm">
            <li>
              <Link href="/impostazioni/servizi" className={`block rounded-lg px-2 py-1 ${!sp.cat ? "bg-ivory font-medium" : "hover:bg-ivory"}`}>
                Tutte
              </Link>
            </li>
            {categories.map((c) => (
              <li key={c.id} className="flex items-center gap-1">
                <Link href={`/impostazioni/servizi?cat=${c.id}`} className={`flex flex-1 items-center justify-between rounded-lg px-2 py-1 ${sp.cat === c.id ? "bg-ivory font-medium" : "hover:bg-ivory"}`}>
                  <span>
                    <span className="mr-2 inline-block h-2.5 w-2.5 rounded-full" style={{ background: c.color ?? "#D9CFBF" }} />
                    {c.name}
                  </span>
                  <span className="text-xs text-grey">{c._count.services}</span>
                </Link>
                <form action={deleteSimple.bind(null, "serviceCategory", c.id)}>
                  <button className="px-1 text-xs text-grey hover:text-danger" title="Elimina">
                    ×
                  </button>
                </form>
              </li>
            ))}
          </ul>
          <form action={saveSimple.bind(null, "serviceCategory", null)} className="mt-3 space-y-2">
            <input name="name" placeholder="Nuova categoria" required className="input py-1.5 text-sm" />
            <div className="flex gap-2">
              <input type="color" name="color" defaultValue="#D9CFBF" className="input h-9 w-14 p-1" />
              <select name="departmentId" className="input py-1.5 text-sm">
                <option value="">Reparto</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
              <button className="btn-outline py-1.5 text-xs">Aggiungi</button>
            </div>
          </form>
        </div>
        <div className="card p-5">
          <h3 className="mb-3 text-xl">Reparti</h3>
          <ul className="space-y-1 text-sm">
            {departments.map((d) => (
              <li key={d.id} className="flex items-center justify-between rounded-lg px-2 py-1 hover:bg-ivory">
                {d.name}
                <form action={deleteSimple.bind(null, "department", d.id)}>
                  <button className="text-xs text-grey hover:text-danger">×</button>
                </form>
              </li>
            ))}
          </ul>
          <form action={saveSimple.bind(null, "department", null)} className="mt-3 flex gap-2">
            <input name="name" placeholder="Nuovo reparto" required className="input py-1.5 text-sm" />
            <button className="btn-outline py-1.5 text-xs">Aggiungi</button>
          </form>
        </div>
      </aside>
    </div>
  );
}
