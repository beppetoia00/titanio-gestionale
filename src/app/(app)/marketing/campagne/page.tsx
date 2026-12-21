import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { sendCampaign } from "@/lib/actions/marketing";
import { Field } from "@/components/ClientForm";

export const dynamic = "force-dynamic";

export default async function Campagne() {
  await requireAdmin();
  const since = (d: number) => new Date(Date.now() - d * 86400000);
  const base = { active: true, whatsappOptIn: true, mobile: { not: null }, privacyMarketing: true } as const;
  const [tags, templates, tot, in90, in180, act30, new30, recent] = await Promise.all([
    prisma.tag.findMany({ orderBy: { name: "asc" } }),
    prisma.messageTemplate.findMany({ orderBy: { name: "asc" } }),
    prisma.client.count({ where: base }),
    prisma.client.count({ where: { ...base, sales: { none: { date: { gte: since(90) } } } } }),
    prisma.client.count({ where: { ...base, sales: { none: { date: { gte: since(180) } } } } }),
    prisma.client.count({ where: { ...base, sales: { some: { date: { gte: since(30) } } } } }),
    prisma.client.count({ where: { ...base, registeredAt: { gte: since(30) } } }),
    prisma.messageLog.groupBy({ by: ["relatedEntity", "status"], where: { relatedEntity: { startsWith: "campaign:" } }, _count: true }),
  ]);
  const campaigns = new Map<string, Record<string, number>>();
  for (const r of recent) {
    const k = r.relatedEntity!;
    campaigns.set(k, { ...(campaigns.get(k) ?? {}), [r.status]: r._count });
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
      <form action={sendCampaign} className="card space-y-4 p-5">
        <h2 className="text-2xl">Nuova campagna WhatsApp</h2>
        <p className="text-sm text-grey">Il messaggio viene accodato per ogni cliente del segmento che ha cellulare, consenso marketing e WhatsApp attivo. L'invio avviene in automatico dal numero del salone.</p>
        <div className="grid gap-4 md:grid-cols-3">
          <Field label="Segmento">
            <select name="segment" className="input">
              <option value="tutti">Tutti i clienti ({tot})</option>
              <option value="attivi30">Attivi negli ultimi 30 giorni ({act30})</option>
              <option value="inattivi90">Non vengono da 90+ giorni ({in90})</option>
              <option value="inattivi180">Non vengono da 180+ giorni ({in180})</option>
              <option value="nuovi30">Nuovi clienti degli ultimi 30 giorni ({new30})</option>
              <option value="compleanno_mese">Compleanno questo mese</option>
            </select>
          </Field>
          <Field label="Etichetta (opzionale)">
            <select name="tagId" className="input">
              <option value="">Qualsiasi</option>
              {tags.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Programma per (vuoto = subito)">
            <input type="datetime-local" name="when" className="input" />
          </Field>
        </div>
        <Field label="Messaggio">
          <textarea name="body" rows={6} required className="input" placeholder={templates[0]?.body ?? "Ciao {{nome}}, ..."} />
        </Field>
        {templates.length > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer text-gold-dark">Copia da un modello</summary>
            <ul className="mt-2 space-y-2">
              {templates.map((t) => (
                <li key={t.id} className="rounded-xl bg-ivory p-3">
                  <b>{t.name}</b>
                  <p className="whitespace-pre-wrap text-grey">{t.body}</p>
                </li>
              ))}
            </ul>
          </details>
        )}
        <div className="flex justify-end">
          <button className="btn-primary">Accoda campagna</button>
        </div>
      </form>
      <aside className="card p-5">
        <h2 className="mb-3 text-xl">Campagne recenti</h2>
        <ul className="space-y-3 text-sm">
          {[...campaigns.entries()]
            .sort((a, b) => (a[0] < b[0] ? 1 : -1))
            .slice(0, 15)
            .map(([k, st]) => (
              <li key={k} className="rounded-xl bg-ivory p-3">
                <p className="font-medium">{new Date(Number(k.split(":")[1])).toLocaleString("it-IT")}</p>
                <p className="text-xs text-grey">
                  {Object.entries(st)
                    .map(([s, n]) => `${n} ${s.toLowerCase().replace("_", " ")}`)
                    .join(" · ")}
                </p>
              </li>
            ))}
          {campaigns.size === 0 && <li className="text-grey">Nessuna campagna inviata.</li>}
        </ul>
      </aside>
    </div>
  );
}
