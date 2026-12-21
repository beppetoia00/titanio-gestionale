import { format } from "date-fns";
import { it } from "date-fns/locale";

export const eur = (v: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(v || 0);
export const int = (v: number) => new Intl.NumberFormat("it-IT", { maximumFractionDigits: 0 }).format(v || 0);
export const dec = (v: number, d = 2) => new Intl.NumberFormat("it-IT", { minimumFractionDigits: d, maximumFractionDigits: d }).format(v || 0);
export const pct = (v: number) => `${dec(v, 2)}%`;
export const dataIt = (d: Date | string, pattern = "dd/MM/yyyy") => format(typeof d === "string" ? new Date(d) : d, pattern, { locale: it });
