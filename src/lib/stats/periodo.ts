import {
  addDays,
  endOfDay,
  endOfMonth,
  endOfWeek,
  format,
  isValid,
  parseISO,
  startOfDay,
  startOfMonth,
  startOfWeek,
  subDays,
  subMonths,
} from "date-fns";
import { it } from "date-fns/locale";

/** Le stesse scorciatoie di periodo di WeGest. */
export const PRESETS = [
  { key: "giornaliero", label: "Giornaliero" },
  { key: "giorno_precedente", label: "Giorno precedente" },
  { key: "settimana_precedente", label: "Settimana precedente" },
  { key: "settimana_corrente", label: "Settimana corrente" },
  { key: "mese_precedente", label: "Mese precedente" },
  { key: "mese_corrente", label: "Mese corrente" },
  { key: "periodico", label: "Periodico" },
] as const;
export type PresetKey = (typeof PRESETS)[number]["key"];

export type Periodo = { dal: Date; al: Date; preset: PresetKey; label: string };

const d = (s?: string) => (s && isValid(parseISO(s)) ? parseISO(s) : null);

export function risolviPeriodo(sp: { periodo?: string; dal?: string; al?: string }, fallback: PresetKey = "mese_corrente"): Periodo {
  const oggi = new Date();
  const preset = (PRESETS.some((p) => p.key === sp.periodo) ? sp.periodo : sp.dal || sp.al ? "periodico" : fallback) as PresetKey;
  let dal: Date;
  let al: Date;
  switch (preset) {
    case "giornaliero":
      dal = al = oggi;
      break;
    case "giorno_precedente":
      dal = al = subDays(oggi, 1);
      break;
    case "settimana_precedente": {
      const s = startOfWeek(subDays(startOfWeek(oggi, { weekStartsOn: 1 }), 1), { weekStartsOn: 1 });
      dal = s;
      al = endOfWeek(s, { weekStartsOn: 1 });
      break;
    }
    case "settimana_corrente":
      dal = startOfWeek(oggi, { weekStartsOn: 1 });
      al = oggi;
      break;
    case "mese_precedente":
      dal = startOfMonth(subMonths(oggi, 1));
      al = endOfMonth(subMonths(oggi, 1));
      break;
    case "periodico":
      dal = d(sp.dal) ?? startOfMonth(subMonths(oggi, 2));
      al = d(sp.al) ?? oggi;
      if (al < dal) [dal, al] = [al, dal];
      break;
    default:
      dal = startOfMonth(oggi);
      al = oggi;
  }
  return {
    dal: startOfDay(dal),
    al: endOfDay(al),
    preset,
    label: `dal ${format(dal, "d/MM/yyyy")} al ${format(al, "d/MM/yyyy")}`,
  };
}

export const iso = (x: Date) => format(x, "yyyy-MM-dd");
export const dataIt = (x: Date, pattern = "d/MM/yyyy") => format(x, pattern, { locale: it });
export const giorni = (p: Periodo) => Math.max(1, Math.round((startOfDay(p.al).getTime() - startOfDay(p.dal).getTime()) / 86400000) + 1);
export const rangeWhere = (p: Periodo) => ({ gte: p.dal, lte: p.al });
export const addGiorni = addDays;
