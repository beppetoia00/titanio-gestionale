# Titanio Gestionale

Gestionale per Titanio Parrucchieri (Roma): agenda, clienti, cassa, prodotti, spese, statistiche, marketing WhatsApp, integrazioni CRM e Google Calendar.
Sostituisce WeGest (i-salon) con tutti i dati storici migrati.

## Stack

- Next.js 16 (App Router, Turbopack) · React 19 · TypeScript · Tailwind 4
- Prisma 7 + PostgreSQL
- Autenticazione a cookie firmato (JWT), ruoli `ADMIN` e `STAFF`
- WhatsApp: Twilio (provider predefinito) o Meta Cloud API diretta, con modalità `log` per i test
- Cron Vercel ogni 10 minuti per i messaggi automatici (`/api/cron/messaggi`)

## Ruoli

| | Admin | Dipendente |
|---|---|---|
| Agenda, clienti, cassa, prodotti, marketing | ✔ | ✔ |
| Pagamenti in contanti (cassa, storico, scheda cliente, dashboard) | ✔ | nascosti ovunque |
| Spese, statistiche, corrispettivi, impostazioni | ✔ | ✘ |

## Avvio locale

```bash
cp .env.example .env        # compila DATABASE_URL e AUTH_SECRET
npm install
npx prisma migrate deploy
npx prisma generate
npx tsx prisma/seed.ts      # salone, utenti admin/staff, modelli WhatsApp
npm run dev
```

Accessi iniziali (cambiarli da Impostazioni → Operatori e accessi):

- admin@titanioparrucchieri.it / `Titanio2026!`
- staff@titanioparrucchieri.it / `Salone2026!`

## Migrazione dati da WeGest

I dati esportati da WeGest stanno in `migration-data/` (cartella **non versionata**, contiene dati personali dei clienti).

```bash
npx tsx scripts/import-wegest.ts              # tutto
npx tsx scripts/import-wegest.ts --only=base  # solo anagrafiche (servizi, prodotti, operatori…)
```

L'import è idempotente (usa `legacyId`): si può rilanciare senza duplicare.

## Deploy su Vercel

1. Collegare il repository GitHub al progetto Vercel.
2. Creare un database Postgres (Neon / Vercel Postgres / Supabase) e impostare `DATABASE_URL`.
3. Variabili d'ambiente (Settings → Environment Variables): vedi `.env.example`.
   - `AUTH_SECRET`: stringa casuale lunga
   - `CRON_SECRET`: stringa casuale (protegge il cron)
   - `APP_URL`: es. `https://gestionale.titanioparrucchieri.it`
   - WhatsApp (Twilio): `WHATSAPP_PROVIDER=twilio`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_WHATSAPP_FROM`
   - Google Calendar: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (redirect URI `APP_URL/api/google/callback`)
4. Build command: `prisma generate && prisma migrate deploy && next build` (già impostato in `package.json` come `vercel-build`).
5. Dopo il primo deploy eseguire una volta il seed e l'import dei dati puntando `DATABASE_URL` al database di produzione.

## Struttura

```
prisma/schema.prisma        modello dati completo
prisma/seed.ts              dati iniziali
scripts/import-wegest.ts    importatore WeGest → Postgres
src/lib/money.ts            regola "contanti invisibili allo staff"
src/lib/messaging/          WhatsApp + automazioni
src/lib/google-calendar.ts  sincronizzazione agenda ↔ Google Calendar
src/lib/crm.ts              webhook / HubSpot / Brevo / Mailchimp / Zoho / Sheets
src/app/(app)/...           pagine del gestionale
```
