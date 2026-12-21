import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PRESETS, type Periodo, iso } from "@/lib/stats/periodo";
import { PrintButton } from "./PrintButton";

export type Filtro =
  | { tipo: "select"; name: string; label: string; value: string; opzioni: { value: string; label: string }[] }
  | { tipo: "toggle"; name: string; label: string; descrizione?: string; checked: boolean }
  | { tipo: "text"; name: string; label: string; value: string; placeholder?: string };

/**
 * Struttura comune dei report (come WeGest): titolo, colonna filtri a sinistra
 * con periodo di riferimento e "Aggiorna", contenuto a destra, link "Tutte le statistiche".
 */
export function ReportShell({
  slug,
  titolo,
  periodo,
  mostraPeriodo = true,
  presetTabs = false,
  filtri = [],
  intestazione,
  children,
}: {
  slug: string;
  titolo: string;
  periodo?: Periodo;
  mostraPeriodo?: boolean;
  presetTabs?: boolean;
  filtri?: Filtro[];
  intestazione?: React.ReactNode;
  children: React.ReactNode;
}) {
  const base = `/statistiche/${slug}`;
  const q = (extra: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const f of filtri) {
      if (f.tipo === "toggle") {
        if (f.checked) p.set(f.name, "1");
      } else if (f.value) p.set(f.name, f.value);
    }
    for (const [k, v] of Object.entries(extra)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    const s = p.toString();
    return s ? `${base}?${s}` : base;
  };

  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl sm:text-4xl">{titolo}</h1>
        <div className="flex items-center gap-2">
          <PrintButton />
          <Link href="/statistiche" className="btn-ghost text-xs uppercase tracking-widest">
            <ArrowLeft size={14} className="mr-1 inline" />
            Tutte le statistiche
          </Link>
        </div>
      </div>
      <h1 className="hidden text-3xl print:block">{titolo}</h1>

      <div className="grid gap-4 lg:grid-cols-[240px_1fr]">
        <form method="get" action={base} className="no-print card h-fit space-y-4 p-4">
          {mostraPeriodo && periodo && (
            <div className="space-y-2">
              <p className="label">Periodo di riferimento</p>
              <input type="hidden" name="periodo" value="periodico" />
              <input type="date" name="dal" defaultValue={iso(periodo.dal)} className="input w-full" />
              <input type="date" name="al" defaultValue={iso(periodo.al)} className="input w-full" />
            </div>
          )}
          {filtri.map((f) =>
            f.tipo === "select" ? (
              <label key={f.name} className="block space-y-1">
                <span className="label">{f.label}</span>
                <select name={f.name} defaultValue={f.value} className="input w-full">
                  {f.opzioni.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : f.tipo === "toggle" ? (
              <label key={f.name} className="flex cursor-pointer items-start gap-3">
                <input type="checkbox" name={f.name} value="1" defaultChecked={f.checked} className="mt-1 h-4 w-4 accent-gold" />
                <span>
                  <span className="block text-sm font-medium">{f.label}</span>
                  {f.descrizione && <span className="block text-xs text-grey">{f.descrizione}</span>}
                </span>
              </label>
            ) : (
              <label key={f.name} className="block space-y-1">
                <span className="label">{f.label}</span>
                <input name={f.name} defaultValue={f.value} placeholder={f.placeholder} className="input w-full" />
              </label>
            ),
          )}
          <button className="btn-ghost w-full text-xs uppercase tracking-widest">Aggiorna</button>
        </form>

        <div className="space-y-4">
          {periodo && (
            <div className="card p-4 sm:p-5">
              <p className="text-sm text-grey">
                Periodo di riferimento: <b className="text-black">{periodo.label}</b>
              </p>
              {intestazione}
              {presetTabs && (
                <div className="no-print mt-3 flex flex-wrap gap-1 rounded-2xl border border-sand/70 p-1">
                  {PRESETS.map((p) => (
                    <Link
                      key={p.key}
                      href={p.key === "periodico" ? q({ periodo: "periodico", dal: iso(periodo.dal), al: iso(periodo.al) }) : q({ periodo: p.key, dal: undefined, al: undefined })}
                      className={`rounded-xl px-3 py-1.5 text-sm ${periodo.preset === p.key ? "bg-black text-white" : "text-grey hover:bg-ivory"}`}
                    >
                      {p.label}
                    </Link>
                  ))}
                </div>
              )}
            </div>
          )}
          {children}
        </div>
      </div>
    </div>
  );
}

/** Blocco a comparsa con intestazione grigia e totale a destra, come le sezioni di WeGest. */
export function Blocco({ titolo, destra, aperto = true, children }: { titolo: React.ReactNode; destra?: React.ReactNode; aperto?: boolean; children: React.ReactNode }) {
  return (
    <details open={aperto} className="card overflow-hidden">
      <summary className="flex cursor-pointer items-center justify-between gap-3 bg-ivory/70 px-4 py-3 text-sm font-semibold uppercase tracking-wide">
        <span>{titolo}</span>
        {destra && <span className="normal-case tracking-normal">{destra}</span>}
      </summary>
      <div className="overflow-x-auto">{children}</div>
    </details>
  );
}

export const Vuoto = ({ testo = "Nessun dato disponibile nel periodo." }: { testo?: string }) => <p className="p-5 text-sm text-grey">{testo}</p>;
