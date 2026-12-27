"use client";

import { Fragment, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addDays, format, parseISO, differenceInMinutes, isToday, startOfWeek } from "date-fns";
import { it } from "date-fns/locale";
import { ChevronLeft, ChevronRight, Plus, X, Printer, CalendarDays, Coffee, CalendarX, CalendarPlus, Maximize2, Minimize2, Trash2 } from "lucide-react";
import { ClientSearch } from "@/components/ClientSearch";
import { DateStrip } from "@/components/agenda/DateStrip";
import { AppointmentSearch } from "@/components/agenda/AppointmentSearch";
import { saveAppointment, moveAppointmentPart, setAppointmentStatus, deleteAppointment, resizeAppointmentService, removeAppointmentService } from "@/lib/actions/agenda";
import { addOperatorPause, addOperatorAbsence, addOperatorPresence, deleteOperatorAbsence } from "@/lib/actions/presenze";
import type { AppointmentStatus } from "@/generated/prisma/client";

type Hours = Record<string, { stato: string; f1?: { inizio: string; fine: string }; f2?: { inizio: string; fine: string } }>;
type Op = { id: string; name: string; color: string | null; shifts: Record<string, { stato: string; inizio?: string; fine?: string; f1?: { inizio: string; fine: string } }> | null };
/** Pausa, assenza o presenza (orario diverso) di un operatore in un giorno: dal menu sul nome dell'operatore, come WeGest. */
type Abs = { id: string; operatorId: string; date: string; status: string; f1Start: string | null; f1End: string | null; f2Start: string | null; f2End: string | null; note: string | null };
/** Colonna della griglia: un operatore (vista giornaliera) oppure un giorno della settimana di un operatore (vista settimanale). */
type Col = { key: string; op: Op; day: Date; ymd: string; label: string };
const toMin = (hm: string) => {
  const [h, m] = hm.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};
type Svc = { id: string; name: string; duration: number; operatorMin: number; price: number; color: string | null; category: string };
type Appt = {
  id: string;
  clientId: string | null;
  clientName: string;
  clientMobile: string | null;
  isNew?: boolean; // primo appuntamento in assoluto del cliente
  clientNote: string | null;
  blacklist?: boolean; // cliente in blacklist
  operatorId: string | null;
  startAt: string;
  endAt: string;
  status: AppointmentStatus;
  notes: string | null;
  color: string | null;
  reminderSentAt: string | null;
  services: { id: string | null; name: string; duration: number; operatorMin?: number }[];
};

const DAYS = ["domenica", "lunedi", "martedi", "mercoledi", "giovedi", "venerdi", "sabato"];
const STATUS_LABEL: Record<AppointmentStatus, string> = {
  PRENOTATO: "Prenotato",
  CONFERMATO: "Confermato",
  IN_LAVORAZIONE: "In lavorazione",
  COMPLETATO: "Completato",
  ANNULLATO: "Annullato",
  NON_PRESENTATO: "Non presentato",
};
/** Segmenti di un appuntamento: per ogni servizio, minuti di lavoro (operatore impegnato) e di posa (operatore libero). */
function segmentsOf(a: { services: { name: string; duration: number; operatorMin?: number }[] }) {
  let off = 0;
  return a.services.map((s, index) => {
    const work = Math.min(s.operatorMin ?? s.duration, s.duration);
    const seg = { index, name: s.name, offset: off, duration: s.duration, work, posa: s.duration - work };
    off += s.duration;
    return seg;
  });
}

/**
 * Card come WeGest: ogni servizio è sempre una scheda a sé (colore, poi piega), una sotto l'altra nella colonna,
 * mai unite; ogni scheda si sposta da sola. Lo spazio di posa resta vuoto tra una scheda e l'altra.
 */
function cardsOf(segs: ReturnType<typeof segmentsOf>) {
  return segs.map((x) => ({ offset: x.offset, height: x.work, posa: x.posa, segs: [x] }));
}

/** Righe di testo dentro una card: un servizio apre una nuova riga alla sua altezza solo se c'è spazio, altrimenti si accoda alla riga precedente. */
function linesOf(card: ReturnType<typeof cardsOf>[number], pxPerMin: number) {
  const lines: { top: number; names: string[] }[] = [];
  for (const x of card.segs) {
    const top = (x.offset - card.offset) * pxPerMin;
    const last = lines[lines.length - 1];
    const room = last ? top - last.top : Infinity;
    if (!last || room >= (lines.length === 1 ? 28 : 14)) lines.push({ top, names: [x.name] });
    else last.names.push(x.name);
  }
  return lines;
}

/** Corsie per appuntamenti che si accavallano nella stessa colonna (es. cliente in posa + altra cliente): affiancati invece che sovrapposti. */
/**
 * Corsie affiancate: calcolate sulle singole card (solo il tempo di lavoro), non sull'intero appuntamento.
 * Così "colore" e "piega" della stessa cliente restano a tutta larghezza anche se durante la posa c'è un'altra cliente;
 * si affiancano solo le card che si sovrappongono davvero.
 */
function lanesFor(items: { key: string; start: number; end: number }[]) {
  const sorted = [...items].sort((a, b) => a.start - b.start || a.end - b.end);
  const out = new Map<string, { lane: number; lanes: number }>();
  let cluster: typeof sorted = [];
  let clusterEnd = -Infinity;
  const flush = () => {
    const laneEnd: number[] = [];
    const laneOf = new Map<string, number>();
    for (const c of cluster) {
      let l = laneEnd.findIndex((e) => e <= c.start);
      if (l === -1) l = laneEnd.length;
      laneEnd[l] = c.end;
      laneOf.set(c.key, l);
    }
    for (const c of cluster) out.set(c.key, { lane: laneOf.get(c.key)!, lanes: laneEnd.length });
    cluster = [];
    clusterEnd = -Infinity;
  };
  for (const c of sorted) {
    if (cluster.length && c.start >= clusterEnd) flush();
    cluster.push(c);
    clusterEnd = Math.max(clusterEnd, c.end);
  }
  if (cluster.length) flush();
  return out;
}

const romeFmt = new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit", hour12: false });
const romeYmdFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit" });
/** Giorno (yyyy-MM-dd) nel fuso del salone. */
function romeYmd(d: string | Date) {
  return romeYmdFmt.format(typeof d === "string" ? new Date(d) : d);
}
function romeMinutes(d: string | Date) {
  const parts = romeFmt.formatToParts(typeof d === "string" ? new Date(d) : d);
  const h = Number(parts.find((x) => x.type === "hour")?.value ?? 0) % 24;
  const m = Number(parts.find((x) => x.type === "minute")?.value ?? 0);
  return h * 60 + m;
}

/** Istante UTC che corrisponde a "quel giorno alle hh:mm ora di Roma", qualunque sia il fuso del browser. */
function atRome(day: Date, minutes: number) {
  const ymd = format(day, "yyyy-MM-dd");
  const guess = new Date(`${ymd}T${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}:00Z`);
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZoneName: "longOffset" }).formatToParts(guess);
  const off = parts.find((x) => x.type === "timeZoneName")?.value ?? "GMT+01:00"; // es. GMT+02:00
  const m = /GMT([+-])(\d{2}):(\d{2})/.exec(off);
  const offsetMin = m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 60;
  return new Date(guess.getTime() - offsetMin * 60_000);
}

const PALETTE = ["#c9a75a", "#607d8b", "#1dc499", "#ff3d00", "#74a402", "#64b5f6", "#ff3399", "#ffb300", "#8e24aa", "#00897b"];

export function AgendaBoard(props: {
  day: string;
  step: number;
  openingHours: Hours;
  operators: Op[];
  services: Svc[];
  appointments: Appt[];
  preselected: { id: string; name: string; mobile: string | null } | null;
  openId?: string | null; // appuntamento da aprire subito (da "Cerca appuntamento")
  view?: "giorno" | "settimana";
  weekOperatorId?: string | null;
  absences?: Abs[];
}) {
  const router = useRouter();
  const day = parseISO(props.day);
  const ymdDay = format(day, "yyyy-MM-dd");
  const week = props.view === "settimana";
  const weekOp = props.operators.find((o) => o.id === props.weekOperatorId) ?? props.operators[0];
  const absences = props.absences ?? [];
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const ops = props.operators.filter((o) => !hidden.has(o.id));
  // Colonne: in vista giornaliera una per operatore; in vista settimanale (menu sul nome dell'operatore) una per giorno, lun–dom, di un solo operatore
  const cols: Col[] =
    week && weekOp
      ? Array.from({ length: 7 }, (_, i) => {
          const d = addDays(startOfWeek(day, { weekStartsOn: 1 }), i);
          const ymd = format(d, "yyyy-MM-dd");
          return { key: ymd, op: weekOp, day: d, ymd, label: format(d, "EEEE d", { locale: it }) };
        })
      : ops.map((o) => ({ key: o.id, op: o, day, ymd: ymdDay, label: o.name }));
  const hoursOf = (d: Date) => props.openingHours[DAYS[d.getDay()]];
  const openDays = (week ? cols.map((c) => c.day) : [day]).filter((d) => hoursOf(d)?.stato !== "chiuso");
  const daysShown = openDays.length ? openDays : [day];
  const openMin = Math.min(...daysShown.map((d) => toMin(hoursOf(d)?.f1?.inizio ?? "09:00")));
  const closeMin = Math.max(
    ...daysShown.map((d) => {
      const h = hoursOf(d);
      return toMin(h?.f2?.fine || h?.f1?.fine || "20:00");
    }),
  );
  // La griglia parte dall'orario di apertura del salone (es. 10:00) e arriva alla chiusura;
  // si allarga solo se un appuntamento del giorno cade fuori orario.
  // Minuti dall'inizio giornata nel fuso del salone (Europe/Rome): identici sul server (UTC) e nel browser, così niente differenze di rendering
  const minOf = (iso: string | Date) => romeMinutes(iso);
  const firstAppt = Math.min(...props.appointments.map((a) => minOf(a.startAt)), Infinity);
  const lastAppt = Math.max(...props.appointments.map((a) => minOf(a.endAt)), -Infinity);
  const startMin = Math.max(0, Math.min(openMin, Number.isFinite(firstAppt) ? Math.floor(firstAppt / props.step) * props.step : Infinity));
  const endMin = Math.min(24 * 60, Math.max(closeMin, Number.isFinite(lastAppt) ? Math.ceil(lastAppt / props.step) * props.step : -Infinity));
  const slotH = 22; // px per step
  const slots = Math.ceil((endMin - startMin) / props.step);
  const pxPerMin = slotH / props.step;

  const [editing, setEditing] = useState<Partial<Appt> & { startAt: string; operatorId: string } | null>(
    props.preselected ? { startAt: atRome(day, openMin).toISOString(), operatorId: (week ? weekOp?.id : props.operators[0]?.id) ?? "", clientId: props.preselected.id, clientName: props.preselected.name, services: [] } : null,
  );
  const [selected, setSelected] = useState<Appt | null>(null);
  // apre l'appuntamento richiesto da "Cerca appuntamento" (anche quando il giorno è già quello mostrato)
  useEffect(() => {
    if (props.openId) setSelected(props.appointments.find((a) => a.id === props.openId) ?? null);
  }, [props.openId, props.appointments]);
  const [pending, start] = useTransition();
  const viewQs = week && weekOp ? `&vista=settimana&op=${weekOp.id}` : "";
  const go = (d: Date) => router.push(`/agenda?d=${format(d, "yyyy-MM-dd")}${viewQs}`);
  /**
   * Spostamento "tieni premuto e trascina" di una singola card (un servizio o servizi contigui), come WeGest:
   * dopo una breve pressione la card si stacca ingrandita, segue il dito/mouse e si rilascia in una casella
   * (orario + operatore) oppure su un giorno della striscia in alto. Funziona con mouse e touch.
   */
  type Drag = { id: string; indexes: number[]; name: string; services: string; color: string; w: number; h: number; dur: number; startMin: number; day: string; opId: string | null; x: number; y: number; target: { op: string; min: number; day: string } | { op?: undefined; day: string } | null };
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const ghostRef = useRef<HTMLDivElement>(null);
  const pressRef = useRef<{ x: number; y: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  const suppressClick = useRef(false);
  const beginPress = (e: React.PointerEvent, a: Appt, card: ReturnType<typeof cardsOf>[number], color: string) => {
    if (e.button !== 0 || resizingRef.current) return;
    if ((e.target as HTMLElement).closest(".agenda-handle")) return;
    const el = e.currentTarget as HTMLElement;
    const rect = el.getBoundingClientRect();
    const x0 = e.clientX;
    const y0 = e.clientY;
    const cancel = () => {
      if (pressRef.current) clearTimeout(pressRef.current.timer);
      pressRef.current = null;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", cancel);
      window.removeEventListener("pointercancel", cancel);
    };
    const onMove = (ev: PointerEvent) => {
      if (Math.abs(ev.clientX - x0) > 8 || Math.abs(ev.clientY - y0) > 8) cancel();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", cancel);
    window.addEventListener("pointercancel", cancel);
    const timer = setTimeout(() => {
      cancel();
      suppressClick.current = true;
      const d: Drag = {
        id: a.id,
        indexes: card.segs.map((x) => x.index),
        name: a.clientName,
        services: card.segs.map((x) => x.name).join(", "),
        color,
        w: rect.width,
        h: rect.height,
        dur: card.height + card.posa,
        startMin: romeMinutes(parseISO(a.startAt)) + card.offset,
        day: romeYmd(a.startAt),
        opId: a.operatorId,
        x: x0,
        y: y0,
        target: null,
      };
      dragRef.current = d;
      setDrag(d);
      if (navigator.vibrate) navigator.vibrate(15);
    }, 260);
    pressRef.current = { x: x0, y: y0, timer };
  };
  useEffect(() => {
    if (!drag) return;
    const findTarget = (x: number, y: number): Drag["target"] => {
      // anche sotto un'altra scheda: tra tutti gli elementi sotto il puntatore cerchiamo la casella della griglia
      const under = document.elementsFromPoint(x, y) as HTMLElement[];
      const cell = under.find((e) => e.matches("[data-op][data-min]"));
      if (cell) return { op: cell.dataset.op!, min: Number(cell.dataset.min), day: cell.dataset.day ?? ymdDay };
      const el = under[0] ?? null;
      const dayBtn = el?.closest<HTMLElement>("[data-d]");
      if (dayBtn) return { day: dayBtn.dataset.d! };
      return null;
    };
    const same = (a: Drag["target"], b: Drag["target"]) => JSON.stringify(a) === JSON.stringify(b);
    const onMove = (ev: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      ev.preventDefault();
      if (ghostRef.current) ghostRef.current.style.transform = `translate(${ev.clientX - d.w * 0.5}px, ${ev.clientY - 18}px) scale(1.12)`;
      const t = findTarget(ev.clientX, ev.clientY);
      if (!same(t, d.target)) {
        dragRef.current = { ...d, target: t };
        setDrag(dragRef.current);
      }
    };
    const finish = (ev: PointerEvent) => {
      const d = dragRef.current;
      dragRef.current = null;
      setDrag(null);
      setTimeout(() => (suppressClick.current = false), 50);
      if (!d) return;
      const t = ev.type === "pointerup" ? findTarget(ev.clientX, ev.clientY) ?? d.target : null;
      if (!t) return;
      let when: Date;
      let opId: string;
      let targetDay: Date | null = null;
      if (t.op !== undefined) {
        when = atRome(parseISO(t.day), t.min);
        opId = t.op;
        if (t.op === d.opId && t.min === d.startMin && t.day === d.day) return; // rilasciato dov'era
      } else {
        targetDay = parseISO(t.day);
        when = atRome(targetDay, d.startMin);
        opId = d.opId ?? props.operators[0]?.id ?? "";
        if (t.day === d.day) return;
      }
      const iso = when.toISOString();
      start(async () => {
        let r = await moveAppointmentPart(d.id, d.indexes, iso, opId);
        if ("error" in r && r.conflict && confirm(`${r.error}\n\nSpostare comunque?`)) r = await moveAppointmentPart(d.id, d.indexes, iso, opId, true);
        if ("error" in r) {
          alert(r.error);
          router.refresh();
          return;
        }
        if (targetDay && !cols.some((c) => c.ymd === format(targetDay!, "yyyy-MM-dd"))) go(targetDay);
        else router.refresh();
      });
    };
    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    document.body.classList.add("select-none");
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      document.body.classList.remove("select-none");
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!drag]);
  // Ridimensionamento col mouse ("tendina"): lavoro o posa di un servizio. Anteprima locale finché il server non conferma.
  type Resize = { id: string; idx: number; kind: "work" | "posa"; startY: number; work0: number; posa0: number; value: number };
  const [resizing, setResizing] = useState<Resize | null>(null);
  const resizingRef = useRef<Resize | null>(null);
  useEffect(() => {
    resizingRef.current = resizing;
  }, [resizing]);
  const [preview, setPreview] = useState<{ id: string; services: Appt["services"] } | null>(null);
  const servicesOf = (a: Appt) => (preview?.id === a.id ? preview.services : a.services);
  const beginResize = (e: React.PointerEvent, a: Appt, idx: number, kind: "work" | "posa") => {
    e.preventDefault();
    e.stopPropagation();
    const svc = a.services[idx];
    const work0 = Math.min(svc.operatorMin ?? svc.duration, svc.duration);
    const posa0 = svc.duration - work0;
    setResizing({ id: a.id, idx, kind, startY: e.clientY, work0, posa0, value: kind === "work" ? work0 : posa0 });
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  useEffect(() => {
    if (!resizing) return;
    const a = props.appointments.find((x) => x.id === resizing.id);
    if (!a) return;
    const onMove = (ev: PointerEvent) => {
      const r = resizingRef.current;
      if (!r) return;
      const delta = (ev.clientY - r.startY) / pxPerMin;
      const base = r.kind === "work" ? r.work0 : r.posa0;
      const value = Math.max(r.kind === "work" ? 5 : 0, Math.round((base + delta) / 5) * 5);
      if (value === r.value) return;
      setResizing({ ...r, value });
      const work = r.kind === "work" ? value : r.work0;
      const posa = r.kind === "posa" ? value : r.posa0;
      setPreview({ id: a.id, services: a.services.map((x, i) => (i === r.idx ? { ...x, duration: work + posa, operatorMin: work } : x)) });
    };
    const onUp = () => {
      const r = resizingRef.current;
      setResizing(null);
      if (!r) return;
      const base = r.kind === "work" ? r.work0 : r.posa0;
      if (r.value === base) {
        setPreview(null);
        return;
      }
      start(async () => {
        let res = await resizeAppointmentService(r.id, r.idx, r.kind, r.value);
        if ("error" in res && res.conflict && confirm(`${res.error}\n\nModificare comunque?`)) res = await resizeAppointmentService(r.id, r.idx, r.kind, r.value, true);
        if ("error" in res) alert(res.error);
        router.refresh();
        setPreview(null);
      });
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp, { once: true });
    window.addEventListener("pointercancel", onUp, { once: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resizing?.id, resizing?.idx, resizing?.kind]);

  const byCol = useMemo(() => {
    const m = new Map<string, Appt[]>();
    for (const a of props.appointments) {
      if (a.status === "ANNULLATO") continue;
      const k = week ? romeYmd(a.startAt) : a.operatorId ?? "none";
      m.set(k, [...(m.get(k) ?? []), a]);
    }
    return m;
  }, [props.appointments, week]);

  const totals = useMemo(() => {
    const act = props.appointments.filter((a) => a.status !== "ANNULLATO");
    return { n: act.length, done: act.filter((a) => a.status === "COMPLETATO").length, lost: props.appointments.filter((a) => a.status === "NON_PRESENTATO").length };
  }, [props.appointments]);

  const onCellClick = (col: Col, minutes: number) => {
    const s = atRome(col.day, minutes);
    setEditing({ startAt: s.toISOString(), operatorId: col.op.id, services: [] });
  };

  // pause / assenze / presenze registrate per la colonna (operatore + giorno)
  const absOf = (col: Col) => absences.filter((a) => a.operatorId === col.op.id && a.date === col.ymd);
  const inRange = (min: number, from?: string | null, to?: string | null) => !!from && !!to && min >= toMin(from) && min < toMin(to);
  const pauseAt = (col: Col, min: number) => absOf(col).find((a) => a.status === "pausa" && inRange(min, a.f1Start, a.f1End));
  /** Fuori turno: assenza della giornata, orario di presenza diverso, oppure turno settimanale. Le caselle restano prenotabili, con conferma. */
  const isOff = (col: Col, min: number) => {
    if (hoursOf(col.day)?.stato === "chiuso") return true; // salone chiuso (es. domenica nella vista settimanale)
    const abs = absOf(col);
    if (abs.some((a) => a.status === "assente")) return true;
    const pres = abs.find((a) => a.status === "presente");
    if (pres) return !(inRange(min, pres.f1Start, pres.f1End) || inRange(min, pres.f2Start, pres.f2End));
    const sh = col.op.shifts?.[DAYS[col.day.getDay()]];
    if (!sh) return false;
    if (sh.stato === "assente") return true;
    const ini = sh.inizio ?? sh.f1?.inizio;
    const fine = sh.fine ?? sh.f1?.fine;
    if (!ini || !fine) return false;
    return min < toMin(ini) || min >= toMin(fine);
  };
  const offReason = (col: Col) => {
    const a = absOf(col).find((x) => x.status === "assente");
    if (a) return `${col.op.name} è assente ${week ? col.label : "in questa giornata"}${a.note ? ` (${a.note})` : ""}`;
    if (hoursOf(col.day)?.stato === "chiuso") return `Il salone è chiuso ${week ? col.label : "in questa giornata"}`;
    return `${col.op.name} non è in turno a quest'ora`;
  };

  // menu sul nome dell'operatore (come WeGest): vista settimanale, pausa, assenza, presenza, espandi colonna
  const [menu, setMenu] = useState<{ col: Col; x: number; y: number } | null>(null);
  const [form, setForm] = useState<{ kind: "pausa" | "assenza" | "presenza"; col: Col } | null>(null);
  const [absSel, setAbsSel] = useState<{ abs: Abs; col: Col } | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const openMenu = (e: React.MouseEvent<HTMLElement>, col: Col) => {
    const r = e.currentTarget.getBoundingClientRect();
    const w = 280;
    setMenu({ col, x: Math.max(8, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - 8)), y: r.bottom + 6 });
  };
  useEffect(() => {
    if (!menu) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setMenu(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menu]);
  const toggleExpand = (key: string) => {
    const n = new Set(expanded);
    if (n.has(key)) n.delete(key);
    else n.add(key);
    setExpanded(n);
  };
  const ABS_TITLE: Record<string, string> = { pausa: "Pausa", assente: "Assenza", presente: "Presenza" };

  const nowMin = romeMinutes(new Date());

  return (
    <div className="-m-3 flex h-[calc(100dvh-53px)] flex-col sm:-m-4 sm:h-[calc(100dvh-61px)] lg:h-dvh">
      {/* nastro mesi / giorni */}
      <DateStrip day={day} openingHours={props.openingHours} onPick={go} dragging={!!drag} overDay={drag?.target && drag.target.op === undefined ? drag.target.day : null} />
      {/* barra date */}
      <div className="no-print flex flex-wrap items-center gap-2 border-b border-sand/60 bg-white px-3 py-2 sm:px-4">
        <button onClick={() => go(addDays(day, -1))} className="btn-ghost px-2">
          <ChevronLeft size={18} />
        </button>
        <button onClick={() => go(new Date())} className="btn-outline py-1.5 text-xs">
          Oggi
        </button>
        <button onClick={() => go(addDays(day, 1))} className="btn-ghost px-2">
          <ChevronRight size={18} />
        </button>
        <input type="date" value={format(day, "yyyy-MM-dd")} onChange={(e) => e.target.value && go(parseISO(e.target.value))} className="input hidden w-44 py-1.5 sm:block" />
        <AppointmentSearch onPick={(d, id) => router.push(`/agenda?d=${format(d, "yyyy-MM-dd")}&apri=${id}`)} />
        <h1 className="ml-1 whitespace-nowrap text-lg capitalize sm:ml-2 sm:text-2xl">
          {week ? (
            <>
              <span className="sm:hidden">{format(cols[0].day, "d MMM", { locale: it })} – {format(cols[6].day, "d MMM", { locale: it })}</span>
              <span className="hidden sm:inline">
                Settimana {format(cols[0].day, "d MMMM", { locale: it })} – {format(cols[6].day, "d MMMM yyyy", { locale: it })}
              </span>
            </>
          ) : (
            <>
              <span className="sm:hidden">{format(day, "EEE d MMM", { locale: it })}</span>
              <span className="hidden sm:inline">{format(day, "EEEE d MMMM yyyy", { locale: it })}</span>
            </>
          )}
        </h1>
        <div className="ml-auto flex items-center gap-2 text-xs text-grey">
          <div className="hidden items-center gap-2 md:flex">
            <span className="badge bg-ivory text-stone">{totals.n} appuntamenti</span>
            <span className="badge bg-ok/10 text-ok">{totals.done} completati</span>
            {totals.lost > 0 && <span className="badge bg-danger/10 text-danger">{totals.lost} persi</span>}
          </div>
          {week && weekOp && (
            <>
              <select
                aria-label="Operatore della vista settimanale"
                value={weekOp.id}
                onChange={(e) => router.push(`/agenda?d=${ymdDay}&vista=settimana&op=${e.target.value}`)}
                className="input w-auto py-1.5 text-xs font-semibold uppercase"
              >
                {props.operators.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
              <button onClick={() => router.push(`/agenda?d=${ymdDay}`)} className="btn-outline py-1.5 text-xs">
                Vista giornaliera
              </button>
            </>
          )}
          {!week && (
          <details className="relative">
            <summary className="btn-outline cursor-pointer list-none py-1.5 text-xs">Operatori</summary>
            <div className="card absolute right-0 z-30 mt-1 w-48 p-2">
              {props.operators.map((o) => (
                <label key={o.id} className="flex items-center gap-2 px-2 py-1 text-sm">
                  <input
                    type="checkbox"
                    checked={!hidden.has(o.id)}
                    onChange={(e) => {
                      const n = new Set(hidden);
                      if (e.target.checked) n.delete(o.id);
                      else n.add(o.id);
                      setHidden(n);
                    }}
                  />
                  {o.name}
                </label>
              ))}
            </div>
          </details>
          )}
          <span className="hidden sm:block">
            <button onClick={() => window.print()} className="btn-ghost px-2">
              <Printer size={16} />
            </button>
          </span>
          <button onClick={() => setEditing({ startAt: atRome(day, openMin).toISOString(), operatorId: (week ? weekOp?.id : ops[0]?.id) ?? "", services: [] })} className="btn-primary px-3 py-1.5 text-xs sm:px-5">
            <Plus size={14} /> <span className="hidden sm:inline">Appuntamento</span><span className="sm:hidden">Nuovo</span>
          </button>
        </div>
      </div>

      {/* griglia */}
      <div className="relative flex-1 overflow-auto bg-white">
        <div
          className="agenda-grid min-w-max"
          style={{
            ["--ops" as string]: cols.length,
            ["--cols" as string]: cols.map((c) => (expanded.has(c.key) ? "minmax(340px, 2.4fr)" : "minmax(140px, 1fr)")).join(" "),
            ["--slot-h" as string]: `${slotH}px`,
          }}
        >
          <div className="sticky top-0 z-20 border-b border-sand bg-white" />
          {cols.map((c) => {
            const abs = absOf(c);
            const assente = abs.find((a) => a.status === "assente");
            const pres = abs.find((a) => a.status === "presente");
            const chip = assente ?? pres ?? null;
            return (
              <div key={c.key} className={`sticky top-0 z-20 border-b border-l border-sand ${menu?.col.key === c.key ? "bg-cream" : "bg-white"}`}>
                <button
                  type="button"
                  data-op-header={c.op.id}
                  onClick={(e) => openMenu(e, c)}
                  title="Vista settimanale · Aggiungi pausa · Aggiungi assenza · Aggiungi presenza · Espandi colonna"
                  className={`flex w-full items-center justify-center gap-2 px-2 py-2 text-sm font-semibold uppercase tracking-wider hover:bg-cream ${week && isToday(c.day) ? "text-gold" : ""}`}
                >
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: c.op.color ?? "#c9a75a" }} />
                  <span className="truncate">{c.label}</span>
                </button>
                {chip && (
                  <button
                    type="button"
                    onClick={() => setAbsSel({ abs: chip, col: c })}
                    title={chip.note ?? undefined}
                    className={`-mt-1.5 mb-1 block w-full truncate px-2 text-center text-[10px] font-semibold ${assente ? "text-danger" : "text-gold"}`}
                  >
                    {assente ? `Assente${assente.note ? ` · ${assente.note}` : ""}` : `Presenza ${pres!.f1Start}–${pres!.f1End}${pres!.f2Start ? ` · ${pres!.f2Start}–${pres!.f2End}` : ""}`}
                  </button>
                )}
              </div>
            );
          })}

          {/* colonna orari */}
          <div className="relative">
            {Array.from({ length: slots }).map((_, i) => {
              const m = startMin + i * props.step;
              const isHour = m % 60 === 0;
              return (
                <div key={i} className={`agenda-cell pr-2 text-right text-[11px] ${isHour ? "hour font-semibold text-black" : "text-grey/70"}`}>
                  {isHour || m % 30 === 0 ? `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}` : ""}
                </div>
              );
            })}
          </div>

          {cols.map((c) => {
            const o = c.op;
            const pauses = absOf(c).filter((a) => a.status === "pausa" && a.f1Start && a.f1End);
            return (
            <div key={c.key} className="relative border-l border-ivory">
              {Array.from({ length: slots }).map((_, i) => {
                const m = startMin + i * props.step;
                const off = isOff(c, m);
                const pause = pauseAt(c, m);
                return (
                  <div
                    key={i}
                    data-op={o.id}
                    data-min={m}
                    data-day={c.ymd}
                    onClick={() => {
                      if (suppressClick.current) return;
                      if (pause) return setAbsSel({ abs: pause, col: c });
                      if (off && !confirm(`${offReason(c)}. Aggiungere comunque l'appuntamento?`)) return;
                      onCellClick(c, m);
                    }}
                    className={`agenda-cell cursor-pointer ${m % 60 === 0 ? "hour" : ""} ${off || pause ? "bg-[repeating-linear-gradient(135deg,transparent,transparent_6px,#efe9df_6px,#efe9df_8px)]" : "hover:bg-cream"} ${
                      drag?.target && drag.target.op !== undefined && drag.target.op === o.id && drag.target.day === c.ymd && m >= drag.target.min && m < drag.target.min + drag.dur ? "!bg-gold/40" : ""
                    }`}
                  />
                );
              })}
              {/* pause (blocco grigio come WeGest) */}
              {pauses.map((p) => {
                const t = toMin(p.f1Start!);
                const h = toMin(p.f1End!) - t;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setAbsSel({ abs: p, col: c })}
                    title={`Pausa ${p.f1Start}–${p.f1End}${p.note ? ` · ${p.note}` : ""}`}
                    className="absolute left-0.5 right-0.5 z-[1] overflow-hidden rounded-md bg-stone/80 px-1.5 py-0.5 text-left text-white shadow-sm hover:bg-stone"
                    style={{ top: (t - startMin) * pxPerMin, height: Math.max(14, h * pxPerMin - 2) }}
                  >
                    <p className="truncate text-[11px] font-semibold leading-[14px]">Pausa</p>
                    {p.note && <p className="truncate text-[10px] leading-[12px] opacity-90">{p.note}</p>}
                  </button>
                );
              })}
              {/* appuntamenti */}
              {(() => {
                const list = byCol.get(c.key) ?? [];
                const lanes = lanesFor(
                  list.flatMap((a) => {
                    const st = parseISO(a.startAt).getTime();
                    const cards = cardsOf(segmentsOf({ services: servicesOf(a) }));
                    if (!cards.length) return [{ key: `${a.id}:0`, start: st, end: parseISO(a.endAt).getTime() }];
                    return cards.map((c, ci) => ({ key: `${a.id}:${ci}`, start: st + c.offset * 60_000, end: st + (c.offset + Math.max(c.height, 5)) * 60_000 }));
                  }),
                );
                return list.map((a) => {
                  const s = parseISO(a.startAt);
                  const e = parseISO(a.endAt);
                  const svcs = servicesOf(a);
                  const startMinutes = romeMinutes(s);
                  const top = (startMinutes - startMin) * pxPerMin;
                  const totalMin = svcs.length ? svcs.reduce((t, x) => t + x.duration, 0) : differenceInMinutes(e, s);
                  const h = Math.max(slotH, totalMin * pxPerMin);
                  const done = a.status === "COMPLETATO";
                  const bg = a.blacklist ? "#000000" : done ? "#c8c8c8" : a.color ?? o.color ?? "#c9a75a";
                  const segs = segmentsOf({ services: svcs });
                  const laneStyleOf = (ci: number) => {
                    const { lane, lanes: n } = lanes.get(`${a.id}:${ci}`) ?? { lane: 0, lanes: 1 };
                    return { left: `calc(${(lane / n) * 100}% + 2px)`, width: `calc(${100 / n}% - 4px)` };
                  };
                  return (
                    <div
                      key={a.id}
                      className={`pointer-events-none absolute ${resizing?.id === a.id ? "z-30" : ""} ${drag?.id === a.id ? "opacity-60" : ""}`}
                      style={{ top, height: h - 2, left: 0, right: 0 }}
                      title={`${a.clientName}${a.isNew ? " (nuovo cliente)" : ""}${a.blacklist ? " · BLACKLIST" : ""} · ${segs.map((x) => `${x.name} ${x.duration}′${x.posa ? ` (posa ${x.posa}′)` : ""}`).join(", ")}`}
                    >
                      {/* come WeGest: servizi contigui nella stessa card; dopo un tempo di posa (operatore libera, spazio vuoto) il servizio successivo riparte in una nuova card */}
                      {cardsOf(segs).map((card, ci) => {
                        const cardH = Math.max(12, card.height * pxPerMin - 2);
                        return (
                          <Fragment key={ci}>
                            <div
                              className={`pointer-events-auto absolute cursor-grab touch-none overflow-hidden rounded-md text-xs text-white shadow-sm transition hover:brightness-95 ${drag?.id === a.id && drag.indexes[0] === card.segs[0].index ? "opacity-40" : ""}`}
                              style={{ top: card.offset * pxPerMin, height: cardH, background: bg, ...laneStyleOf(ci) }}
                              onPointerDown={(ev) => beginPress(ev, a, card, bg)}
                              onContextMenu={(ev) => ev.preventDefault()}
                              onClick={(ev) => {
                                ev.stopPropagation();
                                if (suppressClick.current) return;
                                setSelected(a);
                              }}
                            >
                              {linesOf(card, pxPerMin).map((ln, li) => (
                                <div key={li} className={`absolute left-0 right-0 px-1.5 ${li === 0 ? "pt-0.5" : "border-t border-white/40"}`} style={{ top: ln.top }}>
                                  {li === 0 && (
                                    <p className="flex items-center gap-1 truncate text-[11px] font-semibold capitalize leading-[14px] drop-shadow">
                                      {ci === 0 && a.isNew && <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-gold ring-2 ring-white/90" aria-label="Nuovo cliente" />}
                                      <span className="truncate">{a.clientName}</span>
                                      {ci === 0 && a.blacklist && <span className="ml-auto shrink-0 rounded bg-danger/20 px-1 text-[9px] font-black uppercase tracking-widest text-red-500">Blacklist</span>}
                                    </p>
                                  )}
                                  <p className="truncate text-[10px] leading-[12px] opacity-90">{ln.names.join(", ")}</p>
                                </div>
                              ))}
                              {ci === 0 && a.status === "IN_LAVORAZIONE" && <span className="absolute right-1 top-1 h-2 w-2 animate-pulse rounded-full bg-white" />}
                              {/* maniglie "tendina": trascina il bordo inferiore di ogni servizio per cambiare i minuti di lavoro */}
                              {card.segs.map((x) => (
                                <div
                                  key={`h${x.index}`}
                                  className="agenda-handle absolute left-0 right-0"
                                  style={{ top: (x.offset - card.offset + x.work) * pxPerMin - 7 }}
                                  title={`${x.name}: trascina per cambiare i minuti di lavoro (ora ${x.work}′)`}
                                  onPointerDown={(ev) => beginResize(ev, a, x.index, "work")}
                                  onClick={(ev) => ev.stopPropagation()}
                                />
                              ))}
                              {resizing?.id === a.id && card.segs.some((x) => x.index === resizing.idx) && (
                                <span className="pointer-events-none absolute bottom-0.5 right-1 rounded bg-black/70 px-1 text-[10px] font-semibold text-white">
                                  {resizing.kind === "work" ? `lavoro ${resizing.value}′` : `posa ${resizing.value}′`}
                                </span>
                              )}
                            </div>
                            {card.posa > 0 && (
                              /* tempo di posa: nessun blocco, restano le caselle vuote della griglia (come WeGest); resta solo la maniglia invisibile in fondo per allungare/accorciare la posa */
                              <div
                                className="agenda-posa pointer-events-none absolute"
                                style={{ top: (card.offset + card.height) * pxPerMin + 1, height: Math.max(0, card.posa * pxPerMin - 2), color: bg, ...laneStyleOf(ci) }}
                              >
                                <div
                                  className="agenda-handle pointer-events-auto absolute bottom-0 left-0 right-0"
                                  title={`Posa ${card.posa}′: trascina per cambiare i minuti`}
                                  onPointerDown={(ev) => beginResize(ev, a, card.segs[card.segs.length - 1].index, "posa")}
                                  onClick={(ev) => ev.stopPropagation()}
                                />
                                {resizing?.id === a.id && resizing.kind === "posa" && card.segs.some((x) => x.index === resizing.idx) && (
                                  <span className="pointer-events-none absolute bottom-1 right-1 rounded bg-black/70 px-1 text-[10px] font-semibold text-white">posa {resizing.value}′</span>
                                )}
                              </div>
                            )}
                          </Fragment>
                        );
                      })}
                    </div>
                  );
                });
              })()}
              {isToday(c.day) && nowMin >= startMin && nowMin <= endMin && (
                <div className="pointer-events-none absolute left-0 right-0 z-10 border-t-2 border-black/70" style={{ top: (nowMin - startMin) * pxPerMin }} />
              )}
            </div>
            );
          })}
        </div>
      </div>

      {drag && (
        <div
          ref={ghostRef}
          className="pointer-events-none fixed left-0 top-0 z-[100] overflow-hidden rounded-lg px-2 py-1 text-xs text-white shadow-2xl ring-2 ring-white/80"
          style={{ width: drag.w, minHeight: Math.max(44, drag.h), background: drag.color, transform: `translate(${drag.x - drag.w * 0.5}px, ${drag.y - 18}px) scale(1.12)` }}
        >
          <p className="truncate text-[12px] font-semibold capitalize">{drag.name}</p>
          <p className="truncate text-[11px] opacity-90">{drag.services}</p>
          <p className="mt-0.5 text-[11px] font-semibold">
            {drag.target && drag.target.op !== undefined
              ? `${String(Math.floor(drag.target.min / 60)).padStart(2, "0")}:${String(drag.target.min % 60).padStart(2, "0")} · ${props.operators.find((o) => o.id === drag.target?.op)?.name ?? ""}${week ? ` · ${format(parseISO(drag.target.day), "EEE d", { locale: it })}` : ""}`
              : drag.target && drag.target.op === undefined
                ? format(parseISO(drag.target.day), "EEE d MMM", { locale: it })
                : "trascina su una casella"}
          </p>
        </div>
      )}

      {menu && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setMenu(null)} />
          <div role="menu" aria-label={`Menu operatore ${menu.col.op.name}`} className="fixed z-50 w-[280px] rounded-2xl border border-sand bg-white p-3 shadow-2xl" style={{ left: menu.x, top: menu.y }}>
            <p className="mb-2 truncate px-1 text-center text-[11px] font-semibold uppercase tracking-widest text-grey">
              {menu.col.op.name}
              {week ? ` · ${menu.col.label}` : ""}
            </p>
            <MenuItem
              icon={<CalendarDays size={16} />}
              label={week ? "Vista giornaliera" : "Vista settimanale"}
              onClick={() => {
                const c = menu.col;
                setMenu(null);
                router.push(week ? `/agenda?d=${c.ymd}` : `/agenda?d=${c.ymd}&vista=settimana&op=${c.op.id}`);
              }}
            />
            <hr className="my-2 border-sand/70" />
            <MenuItem icon={<Coffee size={16} />} label="Aggiungi pausa" onClick={() => { setForm({ kind: "pausa", col: menu.col }); setMenu(null); }} />
            <MenuItem icon={<CalendarX size={16} />} label="Aggiungi assenza" onClick={() => { setForm({ kind: "assenza", col: menu.col }); setMenu(null); }} />
            <MenuItem icon={<CalendarPlus size={16} />} label="Aggiungi presenza" onClick={() => { setForm({ kind: "presenza", col: menu.col }); setMenu(null); }} />
            <hr className="my-2 border-sand/70" />
            <MenuItem
              icon={expanded.has(menu.col.key) ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
              label={expanded.has(menu.col.key) ? "Riduci colonna" : "Espandi colonna"}
              onClick={() => {
                toggleExpand(menu.col.key);
                setMenu(null);
              }}
            />
          </div>
        </>
      )}

      {form && (
        <PresenzaForm
          kind={form.kind}
          col={form.col}
          step={props.step}
          openMin={openMin}
          closeMin={closeMin}
          onClose={() => setForm(null)}
          onSaved={() => {
            setForm(null);
            router.refresh();
          }}
        />
      )}

      {absSel && (
        <Modal onClose={() => setAbsSel(null)} title={`${ABS_TITLE[absSel.abs.status] ?? "Nota"} · ${absSel.col.op.name}`}>
          <div className="space-y-3 text-sm">
            <p className="capitalize">
              <b>{format(absSel.col.day, "EEEE d MMMM yyyy", { locale: it })}</b>
            </p>
            {absSel.abs.status === "pausa" && (
              <p>
                Pausa dalle <b>{absSel.abs.f1Start}</b> alle <b>{absSel.abs.f1End}</b>
              </p>
            )}
            {absSel.abs.status === "assente" && <p className="font-semibold text-danger">Assente per tutta la giornata</p>}
            {absSel.abs.status === "presente" && (
              <p>
                Presente dalle <b>{absSel.abs.f1Start}</b> alle <b>{absSel.abs.f1End}</b>
                {absSel.abs.f2Start && (
                  <>
                    {" "}
                    e dalle <b>{absSel.abs.f2Start}</b> alle <b>{absSel.abs.f2End}</b>
                  </>
                )}
              </p>
            )}
            {absSel.abs.note && <p className="rounded-lg bg-gold/15 px-3 py-2 text-xs">{absSel.abs.note}</p>}
            <div className="flex flex-wrap gap-2 pt-2">
              <button onClick={() => setAbsSel(null)} className="btn-outline py-1.5 text-xs">
                Chiudi
              </button>
              <button
                disabled={pending}
                className="btn-danger ml-auto py-1.5 text-xs"
                onClick={() => {
                  if (!confirm(`Eliminare ${ABS_TITLE[absSel.abs.status]?.toLowerCase() ?? "la voce"}?`)) return;
                  start(async () => {
                    await deleteOperatorAbsence(absSel.abs.id);
                    setAbsSel(null);
                    router.refresh();
                  });
                }}
              >
                <Trash2 size={14} /> Elimina
              </button>
            </div>
          </div>
        </Modal>
      )}

      {selected && (
        <Modal onClose={() => setSelected(null)} title={`Appuntamento di ${selected.clientName}`}>
          <div className="space-y-3 text-sm">
            <p>
              <b>{format(parseISO(selected.startAt), "EEEE d MMMM · HH:mm", { locale: it })}</b> – {format(parseISO(selected.endAt), "HH:mm")} ·{" "}
              {props.operators.find((o) => o.id === selected.operatorId)?.name}
            </p>
            <ul className="space-y-0.5">
              {segmentsOf(selected).map((x, i) => (
                <li key={i} className="flex justify-between gap-3">
                  <span>{x.name}</span>
                  <span className="text-xs text-grey">
                    {x.duration}′{x.posa > 0 && ` · lavoro ${x.work}′ + posa ${x.posa}′`}
                  </span>
                </li>
              ))}
            </ul>
            {selected.blacklist && <p className="rounded-lg bg-black px-3 py-2 text-xs font-black uppercase tracking-widest text-red-500">⚠ Cliente in blacklist</p>}
            {selected.isNew && (
              <p className="inline-flex items-center gap-2 rounded-full bg-gold/20 px-3 py-1 text-xs font-medium">
                <span className="h-2 w-2 rounded-full bg-gold" />
                Nuovo cliente: è il suo primo appuntamento
              </p>
            )}
            {selected.clientNote &&<p className="rounded-lg bg-gold/15 px-3 py-2 text-xs">{selected.clientNote}</p>}
            {selected.notes && <p className="text-grey">{selected.notes}</p>}
            <p className="text-xs text-grey">
              Stato: {STATUS_LABEL[selected.status]} · Promemoria WhatsApp: {selected.reminderSentAt ? `inviato ${format(parseISO(selected.reminderSentAt), "d/MM HH:mm")}` : "in programma"}
            </p>
            <div className="flex flex-wrap gap-2 pt-2">
              {selected.clientId && (
                <a href={`/clienti/${selected.clientId}`} className="btn-outline py-1.5 text-xs">
                  Scheda cliente
                </a>
              )}
              <a href={`/cassa?appuntamento=${selected.id}`} className="btn-primary py-1.5 text-xs">
                Passa in cassa
              </a>
              <button
                className="btn-outline py-1.5 text-xs"
                onClick={() => {
                  setEditing({ ...selected, operatorId: selected.operatorId ?? (week ? weekOp?.id : ops[0]?.id) ?? "" });
                  setSelected(null);
                }}
              >
                Modifica
              </button>

              {(["CONFERMATO", "IN_LAVORAZIONE", "COMPLETATO", "NON_PRESENTATO"] as AppointmentStatus[]).map((st) => (
                <button
                  key={st}
                  disabled={pending}
                  className="btn-ghost py-1.5 text-xs"
                  onClick={() =>
                    start(async () => {
                      await setAppointmentStatus(selected.id, st);
                      setSelected(null);
                      router.refresh();
                    })
                  }
                >
                  {STATUS_LABEL[st]}
                </button>
              ))}
              <button
                disabled={pending}
                className="btn-danger ml-auto py-1.5 text-xs"
                onClick={() => {
                  if (!confirm("Eliminare definitivamente l'appuntamento?")) return;
                  start(async () => {
                    await deleteAppointment(selected.id);
                    setSelected(null);
                    router.refresh();
                  });
                }}
              >
                Elimina
              </button>
            </div>
          </div>
        </Modal>
      )}

      {editing && (
        <AppointmentEditor
          value={editing}
          operators={props.operators}
          services={props.services}
          // le altre schede della stessa cliente nella giornata (servizi divisi dopo uno spostamento): si vedono e si tolgono da qui
          siblings={
            editing.id && editing.clientId
              ? props.appointments.filter((a) => a.id !== editing.id && a.clientId === editing.clientId && a.status !== "ANNULLATO" && romeYmd(a.startAt) === romeYmd(editing.startAt))
              : []
          }
          onSwitch={(a) => setEditing({ ...a, operatorId: a.operatorId ?? (week ? weekOp?.id : ops[0]?.id) ?? "" })}
          onChanged={() => router.refresh()}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}

function MenuItem({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className="mb-1.5 flex w-full items-center justify-center gap-2 rounded-lg border border-black/80 bg-white px-3 py-2 text-xs font-bold uppercase tracking-wider text-black transition hover:bg-gold/15 last:mb-0"
    >
      {icon}
      {label}
    </button>
  );
}

const hm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/** Form "Aggiungi pausa / assenza / presenza" del menu operatore, con gli stessi campi di WeGest. */
function PresenzaForm({
  kind,
  col,
  step,
  openMin,
  closeMin,
  onClose,
  onSaved,
}: {
  kind: "pausa" | "assenza" | "presenza";
  col: Col;
  step: number;
  openMin: number;
  closeMin: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  // pausa: parte dall'ora corrente (arrotondata allo step) se la giornata è oggi, altrimenti dall'apertura; dura un'ora
  const now = romeMinutes(new Date());
  const base = isToday(col.day) && now > openMin && now < closeMin ? Math.ceil(now / step) * step : openMin;
  const [start, setStart] = useState(hm(base));
  const [end, setEnd] = useState(hm(Math.min(closeMin, base + 60)));
  const [from, setFrom] = useState(col.ymd);
  const [to, setTo] = useState(col.ymd);
  const [f1s, setF1s] = useState(hm(openMin));
  const [f1e, setF1e] = useState(hm(closeMin));
  const [f2s, setF2s] = useState("");
  const [f2e, setF2e] = useState("");
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");
  const [pending, run] = useTransition();
  const title = kind === "pausa" ? "Aggiungi pausa" : kind === "assenza" ? "Aggiungi assenza" : "Aggiungi presenza";
  const submit = () => {
    setErr("");
    run(async () => {
      const r =
        kind === "pausa"
          ? await addOperatorPause({ operatorId: col.op.id, date: col.ymd, start, end, note })
          : kind === "assenza"
            ? await addOperatorAbsence({ operatorId: col.op.id, from, to, note })
            : await addOperatorPresence({ operatorId: col.op.id, date: col.ymd, f1Start: f1s, f1End: f1e, f2Start: f2s || null, f2End: f2e || null, note });
      if ("error" in r) return setErr(r.error);
      onSaved();
    });
  };
  return (
    <Modal onClose={onClose} title={`${title} · ${col.op.name}`}>
      <form
        className="space-y-4 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <p className="capitalize text-grey">{format(col.day, "EEEE d MMMM yyyy", { locale: it })}</p>
        {kind === "pausa" && (
          <>
            <p>Seleziona un orario di inizio e di fine per la pausa</p>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2">
                Inizio
                <input type="time" step={step * 60} value={start} onChange={(e) => setStart(e.target.value)} className="input w-auto py-1.5" aria-label="Inizio pausa" required />
              </label>
              <label className="flex items-center gap-2">
                Fine
                <input type="time" step={step * 60} value={end} onChange={(e) => setEnd(e.target.value)} className="input w-auto py-1.5" aria-label="Fine pausa" required />
              </label>
            </div>
          </>
        )}
        {kind === "assenza" && (
          <>
            <p>L&apos;operatore risulterà assente per tutta la giornata. Per ferie o più giorni cambia la data finale.</p>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2">
                Dal
                <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="input w-auto py-1.5" aria-label="Assente dal" required />
              </label>
              <label className="flex items-center gap-2">
                Al
                <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className="input w-auto py-1.5" aria-label="Assente fino al" required />
              </label>
            </div>
          </>
        )}
        {kind === "presenza" && (
          <>
            <p>Seleziona gli orari di presenza per la giornata</p>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="mb-1 border-b border-sand text-center text-xs font-semibold uppercase tracking-wider text-grey">Fascia 1</p>
                <div className="flex items-center gap-2">
                  <input type="time" step={step * 60} value={f1s} onChange={(e) => setF1s(e.target.value)} className="input py-1.5" aria-label="Fascia 1 inizio" required />
                  <input type="time" step={step * 60} value={f1e} onChange={(e) => setF1e(e.target.value)} className="input py-1.5" aria-label="Fascia 1 fine" required />
                </div>
              </div>
              <div>
                <p className="mb-1 border-b border-sand text-center text-xs font-semibold uppercase tracking-wider text-grey">Fascia 2</p>
                <div className="flex items-center gap-2">
                  <input type="time" step={step * 60} value={f2s} onChange={(e) => setF2s(e.target.value)} className="input py-1.5" aria-label="Fascia 2 inizio" />
                  <input type="time" step={step * 60} value={f2e} onChange={(e) => setF2e(e.target.value)} className="input py-1.5" aria-label="Fascia 2 fine" />
                </div>
              </div>
            </div>
          </>
        )}
        <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Nota facoltativa" className="input min-h-16 w-full" aria-label="Nota facoltativa" />
        {err && <p className="text-xs text-danger">{err}</p>}
        <div className="flex items-center justify-between pt-1">
          <button type="button" onClick={onClose} className="btn-ghost text-xs font-semibold uppercase tracking-wider">
            Chiudi
          </button>
          <button type="submit" disabled={pending} className="btn-primary px-6 py-2 text-xs font-bold uppercase tracking-wider">
            {pending ? "Salvo…" : "Aggiungi"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="card w-full max-w-xl p-6" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-2xl capitalize">{title}</h2>
          <button onClick={onClose} className="btn-ghost px-2">
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function AppointmentEditor({
  value,
  operators,
  services,
  siblings = [],
  onSwitch,
  onChanged,
  onClose,
  onSaved,
}: {
  value: Partial<Appt> & { startAt: string; operatorId: string };
  operators: Op[];
  services: Svc[];
  siblings?: Appt[];
  onSwitch?: (a: Appt) => void;
  onChanged?: () => void;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [removing, startRemove] = useTransition();
  const [gone, setGone] = useState<Set<string>>(new Set()); // servizi delle altre schede già tolti (chiave id:indice)
  const [clientId, setClientId] = useState<string | null>(value.clientId ?? null);
  const [clientName, setClientName] = useState(value.clientName ?? "");
  // cliente nuova, non in anagrafica: creata al volo insieme all'appuntamento
  const [newClient, setNewClient] = useState<{ firstName: string; lastName: string; mobile: string } | null>(null);
  const [noCard, setNoCard] = useState(!!value.clientName && !value.clientId);
  const [operatorId, setOperatorId] = useState(value.operatorId);
  const [date, setDate] = useState(format(parseISO(value.startAt), "yyyy-MM-dd"));
  const [time, setTime] = useState(format(parseISO(value.startAt), "HH:mm"));
  const [svc, setSvc] = useState<string[]>((value.services ?? []).map((s) => s.id).filter((x): x is string => !!x));
  const [notes, setNotes] = useState(value.notes ?? "");
  const [color, setColor] = useState(value.color ?? "");
  const [q, setQ] = useState("");
  const [sendConf, setSendConf] = useState(false);
  const [pending, start] = useTransition();
  const [err, setErr] = useState("");
  const [conflict, setConflict] = useState(false);

  const chosen = svc.map((id) => services.find((s) => s.id === id)!).filter(Boolean);
  const total = chosen.reduce((a, s) => a + s.duration, 0);
  const totalWork = chosen.reduce((a, s) => a + s.operatorMin, 0);
  const startDate = new Date(`${date}T${time}:00`);
  const price = chosen.reduce((a, s) => a + s.price, 0);
  const cats = useMemo(() => {
    const m = new Map<string, Svc[]>();
    for (const s of services) if (!q || s.name.toLowerCase().includes(q.toLowerCase())) m.set(s.category, [...(m.get(s.category) ?? []), s]);
    return [...m.entries()];
  }, [services, q]);

  const submit = (force = false) => {
    if (!svc.length) return setErr("Seleziona almeno un servizio");
    if (!clientId && newClient && (!newClient.firstName.trim() || !newClient.lastName.trim())) return setErr("Scrivi nome e cognome della nuova cliente");
    if (!clientId && !newClient && !clientName.trim()) return setErr("Scegli una cliente, creane una nuova o scrivi un nome");
    setErr("");
    setConflict(false);
    start(async () => {
      const r = await saveAppointment({
        force,
        id: value.id,
        clientId,
        clientName: clientId || newClient ? null : clientName,
        newClient: clientId ? null : newClient,
        operatorId,
        startAt: new Date(`${date}T${time}:00`).toISOString(),
        serviceIds: svc,
        notes,
        color: color || null,
        status: value.status,
        sendConfirmation: sendConf,
      });
      if ("error" in r) {
        setErr(r.error);
        setConflict(!!r.conflict);
        return;
      }
      onSaved();
    });
  };

  return (
    <Modal title={value.id ? "Modifica appuntamento" : "Aggiungi appuntamento"} onClose={onClose}>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-3">
          <div>
            <span className="label">Cliente</span>
            {clientId ? (
              <div className="flex items-center justify-between rounded-xl border border-gold bg-gold/10 px-3 py-2 text-sm">
                <b className="capitalize">{clientName}</b>
                <button className="text-xs underline" onClick={() => { setClientId(null); setClientName(""); }}>
                  cambia
                </button>
              </div>
            ) : (
              newClient ? (
                <div className="space-y-2 rounded-xl border border-gold bg-gold/10 p-3">
                  <div className="flex items-center justify-between">
                    <b className="text-sm">Nuova cliente</b>
                    <button type="button" className="text-xs underline" onClick={() => setNewClient(null)}>
                      annulla
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input className="input" placeholder="Nome" autoFocus value={newClient.firstName} onChange={(e) => setNewClient({ ...newClient, firstName: e.target.value })} />
                    <input className="input" placeholder="Cognome" value={newClient.lastName} onChange={(e) => setNewClient({ ...newClient, lastName: e.target.value })} />
                  </div>
                  <input className="input" type="tel" inputMode="tel" placeholder="Cellulare (per WhatsApp e promemoria)" value={newClient.mobile} onChange={(e) => setNewClient({ ...newClient, mobile: e.target.value })} />
                  <p className="text-[11px] text-grey">La scheda cliente viene creata in anagrafica insieme all'appuntamento.</p>
                </div>
              ) : (
                <>
                  <ClientSearch placeholder="Cerca cliente…" onPick={(c) => { setClientId(c.id); setClientName(`${c.lastName} ${c.firstName}`); setNoCard(false); }} />
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button type="button" className="btn-outline px-3 py-1.5 text-xs" onClick={() => { setNewClient({ firstName: "", lastName: "", mobile: "" }); setClientName(""); setNoCard(false); }}>
                      <Plus size={14} /> Nuova cliente (non in anagrafica)
                    </button>
                    {!noCard && (
                      <button type="button" className="text-xs text-grey underline" onClick={() => setNoCard(true)}>
                        solo un nome, senza scheda
                      </button>
                    )}
                  </div>
                  {noCard && <input className="input mt-2" placeholder="Nome senza scheda (cliente occasionale)" value={clientName} onChange={(e) => setClientName(e.target.value)} />}
                </>
              )
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label>
              <span className="label">Data</span>
              <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
            </label>
            <label>
              <span className="label">Ora inizio</span>
              <input type="time" step={300} className="input" value={time} onChange={(e) => setTime(e.target.value)} />
            </label>
          </div>
          <label>
            <span className="label">Operatore</span>
            <select className="input" value={operatorId} onChange={(e) => setOperatorId(e.target.value)}>
              {operators.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="label">Note appuntamento</span>
            <textarea className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>
          <div>
            <span className="label">Colore</span>
            <div className="flex flex-wrap gap-1.5">
              {PALETTE.map((c) => (
                <button key={c} type="button" onClick={() => setColor(c === color ? "" : c)} className={`h-6 w-6 rounded-full border-2 ${color === c ? "border-black" : "border-transparent"}`} style={{ background: c }} />
              ))}
            </div>
          </div>
          {!value.id && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={sendConf} onChange={(e) => setSendConf(e.target.checked)} /> Invia conferma WhatsApp subito
            </label>
          )}
        </div>
        <div className="flex flex-col">
          <span className="label">Servizi</span>
          <input className="input mb-2" placeholder="Cerca servizio…" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="max-h-64 flex-1 overflow-auto rounded-xl border border-ivory p-1">
            {cats.map(([cat, list]) => (
              <div key={cat}>
                <p className="px-2 pt-2 text-[10px] uppercase tracking-wider text-grey">{cat}</p>
                {list.map((s) => {
                  const on = svc.includes(s.id);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setSvc(on ? svc.filter((x) => x !== s.id) : [...svc, s.id])}
                      className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-sm ${on ? "bg-gold/20 font-medium" : "hover:bg-cream"}`}
                    >
                      <span className="flex items-center gap-2">
                        <span className="h-2 w-2 rounded-full" style={{ background: s.color ?? "#c9a75a" }} />
                        {s.name}
                      </span>
                      <span className="text-xs text-grey">
                        {s.duration}′{s.operatorMin < s.duration && <span title="tempo di posa: l'operatore è libero"> (posa {s.duration - s.operatorMin}′)</span>} · {s.price.toFixed(0)}€
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          {chosen.length > 0 && (
            <ol className="mt-2 space-y-1 rounded-xl bg-ivory p-2 text-xs">
              {(() => {
                let off = 0;
                return chosen.map((s, i) => {
                  const from = new Date(startDate.getTime() + off * 60000);
                  const to = new Date(startDate.getTime() + (off + s.duration) * 60000);
                  off += s.duration;
                  const fmt = (d: Date) => (isNaN(d.getTime()) ? "--:--" : format(d, "HH:mm"));
                  return (
                    <li key={i} className="flex items-center justify-between gap-2">
                      <span className="truncate">
                        {i + 1}. {s.name}
                      </span>
                      <span className="flex shrink-0 items-center gap-1 text-grey">
                        {fmt(from)}–{fmt(to)}
                        {s.operatorMin < s.duration && <span className="ml-1 rounded bg-white px-1 text-[10px]">posa {s.duration - s.operatorMin}′</span>}
                        <button
                          type="button"
                          aria-label={`Elimina ${s.name}`}
                          title="Elimina questo servizio dall'appuntamento"
                          onClick={() => setSvc(svc.filter((_, j) => j !== i))}
                          className="ml-1 rounded-full p-0.5 text-grey transition hover:bg-danger/10 hover:text-danger"
                        >
                          <X size={14} />
                        </button>
                      </span>
                    </li>
                  );
                });
              })()}
            </ol>
          )}
          {siblings.length > 0 && (
            <div className="mt-3 rounded-xl border border-sand bg-white p-2 text-xs">
              <p className="mb-1 font-semibold">Altri servizi di questa cliente nella giornata</p>
              <p className="mb-2 text-[11px] text-grey">Sono schede separate (ognuna si sposta da sola): da qui puoi toglierle o aprirle per modificarle.</p>
              <ul className="space-y-1">
                {siblings.flatMap((a) => {
                  let off = 0;
                  return a.services.map((s, i) => {
                    const from = romeMinutes(a.startAt) + off;
                    off += s.duration;
                    const key = `${a.id}:${i}`;
                    if (gone.has(key)) return null;
                    const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
                    return (
                      <li key={key} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-lg bg-ivory px-2 py-1">
                        <span className="font-medium">{s.name}</span>
                        <span className="text-grey">
                          {hhmm(from)}–{hhmm(from + s.duration)} · {operators.find((o) => o.id === a.operatorId)?.name ?? ""}
                        </span>
                        <span className="ml-auto flex shrink-0 items-center gap-1 text-grey">
                          {onSwitch && (
                            <button type="button" className="ml-1 rounded px-1 font-semibold text-black underline-offset-2 hover:underline" onClick={() => onSwitch(a)}>
                              Modifica
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={removing}
                            aria-label={`Elimina ${s.name} delle ${hhmm(from)}`}
                            title="Elimina questo servizio"
                            className="rounded-full p-0.5 text-grey transition hover:bg-danger/10 hover:text-danger"
                            onClick={() => {
                              if (!confirm(`Eliminare ${s.name} delle ${hhmm(from)}?`)) return;
                              startRemove(async () => {
                                const r = await removeAppointmentService(a.id, i);
                                if ("error" in r) return setErr(r.error);
                                setGone(new Set([...gone, key]));
                                onChanged?.();
                              });
                            }}
                          >
                            <X size={14} />
                          </button>
                        </span>
                      </li>
                    );
                  });
                })}
              </ul>
            </div>
          )}
          <p className="mt-2 text-xs text-grey">
            Tempo cliente <b>{total} min</b>
            {totalWork < total && (
              <>
                {" "}
                · operatore impegnata <b>{totalWork} min</b> (posa {total - totalWork}′, libera per altre clienti)
              </>
            )}{" "}
            · Totale listino <b>{price.toFixed(2)} €</b>
          </p>
        </div>
      </div>
      {err && (
        <div className={`mt-3 rounded-xl px-3 py-2 text-sm ${conflict ? "bg-warn/10 text-warn" : "text-danger"}`}>
          <p>{err}</p>
          {conflict && <p className="mt-1 text-xs">Scegli un altro orario o un'altra operatrice, oppure salva comunque se è voluto.</p>}
        </div>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <button className="btn-ghost" onClick={onClose}>
          Annulla
        </button>
        {conflict && (
          <button className="btn-outline" disabled={pending} onClick={() => submit(true)}>
            Salva comunque
          </button>
        )}
        <button className="btn-primary" disabled={pending} onClick={() => submit(false)}>
          {value.id ? "Aggiorna appuntamento" : "Aggiungi appuntamento"}
        </button>
      </div>
    </Modal>
  );
}
