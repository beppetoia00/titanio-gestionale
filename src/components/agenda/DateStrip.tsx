"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { addDays, addMonths, differenceInCalendarDays, endOfMonth, format, isSameDay, isSameMonth, isToday, startOfMonth, startOfWeek, subMonths } from "date-fns";
import { it } from "date-fns/locale";

type Hours = Record<string, { stato: string }>;
const DAY_KEYS = ["domenica", "lunedi", "martedi", "mercoledi", "giovedi", "venerdi", "sabato"];
const LETTERS = ["D", "L", "M", "M", "G", "V", "S"];

/**
 * Navigazione dell'agenda a nastro: riga dei mesi + riga dei giorni scorrevole in orizzontale,
 * con separatore di settimana, etichetta del mese al cambio mese, giorno selezionato evidenziato
 * e giorni di chiusura attenuati.
 */
export function DateStrip({ day, openingHours, onPick, dragging, onDropDay }: { day: Date; openingHours: Hours; onPick: (d: Date) => void; dragging?: boolean; onDropDay?: (d: Date) => void }) {
  const [over, setOver] = useState<string | null>(null);
  const today = useMemo(() => new Date(), []);
  const months = useMemo(() => Array.from({ length: 12 }, (_, i) => addMonths(startOfMonth(subMonths(today, 1)), i)), [today]);
  const days = useMemo(() => {
    const start = startOfWeek(startOfMonth(subMonths(today, 1)), { weekStartsOn: 1 });
    const end = endOfMonth(months[months.length - 1]);
    const n = differenceInCalendarDays(end, start) + 1;
    return Array.from({ length: n }, (_, i) => addDays(start, i));
  }, [today, months]);

  const stripRef = useRef<HTMLDivElement>(null);
  const monthsRef = useRef<HTMLDivElement>(null);

  // porta il giorno selezionato al centro del nastro (e il mese nella barra dei mesi)
  useEffect(() => {
    const c = stripRef.current;
    const el = c?.querySelector<HTMLElement>(`[data-d="${format(day, "yyyy-MM-dd")}"]`);
    if (c && el) c.scrollTo({ left: el.offsetLeft - c.clientWidth / 2 + el.clientWidth / 2, behavior: "smooth" });
    const m = monthsRef.current;
    const me = m?.querySelector<HTMLElement>(`[data-m="${format(day, "yyyy-MM")}"]`);
    if (m && me) m.scrollTo({ left: me.offsetLeft - m.clientWidth / 2 + me.clientWidth / 2, behavior: "smooth" });
  }, [day]);

  const closed = (d: Date) => openingHours[DAY_KEYS[d.getDay()]]?.stato === "chiuso";

  return (
    <div className="no-print select-none border-b border-sand/60 bg-white">
      {/* riga mesi */}
      <div ref={monthsRef} className="flex overflow-x-auto bg-black text-sand [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {months.map((m) => {
          const active = isSameMonth(m, day);
          return (
            <button
              key={m.toISOString()}
              data-m={format(m, "yyyy-MM")}
              onClick={() => onPick(isSameMonth(m, today) ? today : startOfMonth(m))}
              className={`shrink-0 px-5 py-2 text-xs font-semibold uppercase tracking-wider transition sm:px-7 ${active ? "bg-gold text-black" : "hover:bg-white/10"}`}
            >
              {format(m, "MMM yy", { locale: it })}
            </button>
          );
        })}
      </div>
      {/* riga giorni */}
      <div ref={stripRef} className="flex overflow-x-auto [scrollbar-width:thin]">
        {days.map((d, i) => {
          const monday = d.getDay() === 1;
          const firstOfMonth = d.getDate() === 1 && i > 0;
          const sel = isSameDay(d, day);
          const off = closed(d);
          return (
            <div key={d.toISOString()} className="flex shrink-0">
              {firstOfMonth && (
                <button onClick={() => onPick(d)} className="flex w-28 items-center justify-center border-l border-sand/60 bg-ivory text-xs font-semibold uppercase tracking-widest text-stone sm:w-36">
                  {format(d, "MMMM", { locale: it })}
                </button>
              )}
              <button
                data-d={format(d, "yyyy-MM-dd")}
                onClick={() => onPick(d)}
                onDragOver={(e) => {
                  if (!dragging) return;
                  e.preventDefault();
                  setOver(d.toISOString());
                }}
                onDragLeave={() => setOver(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  setOver(null);
                  onDropDay?.(d);
                }}
                className={`flex w-12 flex-col items-center gap-1 py-1.5 sm:w-14 ${monday && !firstOfMonth ? "border-l border-sand/60" : ""} ${off ? "text-sand" : "text-stone"} ${dragging ? "outline-dashed outline-1 -outline-offset-2 outline-gold/60" : ""} ${over === d.toISOString() ? "bg-gold/30" : ""}`}
                title={format(d, "EEEE d MMMM yyyy", { locale: it })}
                aria-current={sel ? "date" : undefined}
              >
                <span className={`text-[10px] font-semibold ${off ? "text-sand" : "text-grey"}`}>{LETTERS[d.getDay()]}</span>
                <span
                  className={`flex h-8 w-8 items-center justify-center rounded-full text-sm font-semibold tabular-nums transition ${
                    sel ? "bg-gold text-black shadow" : isToday(d) ? "ring-2 ring-gold" : "hover:bg-cream"
                  }`}
                >
                  {d.getDate()}
                </span>
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
