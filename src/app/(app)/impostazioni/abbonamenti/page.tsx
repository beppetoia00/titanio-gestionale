import Link from "next/link";
import { format } from "date-fns";
import { prisma } from "@/lib/db";
import { eur, num } from "@/lib/money";
import { savePlan, saveVoucher } from "@/lib/actions/impostazioni";
import { Field } from "@/components/ClientForm";

export const dynamic = "force-dynamic";

export default async function Abbonamenti({ searchParams }: { searchParams: Promise<{ plan?: string; nuovoPlan?: string; voucher?: string; nuovoVoucher?: string }> }) {
  const sp = await searchParams;
  const [plans, vouchers, services, editPlan, editVoucher] = await Promise.all([
    prisma.subscriptionPlan.findMany({ include: { services: { include: { service: true } }, _count: { select: { assigned: true } } }, orderBy: { name: "asc" } }),
    prisma.voucher.findMany({ include: { _count: { select: { assignments: true } } }, orderBy: { title: "asc" } }),
    prisma.service.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    sp.plan ? prisma.subscriptionPlan.findUnique({ where: { id: sp.plan }, include: { services: true } }) : null,
    sp.voucher ? prisma.voucher.findUnique({ where: { id: sp.voucher } }) : null,
  ]);
  const planSvc = new Map((editPlan?.services ?? []).map((s) => [s.serviceId, s.quantity]));

  return (
    <div className="space-y-6">
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-2xl">Abbonamenti e pacchetti</h2>
          <Link href="/impostazioni/abbonamenti?nuovoPlan=1" className="btn-primary">
            Nuovo abbonamento
          </Link>
        </div>
        {(sp.nuovoPlan || editPlan) && (
          <form action={savePlan.bind(null, editPlan?.id ?? null)} className="card space-y-4 p-5">
            <div className="grid gap-4 md:grid-cols-4">
              <Field label="Nome *">
                <input name="name" required defaultValue={editPlan?.name} className="input" />
              </Field>
              <Field label="Prezzo €">
                <input name="price" defaultValue={editPlan ? num(editPlan.price) : ""} className="input" />
              </Field>
              <Field label="Valore (credito) €">
                <input name="value" defaultValue={editPlan?.value ? num(editPlan.value) : ""} className="input" placeholder="per carte prepagate" />
              </Field>
              <Field label="Durata (giorni)">
                <input type="number" name="durationDays" defaultValue={editPlan?.durationDays ?? ""} className="input" />
              </Field>
            </div>
            <div>
              <p className="label">Servizi inclusi (quantità)</p>
              <div className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
                {services.map((s) => (
                  <label key={s.id} className="flex items-center gap-2 rounded-lg px-2 py-1 text-sm hover:bg-ivory">
                    <input type="checkbox" name="serviceIds" value={s.id} defaultChecked={planSvc.has(s.id)} />
                    <span className="flex-1 truncate">{s.name}</span>
                    <input name={`qty_${s.id}`} type="number" min={1} defaultValue={planSvc.get(s.id) ?? 1} className="input w-16 py-0.5 text-xs" />
                  </label>
                ))}
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Link href="/impostazioni/abbonamenti" className="btn-ghost">
                Annulla
              </Link>
              <button className="btn-primary">Salva abbonamento</button>
            </div>
          </form>
        )}
        <div className="grid gap-4 md:grid-cols-3">
          {plans.map((p) => (
            <div key={p.id} className="card p-5">
              <div className="flex items-start justify-between">
                <h3 className="text-lg">{p.name}</h3>
                <Link href={`/impostazioni/abbonamenti?plan=${p.id}`} className="text-xs text-gold-dark hover:underline">
                  Modifica
                </Link>
              </div>
              <p className="font-display text-2xl">{eur(p.price)}</p>
              <p className="text-xs text-grey">
                {p.durationDays ? `${p.durationDays} giorni · ` : ""}
                {p._count.assigned} assegnati
              </p>
              <ul className="mt-2 text-sm text-stone">
                {p.services.map((s) => (
                  <li key={s.id}>
                    {s.quantity}× {s.service.name}
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {plans.length === 0 && <p className="text-sm text-grey">Nessun abbonamento configurato.</p>}
        </div>
      </section>

      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-2xl">Voucher e buoni</h2>
          <Link href="/impostazioni/abbonamenti?nuovoVoucher=1" className="btn-primary">
            Nuovo voucher
          </Link>
        </div>
        {(sp.nuovoVoucher || editVoucher) && (
          <form action={saveVoucher.bind(null, editVoucher?.id ?? null)} className="card space-y-4 p-5">
            <div className="grid gap-4 md:grid-cols-4">
              <div className="md:col-span-2">
                <Field label="Titolo *">
                  <input name="title" required defaultValue={editVoucher?.title} className="input" />
                </Field>
              </div>
              <Field label="Testo pulsante">
                <input name="buttonText" defaultValue={editVoucher?.buttonText ?? "Prenota ora"} className="input" />
              </Field>
              <Field label="Durata (giorni dall'assegnazione)">
                <input type="number" name="durationDays" defaultValue={editVoucher?.durationDays ?? 30} className="input" />
              </Field>
              <div className="md:col-span-2">
                <Field label="Testo">
                  <textarea name="text" rows={3} defaultValue={editVoucher?.text ?? ""} className="input" />
                </Field>
              </div>
              <Field label="Valido dal">
                <input type="date" name="validFrom" defaultValue={editVoucher?.validFrom ? format(editVoucher.validFrom, "yyyy-MM-dd") : ""} className="input" />
              </Field>
              <Field label="Valido al">
                <input type="date" name="validTo" defaultValue={editVoucher?.validTo ? format(editVoucher.validTo, "yyyy-MM-dd") : ""} className="input" />
              </Field>
            </div>
            <div className="flex justify-end gap-2">
              <Link href="/impostazioni/abbonamenti" className="btn-ghost">
                Annulla
              </Link>
              <button className="btn-primary">Salva voucher</button>
            </div>
          </form>
        )}
        <div className="card overflow-hidden">
          <table className="table">
            <thead>
              <tr>
                <th>Voucher</th>
                <th>Validità</th>
                <th className="text-right">Assegnati</th>
                <th>Stato</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {vouchers.map((v) => (
                <tr key={v.id}>
                  <td>
                    <p className="font-medium">{v.title}</p>
                    <p className="text-xs text-grey">{v.text}</p>
                  </td>
                  <td className="text-xs">
                    {v.validFrom ? format(v.validFrom, "d/MM/yy") : "—"} → {v.validTo ? format(v.validTo, "d/MM/yy") : "—"}
                    {v.durationDays ? ` · ${v.durationDays} gg` : ""}
                  </td>
                  <td className="text-right">{v._count.assignments}</td>
                  <td>
                    <span className={`badge ${v.active ? "bg-ok/10 text-ok" : "bg-grey/10 text-grey"}`}>{v.active ? "attivo" : "disattivo"}</span>
                  </td>
                  <td className="text-right">
                    <Link href={`/impostazioni/abbonamenti?voucher=${v.id}`} className="text-xs text-gold-dark hover:underline">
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
