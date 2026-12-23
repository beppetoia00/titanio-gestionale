"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";

type Hit = { id: string; firstName: string; lastName: string; mobile: string | null; blacklist?: boolean };

/** Ricerca cliente: nel menu laterale (variant "dark") per tutti gli utenti, oppure chiara dentro i form. */
export function ClientSearch({ onPick, placeholder, variant = "light" }: { onPick?: (c: Hit) => void; placeholder?: string; variant?: "light" | "dark" }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const t = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    if (q.trim().length < 2) {
      setHits([]);
      return;
    }
    clearTimeout(t.current);
    t.current = setTimeout(async () => {
      const r = await fetch(`/api/clienti/cerca?q=${encodeURIComponent(q)}`);
      if (r.ok) {
        setHits(await r.json());
        setOpen(true);
      }
    }, 200);
  }, [q]);

  return (
    <div className="relative w-full max-w-md">
      <Search size={16} className={`pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 ${variant === "dark" ? "text-sand/70" : "text-grey"}`} />
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onFocus={() => hits.length && setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        placeholder={placeholder ?? "Cerca cliente…"}
        aria-label="Cerca cliente"
        className={variant === "dark" ? "w-full rounded-xl border border-white/15 bg-white/10 py-2 pl-9 pr-3 text-sm text-white placeholder:text-sand/60 outline-none focus:border-gold focus:bg-white/15" : "input pl-9"}
      />
      {open && hits.length > 0 && (
        <ul className="card absolute z-30 mt-1 max-h-80 w-full overflow-auto py-1 text-black">
          {hits.map((h) => (
            <li key={h.id}>
              <button
                type="button"
                onMouseDown={() => {
                  setOpen(false);
                  setQ("");
                  if (onPick) onPick(h);
                  else router.push(`/clienti/${h.id}`);
                }}
                className="flex w-full items-center justify-between px-4 py-2 text-left text-sm hover:bg-cream"
              >
                <span className="flex items-center gap-2 font-medium capitalize">
                  {h.lastName} {h.firstName}
                  {h.blacklist && <span className="rounded bg-black px-1.5 py-0.5 text-[9px] font-black uppercase tracking-widest text-red-500">Blacklist</span>}
                </span>
                <span className="text-xs text-grey">{h.mobile}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
