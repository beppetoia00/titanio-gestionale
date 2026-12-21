import { prisma } from "@/lib/db";
import { requireSession } from "@/lib/auth";
import { saveAutomation } from "@/lib/actions/marketing";
import { TRIGGER_LABEL } from "@/lib/marketing-labels";
import type { AutomationTrigger } from "@/generated/prisma/client";

export const dynamic = "force-dynamic";

export default async function Automazioni() {
  const session = await requireSession();
  const admin = session.role === "ADMIN";
  const [autos, templates, sent30] = await Promise.all([
    prisma.automation.findMany(),
    prisma.messageTemplate.findMany({ orderBy: { name: "asc" } }),
    prisma.messageLog.groupBy({ by: ["trigger"], where: { createdAt: { gte: new Date(Date.now() - 30 * 86400000) }, status: { in: ["INVIATO", "CONSEGNATO", "LETTO"] } }, _count: true }),
  ]);
  const triggers = Object.keys(TRIGGER_LABEL) as AutomationTrigger[];

  return (
    <div className="space-y-4">
      <p className="text-sm text-grey">
        I messaggi automatici partono su WhatsApp dal numero del salone. Ogni automazione usa un modello (con variabili come {"{{nome}}"} e {"{{ora}}"}) e si attiva solo per i clienti con numero di cellulare e consenso WhatsApp.
      </p>
      <div className="grid gap-4 lg:grid-cols-2">
        {triggers.map((t) => {
          const a = autos.find((x) => x.trigger === t);
          const meta = TRIGGER_LABEL[t];
          const n = sent30.find((s) => s.trigger === t)?._count ?? 0;
          const hours = Math.abs((a?.offsetMinutes ?? 0) / 60);
          return (
            <form key={t} action={saveAutomation.bind(null, t)} className={`card space-y-3 p-5 ${a?.active ? "ring-1 ring-gold" : ""}`}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-xl">{meta.title}</h2>
                  <p className="text-xs text-grey">{meta.desc}</p>
                </div>
                <span className={`badge ${a?.active ? "bg-ok/10 text-ok" : "bg-ivory text-grey"}`}>{a?.active ? "attiva" : "spenta"}</span>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="sm:col-span-2">
                  <span className="label">Modello messaggio</span>
                  <select name="templateId" defaultValue={a?.templateId ?? ""} className="input" disabled={!admin}>
                    <option value="">— scegli un modello —</option>
                    {templates.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </label>
                {meta.kind === "appointment" && (
                  <label>
                    <span className="label">Quando</span>
                    <div className="flex gap-1">
                      <input name="offsetHours" type="number" min={0} defaultValue={hours || (t === "PROMEMORIA_APPUNTAMENTO" ? 24 : 2)} className="input w-20" disabled={!admin} />
                      <select name="offsetSign" defaultValue={(a?.offsetMinutes ?? (t === "PROMEMORIA_APPUNTAMENTO" ? -1 : 1)) < 0 ? "-" : "+"} className="input" disabled={!admin}>
                        <option value="-">ore prima</option>
                        <option value="+">ore dopo</option>
                      </select>
                    </div>
                  </label>
                )}
                {meta.kind === "daily" && (
                  <label>
                    <span className="label">Ora di invio</span>
                    <input name="sendHour" type="number" min={8} max={21} defaultValue={a?.sendHour ?? 10} className="input" disabled={!admin} />
                  </label>
                )}
                {(t === "RECUPERO_ASSENTI" || t === "SCADENZA_ABBONAMENTO" || t === "PROMEMORIA_RITORNO") && (
                  <label>
                    <span className="label">{t === "SCADENZA_ABBONAMENTO" ? "Giorni prima della scadenza" : "Giorni di assenza"}</span>
                    <input name="daysThreshold" type="number" min={1} defaultValue={a?.daysThreshold ?? (t === "RECUPERO_ASSENTI" ? 60 : 7)} className="input" disabled={!admin} />
                  </label>
                )}
              </div>
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="active" defaultChecked={a?.active} disabled={!admin} /> Attiva
                </label>
                <div className="flex items-center gap-3">
                  <span className="text-xs text-grey">{n} inviati negli ultimi 30 giorni</span>
                  {admin && <button className="btn-primary py-1.5 text-xs">Salva</button>}
                </div>
              </div>
            </form>
          );
        })}
      </div>
    </div>
  );
}
