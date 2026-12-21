"use client";

import { useEffect, useRef, useState } from "react";
import { format, parseISO } from "date-fns";
import { it } from "date-fns/locale";
import { Search, X } from "lucide-react";

type Hit = { id: string; startAt: string; clientName: string; operator: string; services: string; status: string; blacklist?: boolean };
const STATUS: Record<string, string> = { PRENOTATO: "prenotato", CONFERMATO: "confermato", IN_LAVORAZIONE: "in lavorazione", COMPLETATO: "completato", NON_PRESENTATO: "non presentato", ANNULLATO: "annullato" };

/** Cerca appuntamento per nome cliente: mostra futuri e passati; cliccando si va al giorno in agenda */
export function AppointmentSearch({ onPick }: { onPick: (day: Date, id: string) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [res, setRes] = useState<{ futuri: Hit[]; passati: Hit[] } | null>(null);
  const [loading, setLoading] = useState(false);
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) setTimeout(() => ref.current?.focus(), 50);
  }, [open]);
  useEffect(() => {
    if (q.trim().length < 2) return setRes(null);
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const r = await fetch(`/api/agenda/cerca?q=${encodeURIComponent(q.trim())}`);
        setRes(r.ok ? await r.json() : null);
      } finally {
        setLoading(false);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  const List = ({ title, items }: { title: string; items: Hit[] }) => (
    <div>
      <p className="mb-1 px-1 text-[10px] uppercase tracking-wider text-grey">{title}</p>
      {items.length === 0 && <p className="px-1 pb-2 text-xs text-grey">Nessun appuntamento.</p>}
      <ul className="space-y-1">
        {items.map((h) => (
          <li key={h.id}>
            <button
              onClick={() => {
                onPick(parseISO(h.startAt), h.id);
                setOpen(false);
              }}
              className="flex w-full items-center justify-between gap-3 rounded-xl border border-ivory px-3 py-2 text-left text-sm hover:border-gold"
            >
              <div className="min-w-0">
                <p className="flex items-center gap-2 truncate font-medium capitalize">
                  {h.clientName}
                  {h.blacklist && <span className="rounded bg-black px-1.5 py-0.5 text-[9px] font-black uppercase tracking-widest text-red-500">Blacklist</span>}
                </p>
                <p className="truncate text-xs text-grey">{h.services || "—"}</p>
              </div>
              <div className="shrink-0 text-right text-xs">
                <p className="font-semibold capitalize">{format(parseISO(h.startAt), "EEE d MMM yyyy", { locale: it })}</p>
                <p className="text-grey">
                  {format(parseISO(h.startAt), "HH:mm")}
                  {h.operator && ` · ${h.operator}`} · {STATUS[h.status] ?? h.status.toLowerCase()}
                </p>
              </div>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );

  return (
    <>
      <button onClick={() => setOpen(true)} className="btn-outline py-1.5 text-xs" title="Cerca appuntamento per nome cliente">
        <Search size={14} /> <span className="hidden sm:inline">Cerca appuntamento</span>
      </button>
      {open && (
        <div className="fixed inset-0 z-40 flex items-start justify-center bg-black/40 p-3 pt-[8vh]" onClick={() => setOpen(false)}>
          <div className="card w-full max-w-xl p-4" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center gap-2">
              <Search size={16} className="text-grey" />
              <input ref={ref} className="input flex-1" placeholder="Nome o cognome del cliente…" value={q} onChange={(e) => setQ(e.target.value)} />
              <button className="btn-ghost py-1" onClick={() => setOpen(false)} aria-label="Chiudi">
                <X size={16} />
              </button>
            </div>
            <div className="max-h-[60vh] space-y-3 overflow-auto">
              {q.trim().length < 2 && <p className="text-sm text-grey">Scrivi almeno due lettere del nome.</p>}
              {loading && <p className="text-xs text-grey">Ricerca…</p>}
              {res && (
                <>
                  <List title="Prossimi appuntamenti" items={res.futuri} />
                  <List title="Appuntamenti passati" items={res.passati} />
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
