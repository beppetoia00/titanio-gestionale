import { NextResponse } from "next/server";
import { flushQueue, runDailyAutomations } from "@/lib/messaging/automations";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Cron Vercel (vedi vercel.json): ogni 10 minuti.
 * - accoda promemoria/compleanni/recuperi
 * - spedisce i messaggi in coda arrivati a scadenza
 */
export async function GET(req: Request) {
  const auth = req.headers.get("authorization");
  const secret = process.env.CRON_SECRET;
  if (secret && auth !== `Bearer ${secret}`) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const daily = await runDailyAutomations();
  const flushed = await flushQueue();
  return NextResponse.json({ ok: true, daily, flushed, at: new Date().toISOString() });
}
