"use client";

import { Fragment, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addDays, format, parseISO, differenceInMinutes, isToday } from "date-fns";
import { it } from "date-fns/locale";
import { ChevronLeft, ChevronRight, Plus, X, Printer } from "lucide-react";
import { ClientSearch } from "@/components/ClientSearch";
import { DateStrip } from "@/components/agenda/DateStrip";
import { AppointmentSearch } from "@/components/agenda/AppointmentSearch";
import { saveAppointment, moveAppointmentPart, setAppointmentStatus, deleteAppointment, resizeAppointmentService } from "@/lib/actions/agenda";
import type { AppointmentStatus } from "@/generated/prisma/client";

type Hours = Record<string, { stato: string; f1?: { inizio: string; fine: string }; f2?: { inizio: string; fine: string } }>;
type Op = { id: string; name: string; color: string | null; shifts: Record<string, { stato: string; f1?: { inizio: string; fine: string } }> | null };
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

/** Card come WeGest: i servizi contigui (senza posa tra loro) stanno nella stessa card; dopo una posa il servizio seguente apre una nuova card. */
function cardsOf(segs: ReturnType<typeof segmentsOf>) {
  const cards: { offset: number; height: number; posa: number; segs: typeof segs }[] = [];
  for (const x of segs) {
    const last = cards[cards.length - 1];
    if (last && last.posa === 0) {
      last.height += x.work;
      last.posa = x.posa;
      last.segs.push(x);
    } else cards.push({ offset: x.offset, height: x.work, posa: x.posa, segs: [x] });
  }
  return cards;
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
}) {
  const router = useRouter();
  const day = parseISO(props.day);
  const dayName = DAYS[day.getDay()];
  const hours = props.openingHours[dayName];
  const open = hours?.f1?.inizio ?? "09:00";
  const close = hours?.f2?.fine || hours?.f1?.fine || "20:00";
  const [oh, om] = open.split(":").map(Number);
  const [ch, cm] = close.split(":").map(Number);
  // La griglia parte dall'orario di apertura del salone (es. 10:00) e arriva alla chiusura;
  // si allarga solo se un appuntamento del giorno cade fuori orario.
  // Minuti dall'inizio giornata nel fuso del salone (Europe/Rome): identici sul server (UTC) e nel browser, così niente differenze di rendering
  const minOf = (iso: string | Date) => romeMinutes(iso);
  const firstAppt = Math.min(...props.appointments.map((a) => minOf(a.startAt)), Infinity);
  const lastAppt = Math.max(...props.appointments.map((a) => minOf(a.endAt)), -Infinity);
  const startMin = Math.max(0, Math.min(oh * 60 + om, Number.isFinite(firstAppt) ? Math.floor(firstAppt / props.step) * props.step : Infinity));
  const endMin = Math.min(24 * 60, Math.max(ch * 60 + cm, Number.isFinite(lastAppt) ? Math.ceil(lastAppt / props.step) * props.step : -Infinity));
  const slotH = 22; // px per step
  const slots = Math.ceil((endMin - startMin) / props.step);
  const pxPerMin = slotH / props.step;

  const [editing, setEditing] = useState<Partial<Appt> & { startAt: string; operatorId: string } | null>(
    props.preselected ? { startAt: atRome(day, oh * 60 + om).toISOString(), operatorId: props.operators[0]?.id ?? "", clientId: props.preselected.id, clientName: props.preselected.name, services: [] } : null,
  );
  const [selected, setSelected] = useState<Appt | null>(null);
  // apre l'appuntamento richiesto da "Cerca appuntamento" (anche quando il giorno è già quello mostrato)
  useEffect(() => {
    if (props.openId) setSelected(props.appointments.find((a) => a.id === props.openId) ?? null);
  }, [props.openId, props.appointments]);
  const [pending, start] = useTransition();
  const go = (d: Date) => router.push(`/agenda?d=${format(d, "yyyy-MM-dd")}`);
  /**
   * Spostamento "tieni premuto e trascina" di una singola card (un servizio o servizi contigui), come WeGest:
   * dopo una breve pressione la card si stacca ingrandita, segue il dito/mouse e si rilascia in una casella
   * (orario + operatore) oppure su un giorno della striscia in alto. Funziona con mouse e touch.
   */
  type Drag = { id: string; indexes: number[]; name: string; services: string; color: string; w: number; h: number; dur: number; startMin: number; opId: string | null; x: number; y: number; target: { op: string; min: number } | { day: string } | null };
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
      const el = document.elementFromPoint(x, y) as HTMLElement | null;
      const cell = el?.closest<HTMLElement>("[data-op]");
      if (cell) return { op: cell.dataset.op!, min: Number(cell.dataset.min) };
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
      if ("op" in t) {
        when = atRome(day, t.min);
        opId = t.op;
        if (t.op === d.opId && t.min === d.startMin) return; // rilasciato dov'era
      } else {
        targetDay = parseISO(t.day);
        when = atRome(targetDay, d.startMin);
        opId = d.opId ?? props.operators[0]?.id ?? "";
        if (format(targetDay, "yyyy-MM-dd") === format(day, "yyyy-MM-dd")) return;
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
        if (targetDay) go(targetDay);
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

  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const ops = props.operators.filter((o) => !hidden.has(o.id));


  const byOp = useMemo(() => {
    const m = new Map<string, Appt[]>();
    for (const a of props.appointments) {
      if (a.status === "ANNULLATO") continue;
      const k = a.operatorId ?? "none";
      m.set(k, [...(m.get(k) ?? []), a]);
    }
    return m;
  }, [props.appointments]);

  const totals = useMemo(() => {
    const act = props.appointments.filter((a) => a.status !== "ANNULLATO");
    return { n: act.length, done: act.filter((a) => a.status === "COMPLETATO").length, lost: props.appointments.filter((a) => a.status === "NON_PRESENTATO").length };
  }, [props.appointments]);

  const onCellClick = (opId: string, minutes: number) => {
    const s = atRome(day, minutes);
    setEditing({ startAt: s.toISOString(), operatorId: opId, services: [] });
  };

  const isOff = (op: Op, min: number) => {
    const sh = op.shifts?.[dayName];
    if (!sh) return false;
    if (sh.stato === "assente") return true;
    if (!sh.f1?.inizio) return false;
    const [a, b] = sh.f1.inizio.split(":").map(Number);
    const [c, d] = sh.f1.fine.split(":").map(Number);
    return min < a * 60 + b || min >= c * 60 + d;
  };

  const nowMin = romeMinutes(new Date());

  return (
    <div className="-m-3 flex h-[calc(100dvh-53px)] flex-col sm:-m-4 sm:h-[calc(100dvh-61px)] lg:-m-6">
      {/* nastro mesi / giorni */}
      <DateStrip day={day} openingHours={props.openingHours} onPick={go} dragging={!!drag} overDay={drag?.target && "day" in drag.target ? drag.target.day : null} />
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
          <span className="sm:hidden">{format(day, "EEE d MMM", { locale: it })}</span>
          <span className="hidden sm:inline">{format(day, "EEEE d MMMM yyyy", { locale: it })}</span>
        </h1>
        <div className="ml-auto flex items-center gap-2 text-xs text-grey">
          <div className="hidden items-center gap-2 md:flex">
            <span className="badge bg-ivory text-stone">{totals.n} appuntamenti</span>
            <span className="badge bg-ok/10 text-ok">{totals.done} completati</span>
            {totals.lost > 0 && <span className="badge bg-danger/10 text-danger">{totals.lost} persi</span>}
          </div>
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
          <span className="hidden sm:block">
            <button onClick={() => window.print()} className="btn-ghost px-2">
              <Printer size={16} />
            </button>
          </span>
          <button onClick={() => setEditing({ startAt: atRome(day, oh * 60 + om).toISOString(), operatorId: ops[0]?.id ?? "", services: [] })} className="btn-primary px-3 py-1.5 text-xs sm:px-5">
            <Plus size={14} /> <span className="hidden sm:inline">Appuntamento</span><span className="sm:hidden">Nuovo</span>
          </button>
        </div>
      </div>

      {/* griglia */}
      <div className="relative flex-1 overflow-auto bg-white">
        <div className="agenda-grid min-w-max" style={{ ["--ops" as string]: ops.length, ["--slot-h" as string]: `${slotH}px` }}>
          <div className="sticky top-0 z-20 border-b border-sand bg-white" />
          {ops.map((o) => (
            <div key={o.id} className="sticky top-0 z-20 flex items-center justify-center gap-2 border-b border-l border-sand bg-white py-2 text-sm font-semibold uppercase tracking-wider">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: o.color ?? "#c9a75a" }} />
              {o.name}
            </div>
          ))}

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

          {ops.map((o) => (
            <div key={o.id} className="relative border-l border-ivory">
              {Array.from({ length: slots }).map((_, i) => {
                const m = startMin + i * props.step;
                const off = isOff(o, m);
                return (
                  <div
                    key={i}
                    data-op={o.id}
                    data-min={m}
                    onClick={() => !off && !suppressClick.current && onCellClick(o.id, m)}
                    className={`agenda-cell cursor-pointer ${m % 60 === 0 ? "hour" : ""} ${off ? "bg-[repeating-linear-gradient(135deg,transparent,transparent_6px,#efe9df_6px,#efe9df_8px)]" : "hover:bg-cream"} ${
                      drag?.target && "op" in drag.target && drag.target.op === o.id && m >= drag.target.min && m < drag.target.min + drag.dur ? "!bg-gold/40" : ""
                    }`}
                  />
                );
              })}
              {/* appuntamenti */}
              {(() => {
                const list = byOp.get(o.id) ?? [];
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
              {isToday(day) && nowMin >= startMin && nowMin <= endMin && (
                <div className="pointer-events-none absolute left-0 right-0 z-10 border-t-2 border-black/70" style={{ top: (nowMin - startMin) * pxPerMin }} />
              )}
            </div>
          ))}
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
            {drag.target && "op" in drag.target
              ? `${String(Math.floor(drag.target.min / 60)).padStart(2, "0")}:${String(drag.target.min % 60).padStart(2, "0")} · ${props.operators.find((o) => o.id === (drag.target as { op: string }).op)?.name ?? ""}`
              : drag.target && "day" in drag.target
                ? format(parseISO(drag.target.day), "EEE d MMM", { locale: it })
                : "trascina su una casella"}
          </p>
        </div>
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
                  setEditing({ ...selected, operatorId: selected.operatorId ?? ops[0]?.id ?? "" });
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
  onClose,
  onSaved,
}: {
  value: Partial<Appt> & { startAt: string; operatorId: string };
  operators: Op[];
  services: Svc[];
  onClose: () => void;
  onSaved: () => void;
}) {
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
                      <span className="shrink-0 text-grey">
                        {fmt(from)}–{fmt(to)}
                        {s.operatorMin < s.duration && <span className="ml-1 rounded bg-white px-1 text-[10px]">posa {s.duration - s.operatorMin}′</span>}
                      </span>
                    </li>
                  );
                });
              })()}
            </ol>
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
