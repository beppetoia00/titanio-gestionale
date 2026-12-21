import { prisma } from "@/lib/db";
import { saveSalon } from "@/lib/actions/impostazioni";
import { Field } from "@/components/ClientForm";

export const dynamic = "force-dynamic";

const DAYS: [string, string][] = [
  ["lunedi", "Lunedì"],
  ["martedi", "Martedì"],
  ["mercoledi", "Mercoledì"],
  ["giovedi", "Giovedì"],
  ["venerdi", "Venerdì"],
  ["sabato", "Sabato"],
  ["domenica", "Domenica"],
];

type Hours = Record<string, { stato: string; f1?: { inizio: string; fine: string }; f2?: { inizio: string; fine: string } }>;

export default async function Salone() {
  const salon = await prisma.salon.findUnique({ where: { id: "default" } });
  const h = (salon?.openingHours ?? {}) as Hours;
  return (
    <form action={saveSalon} className="grid gap-5 lg:grid-cols-[1fr_420px]">
      <section className="card space-y-4 p-5">
        <h2 className="text-2xl">Dati del salone</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="md:col-span-2">
            <Field label="Nome">
              <input name="name" defaultValue={salon?.name ?? "Titanio Parrucchieri"} className="input" />
            </Field>
          </div>
          <Field label="Indirizzo">
            <input name="address" defaultValue={salon?.address ?? ""} className="input" />
          </Field>
          <Field label="Città">
            <input name="city" defaultValue={salon?.city ?? "Roma"} className="input" />
          </Field>
          <Field label="Provincia">
            <input name="province" defaultValue={salon?.province ?? "RM"} className="input" />
          </Field>
          <Field label="CAP">
            <input name="cap" defaultValue={salon?.cap ?? ""} className="input" />
          </Field>
          <Field label="Telefono">
            <input name="phone" defaultValue={salon?.phone ?? ""} className="input" />
          </Field>
          <Field label="Cellulare / WhatsApp">
            <input name="mobile" defaultValue={salon?.mobile ?? ""} className="input" />
          </Field>
          <Field label="Email">
            <input name="email" defaultValue={salon?.email ?? ""} className="input" />
          </Field>
          <Field label="Partita IVA">
            <input name="vat" defaultValue={salon?.vat ?? ""} className="input" />
          </Field>
          <Field label="Codice fiscale">
            <input name="fiscalCode" defaultValue={salon?.fiscalCode ?? ""} className="input" />
          </Field>
          <Field label="Sito web">
            <input name="website" defaultValue={salon?.website ?? "https://titanioparrucchieri.it"} className="input" />
          </Field>
          <Field label="Instagram">
            <input name="instagram" defaultValue={salon?.instagram ?? "titanioparrucchieri"} className="input" />
          </Field>
          <Field label="Passo agenda (minuti)">
            <select name="agendaStepMin" defaultValue={salon?.agendaStepMin ?? 15} className="input">
              {[5, 10, 15, 20, 30].map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </Field>
        </div>
      </section>
      <section className="card space-y-3 p-5">
        <h2 className="text-2xl">Orari di apertura</h2>
        <p className="text-xs text-grey">La seconda fascia è facoltativa (es. pausa pranzo).</p>
        {DAYS.map(([k, label]) => {
          const d = h[k];
          const open = d?.stato === "aperto";
          return (
            <div key={k} className="grid grid-cols-[90px_1fr] items-center gap-2 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" name={`${k}_open`} defaultChecked={open} /> {label}
              </label>
              <div className="flex flex-wrap items-center gap-1">
                <input type="time" name={`${k}_f1i`} defaultValue={d?.f1?.inizio ?? "10:00"} className="input w-24 py-1" />
                <span>–</span>
                <input type="time" name={`${k}_f1f`} defaultValue={d?.f1?.fine ?? "20:00"} className="input w-24 py-1" />
                <span className="px-1 text-grey">·</span>
                <input type="time" name={`${k}_f2i`} defaultValue={d?.f2?.inizio ?? ""} className="input w-24 py-1" />
                <span>–</span>
                <input type="time" name={`${k}_f2f`} defaultValue={d?.f2?.fine ?? ""} className="input w-24 py-1" />
              </div>
            </div>
          );
        })}
        <div className="pt-3">
          <button className="btn-primary w-full">Salva impostazioni</button>
        </div>
      </section>
    </form>
  );
}
