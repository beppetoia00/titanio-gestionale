"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

type Bundle = {
  formato: string;
  base: Record<string, unknown>;
  clienti: { elenco: { ID: string | number }[]; dettagli: Record<string, unknown> };
  agenda: Record<string, unknown>;
};

const chunk = <T,>(arr: T[], n: number) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));

/** Carica il pacchetto dati WeGest e lo invia a blocchi all'endpoint di import */
export function MigrationUploader() {
  const router = useRouter();
  const [log, setLog] = useState<string[]>([]);
  const [progress, setProgress] = useState(0);
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(false);
  const stop = useRef(false);
  const say = (m: string) => setLog((l) => [...l.slice(-200), m]);

  async function post(body: unknown, tries = 3): Promise<Record<string, unknown>> {
    for (let t = 1; t <= tries; t++) {
      try {
        const r = await fetch("/api/admin/import", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error ?? r.status);
        return j;
      } catch (e) {
        say(`  tentativo ${t} fallito: ${(e as Error).message}`);
        if (t === tries) throw e;
        await new Promise((res) => setTimeout(res, 2500 * t));
      }
    }
    throw new Error("impossibile");
  }

  async function run(file: File) {
    setRunning(true);
    setDone(false);
    stop.current = false;
    setLog([]);
    setProgress(0);
    try {
      say(`Lettura di ${file.name} (${(file.size / 1024 / 1024).toFixed(1)} MB)…`);
      const stream = file.stream().pipeThrough(new DecompressionStream("gzip"));
      const bundle = (await new Response(stream).json()) as Bundle;
      if (bundle.formato !== "titanio-wegest-1") throw new Error("Formato del pacchetto non riconosciuto");
      const elenco = bundle.clienti.elenco;
      const clientiParts = chunk(elenco, 100);
      const venditeParts = chunk(elenco, 60);
      const agendaParts = chunk(Object.keys(bundle.agenda).sort(), 20);
      const totalSteps = 2 + clientiParts.length + venditeParts.length + agendaParts.length;
      let step = 0;
      const tick = () => setProgress(Math.round((++step / totalSteps) * 100));

      say("Utenti e modelli di base…");
      await post({ kind: "seed" });
      tick();
      say("Operatori, servizi, prodotti, fornitori…");
      const b = await post({ kind: "base", files: bundle.base });
      say(`  ${JSON.stringify(b.stats)}`);
      tick();

      const acc: Record<string, number> = {};
      const sum = (s?: Record<string, number>) => {
        for (const [k, v] of Object.entries(s ?? {})) acc[k] = (acc[k] ?? 0) + v;
      };
      for (let i = 0; i < clientiParts.length; i++) {
        if (stop.current) throw new Error("Interrotto");
        const part = clientiParts[i];
        const dettagli = Object.fromEntries(part.map((e) => [String(e.ID), bundle.clienti.dettagli[String(e.ID)]]).filter(([, v]) => v));
        const j = await post({ kind: "clienti", elenco: part, dettagli });
        sum(j.stats as Record<string, number>);
        say(`Clienti ${Math.min((i + 1) * 100, elenco.length)}/${elenco.length} · note ${acc.note ?? 0}`);
        tick();
      }
      for (let i = 0; i < venditeParts.length; i++) {
        if (stop.current) throw new Error("Interrotto");
        const part = venditeParts[i];
        const dettagli = Object.fromEntries(part.map((e) => [String(e.ID), bundle.clienti.dettagli[String(e.ID)]]).filter(([, v]) => v));
        const j = await post({ kind: "vendite", dettagli });
        sum(j.stats as Record<string, number>);
        say(`Storico cassa: clienti ${Math.min((i + 1) * 60, elenco.length)}/${elenco.length} · vendite ${acc.vendite ?? 0}`);
        tick();
      }
      for (let i = 0; i < agendaParts.length; i++) {
        if (stop.current) throw new Error("Interrotto");
        const days = agendaParts[i];
        const j = await post({ kind: "agenda", giorni: Object.fromEntries(days.map((d) => [d, bundle.agenda[d]])) });
        sum(j.stats as Record<string, number>);
        say(`Agenda fino al ${days[days.length - 1]} · appuntamenti ${acc.appuntamenti ?? 0}`);
        tick();
      }
      const c = await post({ kind: "counts" });
      say(`Completato: ${JSON.stringify(c.counts)}`);
      setDone(true);
      router.refresh();
    } catch (e) {
      say(`Errore: ${(e as Error).message}. Puoi ricaricare lo stesso file: riprende senza duplicare.`);
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="card space-y-4 p-5">
      <div className="flex flex-wrap items-center gap-3">
        <label className={`btn-primary cursor-pointer ${running ? "pointer-events-none opacity-50" : ""}`}>
          Scegli il pacchetto dati
          <input type="file" accept=".gz,application/gzip" className="hidden" disabled={running} onChange={(e) => e.target.files?.[0] && run(e.target.files[0])} />
        </label>
        {running && (
          <button className="btn-outline" onClick={() => (stop.current = true)}>
            Interrompi
          </button>
        )}
        {done && <span className="badge bg-ok/10 text-ok">Import completato</span>}
      </div>
      {(running || log.length > 0) && (
        <div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-ivory">
            <div className="h-full bg-gold transition-all" style={{ width: `${progress}%` }} />
          </div>
          <pre className="mt-3 max-h-72 overflow-auto rounded-xl bg-black p-4 text-xs text-sand/90">{log.join("\n")}</pre>
        </div>
      )}
      <p className="text-xs text-grey">Tieni la pagina aperta fino alla fine: servono alcuni minuti. Se si interrompe, basta ricaricare lo stesso file.</p>
    </div>
  );
}
