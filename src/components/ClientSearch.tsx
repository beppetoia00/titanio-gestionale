"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";

type Hit = { id: string; firstName: string; lastName: string; mobile: string | null };

export function ClientSearch({ onPick, placeholder }: { onPick?: (c: Hit) => void; placeholder?: string }) {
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
      <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-grey" />
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onFocus={() => hits.length && setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        placeholder={placeholder ?? "Cerca cliente per nome, cellulare o fidelity…"}
        className="input pl-9"
      />
      {open && hits.length > 0 && (
        <ul className="card absolute z-30 mt-1 max-h-80 w-full overflow-auto py-1">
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
                <span className="font-medium capitalize">
                  {h.lastName} {h.firstName}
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
