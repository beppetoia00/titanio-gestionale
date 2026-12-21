import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireSession } from "@/lib/auth";
import { saveTemplate, deleteTemplate } from "@/lib/actions/marketing";
import { Field } from "@/components/ClientForm";

export const dynamic = "force-dynamic";

export default async function Modelli({ searchParams }: { searchParams: Promise<{ edit?: string; nuovo?: string }> }) {
  const session = await requireSession();
  const admin = session.role === "ADMIN";
  const sp = await searchParams;
  const [templates, editing] = await Promise.all([
    prisma.messageTemplate.findMany({ orderBy: { name: "asc" }, include: { automations: true } }),
    sp.edit ? prisma.messageTemplate.findUnique({ where: { id: sp.edit } }) : null,
  ]);
  const showForm = admin && (!!sp.nuovo || !!editing);
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-grey">
          Variabili disponibili: {"{{nome}} {{cognome}} {{data}} {{ora}} {{operatore}} {{servizi}} {{salone}} {{punti}}"}
        </p>
        {admin && (
          <Link href="/marketing/modelli?nuovo=1" className="btn-primary">
            Nuovo modello
          </Link>
        )}
      </div>
      {showForm && (
        <form action={saveTemplate.bind(null, editing?.id ?? null)} className="card space-y-4 p-5">
          <h2 className="text-xl">{editing ? "Modifica modello" : "Nuovo modello"}</h2>
          <div className="grid gap-4 md:grid-cols-3">
            <Field label="Nome *">
              <input name="name" required defaultValue={editing?.name} className="input" />
            </Field>
            <Field label="Canale">
              <select name="channel" defaultValue={editing?.channel ?? "WHATSAPP"} className="input">
                <option value="WHATSAPP">WhatsApp</option>
                <option value="SMS">SMS</option>
                <option value="EMAIL">Email</option>
              </select>
            </Field>
            <Field label="Template approvato (Twilio Content SID HX… o nome template Meta)">
              <input name="metaTemplateName" defaultValue={editing?.metaTemplateName ?? ""} className="input" placeholder="es. HX1234… oppure promemoria_titanio" />
            </Field>
          </div>
          <Field label="Testo del messaggio *">
            <textarea name="body" required rows={5} defaultValue={editing?.body} className="input" />
          </Field>
          <div className="flex justify-end gap-2">
            <Link href="/marketing/modelli" className="btn-ghost">
              Annulla
            </Link>
            <button className="btn-primary">Salva modello</button>
          </div>
        </form>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        {templates.map((t) => (
          <div key={t.id} className="card p-5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-lg">{t.name}</h3>
                <p className="text-xs text-grey">
                  {t.channel}
                  {t.metaTemplateName ? ` · template approvato: ${t.metaTemplateName}` : ""}
                  {t.automations.length ? ` · usato da ${t.automations.length} automazion${t.automations.length > 1 ? "i" : "e"}` : ""}
                </p>
              </div>
              {admin && (
                <div className="flex gap-2 text-xs">
                  <Link href={`/marketing/modelli?edit=${t.id}`} className="text-gold-dark hover:underline">
                    Modifica
                  </Link>
                  <form action={deleteTemplate.bind(null, t.id)}>
                    <button className="text-danger hover:underline">Elimina</button>
                  </form>
                </div>
              )}
            </div>
            <div className="mt-3 whitespace-pre-wrap rounded-2xl rounded-tl-sm bg-[#e7f6e3] p-3 text-sm text-black">{t.body}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
