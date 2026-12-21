import type { Client, Operator, AcquisitionSource } from "@/generated/prisma/client";

type Props = {
  action: (formData: FormData) => Promise<void>;
  client?: Client | null;
  operators: Operator[];
  sources: AcquisitionSource[];
  error?: string;
  submitLabel: string;
  /** false per lo staff che modifica un cliente esistente: i recapiti restano riservati */
  canEditContacts?: boolean;
  isAdmin?: boolean;
};

export function ClientForm({ action, client, operators, sources, error, submitLabel, canEditContacts = true, isAdmin = false }: Props) {
  const c = client;
  const d = (v?: Date | null) => (v ? v.toISOString().slice(0, 10) : "");
  return (
    <form action={action} className="space-y-6">
      {error && <p className="rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">{error}</p>}

      <section className="card p-5">
        <h2 className="mb-4 text-xl">Dati anagrafici</h2>
        <div className="grid gap-4 md:grid-cols-3">
          <Field label="Cognome *">
            <input name="lastName" required defaultValue={c?.lastName} className="input" />
          </Field>
          <Field label="Nome *">
            <input name="firstName" required defaultValue={c?.firstName} className="input" />
          </Field>
          <Field label="Sesso">
            <select name="gender" defaultValue={c?.gender ?? ""} className="input">
              <option value="">—</option>
              <option value="F">Femmina</option>
              <option value="M">Maschio</option>
              <option value="ALTRO">Altro</option>
            </select>
          </Field>
          <Field label="Data di nascita">
            <input type="date" name="birthDate" defaultValue={d(c?.birthDate)} className="input" />
          </Field>
          {canEditContacts ? (
            <>
              <Field label="Cellulare (WhatsApp)">
                <input name="mobile" defaultValue={c?.mobile ?? ""} placeholder="3331234567" className="input" />
              </Field>
              <Field label="Telefono">
                <input name="phone" defaultValue={c?.phone ?? ""} className="input" />
              </Field>
            </>
          ) : (
            <Field label="Recapiti">
              <p className="input bg-ivory/60 text-grey">Riservati all&apos;amministratore</p>
            </Field>
          )}
          <Field label="Email">
            <input type="email" name="email" defaultValue={c?.email ?? ""} className="input" />
          </Field>
          <Field label="Fidelity card">
            <input name="fidelityCard" defaultValue={c?.fidelityCard ?? ""} className="input" />
          </Field>
          <Field label="Come ci ha conosciuto">
            <select name="sourceId" defaultValue={c?.sourceId ?? ""} className="input">
              <option value="">—</option>
              {sources.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Indirizzo">
            <input name="address" defaultValue={c?.address ?? ""} className="input" />
          </Field>
          <Field label="Città">
            <input name="city" defaultValue={c?.city ?? ""} className="input" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Prov.">
              <input name="province" defaultValue={c?.province ?? ""} className="input" />
            </Field>
            <Field label="CAP">
              <input name="cap" defaultValue={c?.cap ?? ""} className="input" />
            </Field>
          </div>
          <Field label="Operatore preferito">
            <select name="preferredOperatorId" defaultValue={c?.preferredOperatorId ?? ""} className="input">
              <option value="">—</option>
              {operators.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="mt-4">
          <Field label="Note personali">
            <textarea name="notes" rows={2} defaultValue={c?.notes ?? ""} className="input" />
          </Field>
          <label className="mt-2 flex items-center gap-2 text-sm">
            <input type="checkbox" name="showNoteInCassa" value="true" defaultChecked={c?.showNoteInCassa} /> Mostra la
            nota in cassa e in agenda
          </label>
          {isAdmin && (
            <label className="mt-2 flex items-center gap-2 rounded-xl border border-danger/30 bg-danger/5 px-3 py-2 text-sm">
              <input type="checkbox" name="blacklist" value="true" defaultChecked={c?.blacklist} />
              <span>
                <b className="text-danger">Blacklist</b> · solo tu la vedi: in agenda le sue prenotazioni diventano nere con la scritta rossa BLACKLIST
              </span>
            </label>
          )}
        </div>
      </section>

      <section className="card p-5">
        <h2 className="mb-4 text-xl">Privacy e consensi</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Check name="privacyAccepted" checked={c?.privacyAccepted} label="Consenso al trattamento dei dati personali" />
          <Check name="privacyMarketing" checked={c?.privacyMarketing} label="Marketing (promozioni, novità)" />
          <Check name="privacyProfiling" checked={c?.privacyProfiling} label="Profilazione" />
          <Check name="privacyHealth" checked={c?.privacyHealth} label="Dati sulla salute (allergie, cute)" />
          <Check name="whatsappOptIn" checked={c ? c.whatsappOptIn : true} label="Riceve promemoria WhatsApp" />
        </div>
      </section>

      <section className="card p-5">
        <h2 className="mb-4 text-xl">Fatturazione (opzionale)</h2>
        <div className="grid gap-4 md:grid-cols-3">
          <Field label="Ragione sociale">
            <input name="companyName" defaultValue={c?.companyName ?? ""} className="input" />
          </Field>
          <Field label="Partita IVA">
            <input name="vat" defaultValue={c?.vat ?? ""} className="input" />
          </Field>
          <Field label="Codice fiscale">
            <input name="fiscalCode" defaultValue={c?.fiscalCode ?? ""} className="input" />
          </Field>
          <Field label="PEC">
            <input name="pec" defaultValue={c?.pec ?? ""} className="input" />
          </Field>
          <Field label="Codice destinatario (SDI)">
            <input name="sdiCode" defaultValue={c?.sdiCode ?? ""} className="input" />
          </Field>
        </div>
      </section>

      <div className="flex justify-end gap-3">
        <button className="btn-primary">{submitLabel}</button>
      </div>
    </form>
  );
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
    </label>
  );
}

function Check({ name, checked, label }: { name: string; checked?: boolean; label: string }) {
  return (
    <label className="flex items-center gap-2 rounded-xl border border-ivory px-3 py-2 text-sm">
      <input type="checkbox" name={name} value="true" defaultChecked={checked} /> {label}
    </label>
  );
}
