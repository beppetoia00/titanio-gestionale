"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addDays, format, parseISO, setHours, setMinutes, differenceInMinutes, isToday } from "date-fns";
import { it } from "date-fns/locale";
import { ChevronLeft, ChevronRight, Plus, X, Printer } from "lucide-react";
import { ClientSearch } from "@/components/ClientSearch";
import { DateStrip } from "@/components/agenda/DateStrip";
import { AppointmentSearch } from "@/components/agenda/AppointmentSearch";
import { saveAppointment, moveAppointment, setAppointmentStatus, deleteAppointment } from "@/lib/actions/agenda";
import type { AppointmentStatus } from "@/generated/prisma/client";

type Hours = Record<string, { stato: string; f1?: { inizio: string; fine: string }; f2?: { inizio: string; fine: string } }>;
type Op = { id: string; name: string; color: string | null; shifts: Record<string, { stato: string; f1?: { inizio: string; fine: string } }> | null };
type Svc = { id: string; name: string; duration: number; price: number; color: string | null; category: string };
type Appt = {
  id: string;
  clientId: string | null;
  clientName: string;
  clientMobile: string | null;
  isNew?: boolean; // primo appuntamento in assoluto del cliente
  clientNote: string | null;
  blacklist?: boolean; // solo admin: cliente in blacklist
  operatorId: string | null;
  startAt: string;
  endAt: string;
  status: AppointmentStatus;
  notes: string | null;
  color: string | null;
  reminderSentAt: string | null;
  services: { id: string | null; name: string; duration: number }[];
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
  const minOf = (iso: string) => {
    const d = new Date(iso);
    return d.getHours() * 60 + d.getMinutes();
  };
  const firstAppt = Math.min(...props.appointments.map((a) => minOf(a.startAt)), Infinity);
  const lastAppt = Math.max(...props.appointments.map((a) => minOf(a.endAt)), -Infinity);
  const startMin = Math.max(0, Math.min(oh * 60 + om, Number.isFinite(firstAppt) ? Math.floor(firstAppt / props.step) * props.step : Infinity));
  const endMin = Math.min(24 * 60, Math.max(ch * 60 + cm, Number.isFinite(lastAppt) ? Math.ceil(lastAppt / props.step) * props.step : -Infinity));
  const slotH = 22; // px per step
  const slots = Math.ceil((endMin - startMin) / props.step);
  const pxPerMin = slotH / props.step;

  const [editing, setEditing] = useState<Partial<Appt> & { startAt: string; operatorId: string } | null>(
    props.preselected ? { startAt: setMinutes(setHours(day, oh), om).toISOString(), operatorId: props.operators[0]?.id ?? "", clientId: props.preselected.id, clientName: props.preselected.name, services: [] } : null,
  );
  const [selected, setSelected] = useState<Appt | null>(null);
  // apre l'appuntamento richiesto da "Cerca appuntamento" (anche quando il giorno è già quello mostrato)
  useEffect(() => {
    if (props.openId) setSelected(props.appointments.find((a) => a.id === props.openId) ?? null);
  }, [props.openId, props.appointments]);
  const [dragging, setDragging] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const ops = props.operators.filter((o) => !hidden.has(o.id));

  const go = (d: Date) => router.push(`/agenda?d=${format(d, "yyyy-MM-dd")}`);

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
    const s = setMinutes(setHours(day, 0), minutes);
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

  const nowMin = new Date().getHours() * 60 + new Date().getMinutes();

  return (
    <div className="-m-3 flex h-[calc(100dvh-53px)] flex-col sm:-m-4 sm:h-[calc(100dvh-61px)] lg:-m-6">
      {/* nastro mesi / giorni */}
      <DateStrip day={day} openingHours={props.openingHours} onPick={go} />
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
          <button onClick={() => setEditing({ startAt: setMinutes(setHours(day, oh), om).toISOString(), operatorId: ops[0]?.id ?? "", services: [] })} className="btn-primary px-3 py-1.5 text-xs sm:px-5">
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
                    onClick={() => !off && onCellClick(o.id, m)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (!dragging) return;
                      const s = setMinutes(setHours(day, 0), m);
                      start(async () => {
                        await moveAppointment(dragging, s.toISOString(), o.id);
                        router.refresh();
                      });
                      setDragging(null);
                    }}
                    className={`agenda-cell cursor-pointer ${m % 60 === 0 ? "hour" : ""} ${off ? "bg-[repeating-linear-gradient(135deg,transparent,transparent_6px,#efe9df_6px,#efe9df_8px)]" : "hover:bg-cream"}`}
                  />
                );
              })}
              {/* appuntamenti */}
              {(byOp.get(o.id) ?? []).map((a) => {
                const s = parseISO(a.startAt);
                const e = parseISO(a.endAt);
                const top = (s.getHours() * 60 + s.getMinutes() - startMin) * pxPerMin;
                const h = Math.max(slotH, differenceInMinutes(e, s) * pxPerMin);
                const done = a.status === "COMPLETATO";
                const bg = a.blacklist ? "#000000" : done ? "#c8c8c8" : a.color ?? o.color ?? "#c9a75a";
                return (
                  <div
                    key={a.id}
                    draggable
                    onDragStart={() => setDragging(a.id)}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      setSelected(a);
                    }}
                    className="absolute left-0.5 right-0.5 cursor-pointer overflow-hidden rounded-md px-2 py-1 text-xs text-white shadow-sm transition hover:brightness-95"
                    style={{ top, height: h - 2, background: bg }}
                    title={`${a.clientName}${a.isNew ? " (nuovo cliente)" : ""}${a.blacklist ? " · BLACKLIST" : ""} · ${a.services.map((x) => x.name).join(", ")}`}
                  >
                    <p className="flex items-center gap-1 truncate font-semibold capitalize drop-shadow">
                      {a.isNew && <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-gold ring-2 ring-white/90" aria-label="Nuovo cliente" />}
                      <span className="truncate">{a.clientName}</span>
                      {a.blacklist && <span className="ml-auto shrink-0 rounded bg-danger/20 px-1 text-[9px] font-black uppercase tracking-widest text-red-500">Blacklist</span>}
                    </p>
                    <p className="truncate opacity-90">{a.services.map((x) => x.name).join(", ")}</p>
                    {a.status === "IN_LAVORAZIONE" && <span className="absolute right-1 top-1 h-2 w-2 animate-pulse rounded-full bg-white" />}
                  </div>
                );
              })}
              {isToday(day) && nowMin >= startMin && nowMin <= endMin && (
                <div className="pointer-events-none absolute left-0 right-0 z-10 border-t-2 border-black/70" style={{ top: (nowMin - startMin) * pxPerMin }} />
              )}
            </div>
          ))}
        </div>
      </div>

      {selected && (
        <Modal onClose={() => setSelected(null)} title={`Appuntamento di ${selected.clientName}`}>
          <div className="space-y-3 text-sm">
            <p>
              <b>{format(parseISO(selected.startAt), "EEEE d MMMM · HH:mm", { locale: it })}</b> – {format(parseISO(selected.endAt), "HH:mm")} ·{" "}
              {props.operators.find((o) => o.id === selected.operatorId)?.name}
            </p>
            <p>{selected.services.map((s) => s.name).join(", ")}</p>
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

  const chosen = svc.map((id) => services.find((s) => s.id === id)!).filter(Boolean);
  const total = chosen.reduce((a, s) => a + s.duration, 0);
  const price = chosen.reduce((a, s) => a + s.price, 0);
  const cats = useMemo(() => {
    const m = new Map<string, Svc[]>();
    for (const s of services) if (!q || s.name.toLowerCase().includes(q.toLowerCase())) m.set(s.category, [...(m.get(s.category) ?? []), s]);
    return [...m.entries()];
  }, [services, q]);

  const submit = () => {
    if (!svc.length) return setErr("Seleziona almeno un servizio");
    if (!clientId && !clientName.trim()) return setErr("Scegli un cliente o scrivi un nome");
    setErr("");
    start(async () => {
      await saveAppointment({
        id: value.id,
        clientId,
        clientName: clientId ? null : clientName,
        operatorId,
        startAt: new Date(`${date}T${time}:00`).toISOString(),
        serviceIds: svc,
        notes,
        color: color || null,
        status: value.status,
        sendConfirmation: sendConf,
      });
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
              <>
                <ClientSearch placeholder="Cerca cliente…" onPick={(c) => { setClientId(c.id); setClientName(`${c.lastName} ${c.firstName}`); }} />
                <input className="input mt-2" placeholder="…oppure nome senza scheda" value={clientName} onChange={(e) => setClientName(e.target.value)} />
              </>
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
                        {s.duration}′ · {s.price.toFixed(0)}€
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          <p className="mt-2 text-xs text-grey">
            Durata totale <b>{total} min</b> · Totale listino <b>{price.toFixed(2)} €</b>
          </p>
        </div>
      </div>
      {err && <p className="mt-3 text-sm text-danger">{err}</p>}
      <div className="mt-4 flex justify-end gap-2">
        <button className="btn-ghost" onClick={onClose}>
          Annulla
        </button>
        <button className="btn-primary" disabled={pending} onClick={submit}>
          {value.id ? "Aggiorna appuntamento" : "Aggiungi appuntamento"}
        </button>
      </div>
    </Modal>
  );
}
