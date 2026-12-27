import Link from "next/link";
import { prisma } from "@/lib/db";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { saveCrm, deleteCrm, testCrm, disconnectGoogle, saveGoogleCalendarId, syncAllToGoogle, purgeGoogleCalendar } from "@/lib/actions/impostazioni";
import { Field } from "@/components/ClientForm";
import type { CrmProvider } from "@/generated/prisma/client";

export const dynamic = "force-dynamic";

const PROVIDERS: Record<CrmProvider, { label: string; fields: { k: string; label: string; ph?: string; secret?: boolean }[]; help: string }> = {
  WEBHOOK: {
    label: "Webhook (Zapier, Make, n8n, CRM custom)",
    fields: [
      { k: "url", label: "URL webhook", ph: "https://hooks.zapier.com/..." },
      { k: "secret", label: "Secret (header X-Titanio-Secret)", secret: true },
    ],
    help: "Invia un JSON con cliente / appuntamento / vendita a ogni evento selezionato.",
  },
  HUBSPOT: { label: "HubSpot", fields: [{ k: "token", label: "Private app token", secret: true }], help: "Crea/aggiorna il contatto in HubSpot (email o telefono come chiave)." },
  BREVO: {
    label: "Brevo (ex Sendinblue)",
    fields: [
      { k: "apiKey", label: "API key", secret: true },
      { k: "listId", label: "ID lista", ph: "es. 3" },
    ],
    help: "Aggiunge il contatto alla lista con attributi NOME, COGNOME, SMS.",
  },
  MAILCHIMP: {
    label: "Mailchimp",
    fields: [
      { k: "apiKey", label: "API key", secret: true },
      { k: "dc", label: "Data center", ph: "es. us21" },
      { k: "audienceId", label: "Audience ID" },
    ],
    help: "Iscrive il contatto all'audience indicata.",
  },
  ZOHO: {
    label: "Zoho CRM",
    fields: [
      { k: "token", label: "Access token", secret: true },
      { k: "url", label: "API base", ph: "https://www.zohoapis.eu" },
    ],
    help: "Crea il Lead/Contatto in Zoho.",
  },
  GOOGLE_SHEETS: {
    label: "Google Sheets (via Apps Script)",
    fields: [{ k: "url", label: "URL Web App di Apps Script" }],
    help: "Aggiunge una riga al foglio per ogni evento (comodo come CRM leggero).",
  },
};
const EVENTS = [
  ["client.created", "Nuovo cliente"],
  ["client.updated", "Cliente modificato"],
  ["appointment.created", "Nuovo appuntamento"],
  ["appointment.updated", "Appuntamento modificato"],
  ["sale.completed", "Vendita completata"],
];

export const maxDuration = 60; // la pulizia del calendario Google lavora a blocchi

export default async function Integrazioni({ searchParams }: { searchParams: Promise<{ crm?: string; nuovoCrm?: string; google?: string; purged?: string; resta?: string }> }) {
  const sp = await searchParams;
  const [crms, google, editCrm, queued, errors] = await Promise.all([
    prisma.crmIntegration.findMany({ include: { logs: { orderBy: { createdAt: "desc" }, take: 3 } }, orderBy: { name: "asc" } }),
    prisma.googleCalendarConfig.findUnique({ where: { id: "default" } }),
    sp.crm ? prisma.crmIntegration.findUnique({ where: { id: sp.crm } }) : null,
    prisma.messageLog.count({ where: { status: "IN_CODA" } }),
    prisma.messageLog.count({ where: { status: "ERRORE" } }),
  ]);
  const provider = process.env.WHATSAPP_PROVIDER ?? "log";
  const waOk = provider === "meta" ? !!process.env.WHATSAPP_ACCESS_TOKEN && !!process.env.WHATSAPP_PHONE_NUMBER_ID : provider === "twilio" ? !!process.env.TWILIO_AUTH_TOKEN && !!process.env.TWILIO_WHATSAPP_FROM : false;
  const googleEnv = !!process.env.GOOGLE_CLIENT_ID && !!process.env.GOOGLE_CLIENT_SECRET;
  const cfg = (editCrm?.config ?? {}) as Record<string, string>;

  return (
    <div className="space-y-6">
      <div className="grid gap-5 lg:grid-cols-2">
        {/* WhatsApp */}
        <section className="card space-y-3 p-5">
          <div className="flex items-start justify-between">
            <h2 className="text-2xl">WhatsApp Business</h2>
            <span className={`badge ${waOk ? "bg-ok/10 text-ok" : provider === "log" ? "bg-warn/15 text-warn" : "bg-danger/10 text-danger"}`}>
              {waOk ? "collegato" : provider === "log" ? "modalità test" : "chiavi mancanti"}
            </span>
          </div>
          <p className="text-sm text-grey">
            Provider attivo: <b>{provider === "meta" ? "Meta WhatsApp Cloud API (ufficiale)" : provider === "twilio" ? "Twilio" : "log (nessun invio reale, i messaggi vengono solo registrati)"}</b>.
          </p>
          <div className="rounded-xl bg-ivory p-4 text-sm">
            <p className="font-medium">Per attivare gli invii reali con Twilio:</p>
            <ol className="mt-1 list-decimal space-y-1 pl-5 text-stone">
              <li>Su twilio.com crea l&apos;account, poi Messaging → Senders → WhatsApp senders → &quot;Create new sender&quot; e registra il numero del salone (serve un numero NON già collegato a un altro account WhatsApp Business: in alternativa acquista un numero Twilio).</li>
              <li>Completa il profilo Business (nome Titanio Parrucchieri, logo, indirizzo) e attendi l&apos;approvazione Meta tramite Twilio.</li>
              <li>Su Vercel imposta WHATSAPP_PROVIDER=twilio, TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN (Console → Account info) e TWILIO_WHATSAPP_FROM (il numero, es. +39333…), poi fai redeploy.</li>
              <li>Per i messaggi automatici fuori dalla finestra di 24 ore (promemoria, compleanni) crea i Content Template in Messaging → Content Template Builder, falli approvare e incolla il loro SID (HX…) nel campo &quot;Template approvato&quot; del modello corrispondente. Le variabili {"{{1}}"}, {"{{2}}"}… vengono riempite nell&apos;ordine in cui i segnaposto ({"{{nome}}"}, {"{{data}}"}, {"{{ora}}"}, {"{{servizi}}"}) compaiono nel testo del modello.</li>
            </ol>
            <p className="mt-2 text-xs text-grey">Alternativa diretta Meta Cloud API: WHATSAPP_PROVIDER=meta con WHATSAPP_PHONE_NUMBER_ID e WHATSAPP_ACCESS_TOKEN.</p>
          </div>
          <p className="text-xs text-grey">
            Coda attuale: {queued} in attesa · {errors} in errore ·{" "}
            <Link href="/messaggi" className="text-gold-dark hover:underline">
              apri lo storico
            </Link>
          </p>
        </section>

        {/* Google Calendar */}
        <section className="card space-y-3 p-5">
          <div className="flex items-start justify-between">
            <h2 className="text-2xl">Google Calendar</h2>
            <span className={`badge ${google?.active ? "bg-ok/10 text-ok" : "bg-ivory text-grey"}`}>{google?.active ? `collegato · ${google.accountEmail ?? ""}` : "non collegato"}</span>
          </div>
          <p className="text-sm text-grey">
            Ogni appuntamento creato, spostato o annullato viene sincronizzato sul calendario Google del salone (account titanioappia@gmail.com). Se la cliente ha un indirizzo email in scheda riceve l&apos;invito
            di Google Calendar (e l&apos;aggiornamento o l&apos;annullamento quando l&apos;appuntamento cambia).
          </p>
          {sp.google === "ok" && <p className="rounded-xl bg-ok/10 p-3 text-sm text-ok">Account Google collegato correttamente.</p>}
          {sp.purged && !sp.resta && (
            <p className="rounded-xl bg-ok/10 p-3 text-sm text-ok">
              Calendario svuotato: rimossi {sp.purged} eventi creati dal gestionale, senza inviare email. Account Google scollegato.
            </p>
          )}
          {sp.purged && sp.resta && (
            <p className="rounded-xl bg-gold/10 p-3 text-sm text-stone">
              Rimossi {sp.purged} eventi dal calendario Google. Ce ne sono ancora: premi di nuovo &quot;Svuota calendario e scollega&quot; finché non compare il messaggio verde.
            </p>
          )}
          {sp.google && sp.google !== "ok" && <p className="rounded-xl bg-danger/10 p-3 text-sm text-danger">Errore collegamento: {sp.google}</p>}
          {google?.lastError && <p className="text-xs text-danger">Ultimo errore: {google.lastError}</p>}
          {google?.lastSyncAt && <p className="text-xs text-grey">Ultima sincronizzazione: {google.lastSyncAt.toLocaleString("it-IT")}</p>}
          {!googleEnv && (
            <div className="rounded-xl bg-ivory p-4 text-sm">
              <p className="font-medium">Configurazione necessaria (una volta sola, con l&apos;account titanioappia@gmail.com):</p>
              <ol className="mt-1 list-decimal space-y-1 pl-5 text-stone">
                <li>Su console.cloud.google.com crea un progetto &quot;Titanio Gestionale&quot; e in &quot;API e servizi → Libreria&quot; abilita la <b>Google Calendar API</b>.</li>
                <li>In &quot;Schermata consenso OAuth&quot; scegli tipo <b>Esterno</b>, compila nome app ed email, poi in &quot;Pubblico&quot; premi <b>Pubblica app</b> (altrimenti il collegamento scade ogni 7 giorni).</li>
                <li>In &quot;Credenziali → Crea credenziali → ID client OAuth&quot; scegli <b>Applicazione web</b> e come URI di reindirizzamento inserisci: <code>{process.env.APP_URL ?? "https://TUO-DOMINIO"}/api/google/callback</code>.</li>
                <li>Imposta su Vercel GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET, fai redeploy, torna qui e premi &quot;Collega account Google&quot; accedendo con titanioappia@gmail.com (se Google avvisa &quot;app non verificata&quot;, premi Avanzate → Vai a Titanio Gestionale).</li>
              </ol>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {google?.active ? (
              <>
                <form action={syncAllToGoogle}>
                  <button className="btn-outline">Sincronizza appuntamenti futuri</button>
                </form>
                <form action={disconnectGoogle}>
                  <button className="btn-ghost text-danger">Scollega</button>
                </form>
                <form action={purgeGoogleCalendar}>
                  <ConfirmButton className="btn-outline border-danger/40 text-danger" message="Rimuovere dal calendario Google tutti gli eventi creati dal gestionale (passati e futuri) e scollegare l'account? Non verrà inviata nessuna email alle clienti.">
                    Svuota calendario e scollega
                  </ConfirmButton>
                </form>
              </>
            ) : (
              <a href="/api/google/connect" className={`btn-primary ${googleEnv ? "" : "pointer-events-none opacity-50"}`}>
                Collega account Google
              </a>
            )}
          </div>
          <form action={saveGoogleCalendarId} className="space-y-2">
            <div className="flex items-end gap-2">
              <Field label="ID calendario (primary = calendario principale)">
                <input name="calendarId" defaultValue={google?.calendarId ?? "primary"} className="input" />
              </Field>
              <button className="btn-outline">Salva</button>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="inviteClients" defaultChecked={google?.inviteClients ?? true} /> Invia l&apos;invito via email alla cliente (solo se ha un indirizzo email in scheda)
            </label>
          </form>
        </section>
      </div>

      {/* CRM */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-2xl">CRM e automazioni esterne</h2>
            <p className="text-xs text-grey">Collega un CRM o uno strumento di automazione: ogni evento selezionato viene inviato in tempo reale.</p>
          </div>
          <Link href="/impostazioni/integrazioni?nuovoCrm=1" className="btn-primary">
            Aggiungi integrazione
          </Link>
        </div>
        {(sp.nuovoCrm || editCrm) && (
          <form action={saveCrm.bind(null, editCrm?.id ?? null)} className="card space-y-4 p-5">
            <div className="grid gap-4 md:grid-cols-3">
              <Field label="Nome">
                <input name="name" defaultValue={editCrm?.name ?? ""} className="input" placeholder="es. HubSpot salone" />
              </Field>
              <Field label="Tipo">
                <select name="provider" defaultValue={editCrm?.provider ?? "WEBHOOK"} className="input">
                  {(Object.keys(PROVIDERS) as CrmProvider[]).map((p) => (
                    <option key={p} value={p}>
                      {PROVIDERS[p].label}
                    </option>
                  ))}
                </select>
              </Field>
              <label className="flex items-end gap-2 pb-2 text-sm">
                <input type="checkbox" name="active" defaultChecked={editCrm?.active} /> Attiva
              </label>
            </div>
            <div className="grid gap-4 md:grid-cols-3">
              {[
                { k: "url", label: "URL (webhook / API base / Apps Script)" },
                { k: "token", label: "Token / Access token", secret: true },
                { k: "apiKey", label: "API key", secret: true },
                { k: "secret", label: "Secret webhook", secret: true },
                { k: "listId", label: "ID lista (Brevo)" },
                { k: "audienceId", label: "Audience ID (Mailchimp)" },
                { k: "dc", label: "Data center (Mailchimp)" },
              ].map((f) => (
                <Field key={f.k} label={f.label}>
                  <input name={f.k} type={f.secret ? "password" : "text"} defaultValue={f.secret ? "" : cfg[f.k] ?? ""} placeholder={f.secret && cfg[f.k] ? "•••••••• (salvato)" : ""} className="input" autoComplete="off" />
                </Field>
              ))}
            </div>
            <div>
              <p className="label">Eventi da inviare</p>
              <div className="flex flex-wrap gap-4 text-sm">
                {EVENTS.map(([k, l]) => (
                  <label key={k} className="flex items-center gap-2">
                    <input type="checkbox" name="events" value={k} defaultChecked={editCrm ? editCrm.events.includes(k) : true} /> {l}
                  </label>
                ))}
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Link href="/impostazioni/integrazioni" className="btn-ghost">
                Annulla
              </Link>
              <button className="btn-primary">Salva integrazione</button>
            </div>
          </form>
        )}
        <div className="grid gap-4 md:grid-cols-2">
          {crms.map((c) => (
            <div key={c.id} className="card p-5">
              <div className="flex items-start justify-between">
                <div>
                  <h3 className="text-lg">{c.name}</h3>
                  <p className="text-xs text-grey">
                    {PROVIDERS[c.provider].label} · {c.events.length} eventi
                    {c.lastSyncAt ? ` · ultimo invio ${c.lastSyncAt.toLocaleString("it-IT")}` : ""}
                  </p>
                </div>
                <span className={`badge ${c.active ? "bg-ok/10 text-ok" : "bg-grey/10 text-grey"}`}>{c.active ? "attiva" : "spenta"}</span>
              </div>
              <p className="mt-2 text-xs text-stone">{PROVIDERS[c.provider].help}</p>
              <ul className="mt-2 space-y-1 text-xs">
                {c.logs.map((l) => (
                  <li key={l.id} className={l.ok ? "text-ok" : "text-danger"}>
                    {l.createdAt.toLocaleString("it-IT")} · {l.event} · {l.ok ? "ok" : "errore"} {l.response ? `· ${l.response.slice(0, 80)}` : ""}
                  </li>
                ))}
              </ul>
              <div className="mt-3 flex gap-3 text-xs">
                <Link href={`/impostazioni/integrazioni?crm=${c.id}`} className="text-gold-dark hover:underline">
                  Modifica
                </Link>
                <form action={testCrm.bind(null, c.id)}>
                  <button className="hover:underline">Invia test</button>
                </form>
                <form action={deleteCrm.bind(null, c.id)}>
                  <button className="text-danger hover:underline">Elimina</button>
                </form>
              </div>
            </div>
          ))}
          {crms.length === 0 && <p className="text-sm text-grey">Nessuna integrazione configurata.</p>}
        </div>
      </section>
    </div>
  );
}
