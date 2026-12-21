import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { runSeed } from "@/lib/seed";
import { counts, fixAgendaTempi, importAgenda, importBase, importClienti, importProdotti, importVendite, lookups, type BaseFiles } from "@/lib/import/wegest";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Endpoint di servizio per la migrazione iniziale dei dati (WeGest → Titanio).
 * Accessibile all'admin loggato (usato da Impostazioni → Migrazione) o con IMPORT_SECRET/CRON_SECRET via Authorization: Bearer …. I dati arrivano a blocchi nel body:
 *  { kind: "seed" }
 *  { kind: "base", files: BaseFiles }
 *  { kind: "prodotti", files: { prodotti, prodotti_dettaglio } }   ← solo prodotti e listini (costo / prezzo di vendita)
 *  { kind: "clienti", elenco: [...], dettagli: { [legacyId]: dettaglio } }
 *  { kind: "vendite", dettagli: { [legacyId]: dettaglio } }
 *  { kind: "agenda", giorni: { "YYYY-MM-DD": raw } }
 *  { kind: "agenda-tempi", giorni: { "YYYY-MM-DD": raw } }   ← ricalcola lavoro/posa dei servizi già importati
 *  { kind: "counts" }
 * Idempotente: può essere rieseguito senza duplicare.
 */
export async function POST(req: Request) {
  // Accesso: amministratore loggato (pagina Impostazioni → Migrazione) oppure segreto di servizio
  const secret = process.env.IMPORT_SECRET || process.env.CRON_SECRET;
  const bySecret = !!secret && req.headers.get("authorization") === `Bearer ${secret}`;
  const session = bySecret ? null : await getSession();
  if (!bySecret && session?.role !== "ADMIN") return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = await req.json();
  const t0 = Date.now();
  try {
    switch (body.kind) {
      case "seed":
        return NextResponse.json({ ok: true, seed: await runSeed(prisma), ms: Date.now() - t0 });
      case "base":
        return NextResponse.json({ ok: true, stats: await importBase(prisma, body.files as BaseFiles), ms: Date.now() - t0 });
      case "prodotti":
        return NextResponse.json({ ok: true, stats: await importProdotti(prisma, body.files as BaseFiles), ms: Date.now() - t0 });
      case "clienti": {
        const L = await lookups(prisma);
        return NextResponse.json({ ok: true, stats: await importClienti(prisma, L, body.elenco ?? [], body.dettagli ?? {}), ms: Date.now() - t0 });
      }
      case "vendite": {
        const L = await lookups(prisma);
        return NextResponse.json({ ok: true, stats: await importVendite(prisma, L, body.dettagli ?? {}), ms: Date.now() - t0 });
      }
      case "agenda": {
        const L = await lookups(prisma);
        return NextResponse.json({ ok: true, stats: await importAgenda(prisma, L, body.giorni ?? {}), ms: Date.now() - t0 });
      }
      case "agenda-tempi": {
        const L = await lookups(prisma);
        return NextResponse.json({ ok: true, stats: await fixAgendaTempi(prisma, L, body.giorni ?? {}), ms: Date.now() - t0 });
      }
      case "counts":
        return NextResponse.json({ ok: true, counts: await counts(prisma), ms: Date.now() - t0 });
      default:
        return NextResponse.json({ error: "kind sconosciuto" }, { status: 400 });
    }
  } catch (e) {
    console.error("import", body.kind, e);
    return NextResponse.json({ error: String((e as Error).message ?? e) }, { status: 500 });
  }
}
