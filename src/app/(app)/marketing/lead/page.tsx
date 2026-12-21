import { format } from "date-fns";
import { prisma } from "@/lib/db";
import { requireSession } from "@/lib/auth";
import { saveLead, convertLead } from "@/lib/actions/marketing";
import { waLink } from "@/lib/messaging/whatsapp";

export const dynamic = "force-dynamic";

const STATUS = ["nuovo", "contattato", "convertito", "perso"];

export default async function Lead() {
  await requireSession();
  const leads = await prisma.lead.findMany({ orderBy: { createdAt: "desc" } });
  return (
    <div className="grid gap-5 lg:grid-cols-[320px_1fr]">
      <form action={saveLead.bind(null, null)} className="card space-y-3 p-5">
        <h2 className="text-xl">Nuovo contatto</h2>
        <p className="text-xs text-grey">Richieste da Instagram, sito, telefono o CRM collegati. Convertilo in cliente quando prenota.</p>
        <input name="name" required placeholder="Nome e cognome" className="input" />
        <input name="phone" placeholder="Cellulare" className="input" />
        <input name="email" placeholder="Email" className="input" />
        <select name="source" className="input">
          <option value="">Fonte</option>
          {["Instagram", "Facebook", "Google", "Sito web", "Passaparola", "WhatsApp", "Telefono", "Altro"].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <textarea name="notes" rows={3} placeholder="Note" className="input" />
        <button className="btn-primary w-full">Salva contatto</button>
      </form>
      <div className="card overflow-hidden">
        <table className="table">
          <thead>
            <tr>
              <th>Data</th>
              <th>Contatto</th>
              <th>Fonte</th>
              <th>Stato</th>
              <th>Note</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {leads.map((l) => (
              <tr key={l.id}>
                <td className="whitespace-nowrap">{format(l.createdAt, "d/MM/yy")}</td>
                <td>
                  <p className="font-medium">{l.name}</p>
                  <p className="text-xs text-grey">
                    {l.phone && (
                      <a href={waLink(l.phone)} target="_blank" className="text-ok hover:underline">
                        {l.phone}
                      </a>
                    )}
                    {l.phone && l.email ? " · " : ""}
                    {l.email}
                  </p>
                </td>
                <td>{l.source}</td>
                <td>
                  <form action={saveLead.bind(null, l.id)} className="flex items-center gap-1">
                    <input type="hidden" name="name" value={l.name} />
                    <input type="hidden" name="phone" value={l.phone ?? ""} />
                    <input type="hidden" name="email" value={l.email ?? ""} />
                    <input type="hidden" name="source" value={l.source ?? ""} />
                    <input type="hidden" name="notes" value={l.notes ?? ""} />
                    <select name="status" defaultValue={l.status} className="input w-32 py-1 text-xs">
                      {STATUS.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                    <button className="btn-outline py-1 text-xs">OK</button>
                  </form>
                </td>
                <td className="max-w-xs truncate text-grey">{l.notes}</td>
                <td className="text-right">
                  {l.status !== "convertito" && (
                    <form action={convertLead.bind(null, l.id)}>
                      <button className="text-xs text-gold-dark hover:underline">Crea cliente</button>
                    </form>
                  )}
                </td>
              </tr>
            ))}
            {leads.length === 0 && (
              <tr>
                <td colSpan={6} className="py-12 text-center text-grey">
                  Nessun contatto. I lead arrivano anche dai CRM collegati in Impostazioni.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
