/**
 * Import dati WeGest (i-salon) → gestionale Titanio (esecuzione locale).
 * Legge i JSON privati in ./migration-data (NON versionati) e popola il DATABASE_URL corrente via Prisma.
 * Idempotente: usa legacyId per non duplicare. Eseguire con:  npx tsx scripts/import-wegest.ts [--only=base,clienti,vendite,agenda]
 * La logica è in src/lib/import/wegest.ts (condivisa con /api/admin/import per la migrazione su Vercel).
 */
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { counts, importAgenda, importBase, importClienti, importVendite, lookups, type BaseFiles, type Json, type Stats } from "../src/lib/import/wegest";

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
const DIR = path.resolve(process.cwd(), "migration-data");
const only = (process.argv.find((a) => a.startsWith("--only=")) ?? "").replace("--only=", "").split(",").filter(Boolean);
const run = (k: string) => only.length === 0 || only.includes(k);

const J = <T = Json>(f: string): T | null => {
  const p = path.join(DIR, f);
  return fs.existsSync(p) ? (JSON.parse(fs.readFileSync(p, "utf8")) as T) : null;
};
const listJson = (sub: string) => (fs.existsSync(path.join(DIR, sub)) ? fs.readdirSync(path.join(DIR, sub)).filter((f) => f.endsWith(".json")).sort() : []);

/** Tutti i file di base, con la mappa dei dettagli prodotto */
export function readBaseFiles(): BaseFiles {
  const keys = ["agenda_impostazioni", "reparti", "servizi_categorie", "servizi", "prodotti_categorie", "fornitori", "fonti", "professioni", "etichette", "spese_aree", "spese_voci", "spese", "prodotti"] as const;
  const F: BaseFiles = {};
  for (const k of keys) F[k] = J(`${k}.json`) ?? undefined;
  F.prodotti_dettaglio = Object.fromEntries(listJson("prodotti_dettaglio").map((f) => [f.replace(".json", ""), J(`prodotti_dettaglio/${f}`)]));
  return F;
}
export const readClientiElenco = (): Json[] => J<Json[]>("clienti_elenco.json") ?? [];
export const readClienteDettaglio = (id: string) => J(`clienti/${id}.json`);
export const readAgendaDays = () => listJson("agenda").map((f) => f.replace(".json", ""));
export const readAgendaDay = (day: string) => J(`agenda/${day}.json`);

async function main() {
  console.log("Import WeGest →", DIR, only.length ? `(solo: ${only.join(",")})` : "");
  const stats: Stats = {};
  if (run("base")) await importBase(prisma, readBaseFiles(), stats);
  const L = await lookups(prisma);
  const elenco = readClientiElenco();
  const chunk = <T,>(arr: T[], n: number) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));
  if (run("clienti")) {
    for (const part of chunk(elenco, 200)) {
      const dettagli = Object.fromEntries(part.map((e) => [String(e.ID), readClienteDettaglio(String(e.ID))]).filter(([, v]) => v));
      await importClienti(prisma, L, part, dettagli, stats);
      console.log("clienti", stats.clienti ?? 0, "/", elenco.length);
    }
  }
  if (run("vendite")) {
    for (const part of chunk(elenco, 200)) {
      const dettagli = Object.fromEntries(part.map((e) => [String(e.ID), readClienteDettaglio(String(e.ID))]).filter(([, v]) => v));
      await importVendite(prisma, L, dettagli, stats);
      console.log("vendite", stats.vendite ?? 0);
    }
  }
  if (run("agenda")) {
    for (const days of chunk(readAgendaDays(), 60)) {
      await importAgenda(prisma, L, Object.fromEntries(days.map((d) => [d, readAgendaDay(d)])), stats);
      console.log("appuntamenti", stats.appuntamenti ?? 0, "fino a", days[days.length - 1]);
    }
  }
  console.table(stats);
  console.table(await counts(prisma));
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
