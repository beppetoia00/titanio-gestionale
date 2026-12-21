"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { format, parseISO } from "date-fns";
import { Trash2, Percent, CheckCircle2 } from "lucide-react";
import { ClientSearch } from "@/components/ClientSearch";
import { checkout, type CartLine } from "@/lib/actions/cassa";
import type { PaymentMethod, DocumentType } from "@/generated/prisma/client";

type Svc = { id: string; name: string; price: number; category: string; points: boolean };
type Prd = { id: string; name: string; price: number; category: string; stock: number; barcode: string | null };
type InProg = { id: string; clientId: string | null; clientName: string; operatorId: string | null; time: string; status: string; services: { id: string | null; name: string; price: number }[] };
type Initial = {
  clientId: string;
  clientName: string;
  credit: number;
  suspended: number;
  subscriptions: { id: string; name: string; serviceIds: string[] }[];
  appointmentId: string | null;
  operatorId: string | null;
  services: { id: string | null; name: string; price: number }[];
  showNote: string | null;
};

const eur = (n: number) => n.toLocaleString("it-IT", { style: "currency", currency: "EUR" });
const r2 = (n: number) => Math.round(n * 100) / 100;

export function Cassa({
  role,
  operators,
  services,
  products,
  inProgress,
  initial,
}: {
  role: "ADMIN" | "STAFF";
  operators: { id: string; name: string }[];
  services: Svc[];
  products: Prd[];
  inProgress: InProg[];
  initial: Initial | null;
}) {
  const router = useRouter();
  const [client, setClient] = useState<{ id: string | null; name: string } | null>(initial ? { id: initial.clientId, name: initial.clientName } : null);
  const [appointmentId] = useState(initial?.appointmentId ?? null);
  const [defaultOp, setDefaultOp] = useState(initial?.operatorId ?? operators[0]?.id ?? "");
  const [lines, setLines] = useState<CartLine[]>(() =>
    (initial?.services ?? []).map((s) => {
      const full = services.find((x) => x.id === s.id);
      const price = full?.price ?? s.price;
      return { type: "SERVIZIO", refId: s.id, name: s.name, operatorId: initial?.operatorId ?? operators[0]?.id, quantity: 1, listPrice: price, discountPct: 0, price };
    }),
  );
  const [tab, setTab] = useState<"servizi" | "prodotti" | "frequenti">("servizi");
  const [q, setQ] = useState("");
  const [discount, setDiscount] = useState(0);
  const [payments, setPayments] = useState<{ method: PaymentMethod; amount: number }[]>([]);
  const [doc, setDoc] = useState<DocumentType>("NESSUNO");
  const [notes, setNotes] = useState("");
  const [received, setReceived] = useState("");
  const [done, setDone] = useState<{ number: number } | null>(null);
  const [pending, start] = useTransition();
  const [err, setErr] = useState("");

  const subtotal = r2(lines.reduce((a, l) => a + l.price, 0));
  const total = r2(Math.max(0, subtotal - discount));
  const paid = r2(payments.reduce((a, p) => a + p.amount, 0));
  const remaining = r2(total - paid);
  const change = received ? r2(Number(received.replace(",", ".")) - total) : 0;

  const addLine = (l: CartLine) => setLines((ls) => [...ls, l]);
  const addService = (s: Svc) => addLine({ type: "SERVIZIO", refId: s.id, name: s.name, operatorId: defaultOp, quantity: 1, listPrice: s.price, discountPct: 0, price: s.price });
  const addProduct = (p: Prd) => addLine({ type: "PRODOTTO", refId: p.id, name: p.name, operatorId: defaultOp, quantity: 1, listPrice: p.price, discountPct: 0, price: p.price });
  const update = (i: number, patch: Partial<CartLine>) =>
    setLines((ls) =>
      ls.map((l, j) => {
        if (j !== i) return l;
        const n = { ...l, ...patch };
        if (patch.quantity !== undefined || patch.discountPct !== undefined || patch.listPrice !== undefined) {
          n.price = r2(n.listPrice * n.quantity * (1 - n.discountPct / 100));
        }
        return n;
      }),
    );

  const methods: PaymentMethod[] = role === "ADMIN" ? ["CONTANTI", "BANCOMAT", "CARTA", "ALTRO", "CREDITO"] : ["CONTANTI", "BANCOMAT", "CARTA", "ALTRO", "CREDITO"];
  const payAll = (m: PaymentMethod) => setPayments([{ method: m, amount: total }]);
  const addPayment = (m: PaymentMethod) => {
    if (remaining <= 0) return;
    setPayments((p) => [...p, { method: m, amount: remaining }]);
  };

  const filtered = useMemo(() => {
    const t = q.toLowerCase();
    if (tab === "prodotti") return { items: products.filter((p) => !t || p.name.toLowerCase().includes(t) || p.barcode?.includes(t)), kind: "p" as const };
    return { items: services.filter((s) => !t || s.name.toLowerCase().includes(t)), kind: "s" as const };
  }, [tab, q, services, products]);

  const grouped = useMemo(() => {
    const m = new Map<string, (Svc | Prd)[]>();
    for (const i of filtered.items) m.set(i.category, [...(m.get(i.category) ?? []), i]);
    return [...m.entries()];
  }, [filtered]);

  const submit = () => {
    if (!lines.length) return setErr("Aggiungi almeno un servizio o prodotto");
    if (lines.some((l) => !l.operatorId)) return setErr("Seleziona un operatore per ogni riga");
    if (remaining > 0 && !client?.id) return setErr("Il sospeso richiede un cliente con scheda");
    setErr("");
    start(async () => {
      const points = client?.id ? Math.floor(total) : 0;
      const res = await checkout({
        clientId: client?.id ?? null,
        appointmentId,
        lines,
        payments,
        discount,
        documentType: doc,
        notes,
        suspended: remaining > 0 ? remaining : 0,
        pointsToAdd: lines.some((l) => services.find((s) => s.id === l.refId)?.points) ? points : 0,
      });
      setDone({ number: res.number });
    });
  };

  if (done) {
    return (
      <div className="card mx-auto max-w-lg p-10 text-center">
        <CheckCircle2 size={56} className="mx-auto text-ok" />
        <h2 className="mt-4 text-3xl">Pagamento effettuato</h2>
        <p className="mt-1 text-grey">
          Passaggio cassa n. {done.number} · {eur(total)}
        </p>
        <div className="mt-6 flex justify-center gap-2">
          <button className="btn-outline" onClick={() => window.print()}>
            Stampa ricevuta
          </button>
          <button className="btn-primary" onClick={() => { setDone(null); setLines([]); setPayments([]); setClient(null); setDiscount(0); router.replace("/cassa"); router.refresh(); }}>
            Nuovo passaggio
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-4 xl:grid-cols-[280px_1fr_380px]">
      {/* colonna sinistra: clienti in lavorazione */}
      <aside className="card p-4">
        <h2 className="mb-3 text-xl">Clienti in lavorazione</h2>
        <ul className="space-y-2 text-sm">
          {inProgress.length === 0 && <li className="text-grey">Nessun cliente in attesa.</li>}
          {inProgress.map((a) => (
            <li key={a.id}>
              <button
                onClick={() => router.push(`/cassa?appuntamento=${a.id}`)}
                className={`w-full rounded-xl border px-3 py-2 text-left hover:border-gold ${appointmentId === a.id ? "border-gold bg-gold/10" : "border-ivory"}`}
              >
                <p className="font-medium capitalize">{a.clientName}</p>
                <p className="text-xs text-grey">
                  {format(parseISO(a.time), "HH:mm")} · {a.services.length} servizi · {a.status.toLowerCase().replace("_", " ")}
                </p>
              </button>
            </li>
          ))}
        </ul>
      </aside>

      {/* centro: catalogo */}
      <section className="card flex flex-col p-4">
        <div className="mb-3 flex flex-wrap items-center gap-3">
          {client ? (

            <div className="flex flex-1 items-center justify-between rounded-xl border border-gold bg-gold/10 px-4 py-2">
              <div>
                <p className="font-semibold capitalize">{client.name}</p>
                {initial && client.id === initial.clientId && (
                  <p className="text-xs text-grey">
                    credito {eur(initial.credit)} · sospeso {eur(initial.suspended)}
                    {initial.subscriptions.length > 0 && ` · ${initial.subscriptions.length} abbonamenti attivi`}
                  </p>
                )}
              </div>
              <button className="text-xs underline" onClick={() => setClient(null)}>
                cambia
              </button>
            </div>
          ) : (
            <div className="flex-1">
              <ClientSearch placeholder="Cerca un cliente da inserire in lavorazione…" onPick={(c) => router.push(`/cassa?cliente=${c.id}`)} />
            </div>
          )}
          <select className="input w-full sm:w-44" value={defaultOp} onChange={(e) => setDefaultOp(e.target.value)}>
            {operators.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </div>
        {initial?.showNote && client?.id === initial.clientId && <p className="mb-3 rounded-xl bg-gold/15 px-4 py-2 text-sm">📝 {initial.showNote}</p>}
        <div className="mb-3 flex items-center gap-1">
          {(["servizi", "prodotti"] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)} className={`tab capitalize ${tab === t ? "tab-active" : ""}`}>
              {t}
            </button>
          ))}
          <input className="input ml-auto w-36 py-1.5 sm:w-64" placeholder={`Cerca ${tab}…`} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="max-h-[60vh] flex-1 overflow-auto">
          {grouped.map(([cat, items]) => (
            <div key={cat} className="mb-3">
              <p className="mb-1 text-[10px] uppercase tracking-wider text-grey">{cat}</p>
              <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
                {items.map((i) => (
                  <button
                    key={i.id}
                    onClick={() => ("stock" in i ? addProduct(i) : addService(i))}
                    className="rounded-xl border border-ivory px-3 py-2 text-left text-sm transition hover:border-gold hover:bg-cream"
                  >
                    <p className="line-clamp-2 font-medium">{i.name}</p>
                    <p className="text-xs text-grey">
                      {eur(i.price)}
                      {"stock" in i && <span className={i.stock <= 0 ? "text-danger" : ""}> · {i.stock} pz</span>}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* destra: scontrino */}
      <section className="card flex flex-col p-4">
        <h2 className="mb-2 text-xl">Scontrino</h2>
        <div className="max-h-[38vh] flex-1 space-y-2 overflow-auto">
          {lines.length === 0 && <p className="text-sm text-grey">Seleziona servizi o prodotti.</p>}
          {lines.map((l, i) => (
            <div key={i} className="rounded-xl border border-ivory p-2 text-sm">
              <div className="flex items-start justify-between gap-2">
                <p className="font-medium">{l.name}</p>
                <button onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} className="text-grey hover:text-danger">
                  <Trash2 size={14} />
                </button>
              </div>
              <div className="mt-1 grid grid-cols-4 gap-1 text-xs">
                <select className="input py-1" value={l.operatorId ?? ""} onChange={(e) => update(i, { operatorId: e.target.value })}>
                  {operators.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
                <input type="number" min={1} className="input py-1" value={l.quantity} onChange={(e) => update(i, { quantity: Math.max(1, Number(e.target.value)) })} title="Quantità" />
                <input type="number" min={0} max={100} className="input py-1" value={l.discountPct} onChange={(e) => update(i, { discountPct: Number(e.target.value) })} title="Sconto %" />
                <input type="number" step="0.5" className="input py-1 text-right" value={l.price} onChange={(e) => update(i, { price: Number(e.target.value) })} title="Prezzo applicato" />
              </div>
              <label className="mt-1 flex items-center gap-1 text-[11px] text-grey">
                <input type="checkbox" checked={!!l.proposal} onChange={(e) => update(i, { proposal: e.target.checked })} /> proposta dell&apos;operatore
              </label>
            </div>
          ))}
        </div>

        <div className="mt-3 space-y-1 border-t border-ivory pt-3 text-sm">
          <Row label="Totale servizi" v={eur(lines.filter((l) => l.type === "SERVIZIO").reduce((a, l) => a + l.price, 0))} />
          <Row label="Totale prodotti" v={eur(lines.filter((l) => l.type === "PRODOTTO").reduce((a, l) => a + l.price, 0))} />
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1 text-grey">
              <Percent size={12} /> Sconto sul totale
            </span>
            <input type="number" step="0.5" className="input w-24 py-1 text-right" value={discount} onChange={(e) => { setDiscount(Number(e.target.value)); setPayments([]); }} />
          </div>
          <div className="flex items-center justify-between text-lg font-semibold">
            <span>Totale scontrino</span>
            <span>{eur(total)}</span>
          </div>
        </div>

        <div className="mt-3">
          <p className="label">Metodo di pagamento</p>
          <div className="grid grid-cols-3 gap-1.5">
            {methods.map((m) => (
              <button key={m} onClick={() => (payments.length ? addPayment(m) : payAll(m))} className="btn-outline py-1.5 text-xs capitalize">
                {m.toLowerCase()}
              </button>
            ))}
          </div>
          {payments.length > 0 && (
            <ul className="mt-2 space-y-1 text-sm">
              {payments.map((p, i) => (
                <li key={i} className="flex items-center justify-between gap-2">
                  <span className="capitalize">{p.method.toLowerCase()}</span>
                  <input type="number" step="0.5" className="input w-28 py-1 text-right" value={p.amount} onChange={(e) => setPayments((ps) => ps.map((x, j) => (j === i ? { ...x, amount: Number(e.target.value) } : x)))} />
                  <button onClick={() => setPayments((ps) => ps.filter((_, j) => j !== i))} className="text-grey hover:text-danger">
                    <Trash2 size={14} />
                  </button>
                </li>
              ))}
              {remaining > 0 && <li className="text-warn">Residuo {eur(remaining)} → sospeso</li>}
              {remaining < 0 && <li className="text-danger">Pagato più del totale ({eur(-remaining)})</li>}
            </ul>
          )}
          {payments.some((p) => p.method === "CONTANTI") && (
            <div className="mt-2 flex items-center justify-between text-sm">
              <span className="text-grey">Importo ricevuto</span>
              <input className="input w-28 py-1 text-right" value={received} onChange={(e) => setReceived(e.target.value)} placeholder="0,00" />
              {received && <span className="w-24 text-right">resto {eur(Math.max(0, change))}</span>}
            </div>
          )}
        </div>

        <div className="mt-3 grid grid-cols-3 gap-1.5">
          {(["NESSUNO", "SCONTRINO", "FATTURA"] as DocumentType[]).map((d) => (
            <button key={d} onClick={() => setDoc(d)} className={`rounded-full border px-2 py-1 text-xs capitalize ${doc === d ? "border-black bg-black text-white" : "border-sand"}`}>
              {d === "NESSUNO" ? "Nessun doc." : d.toLowerCase()}
            </button>
          ))}
        </div>
        <input className="input mt-2 py-1.5 text-xs" placeholder="Nota sul pagamento (non stampata)" value={notes} onChange={(e) => setNotes(e.target.value)} />
        {err && <p className="mt-2 text-sm text-danger">{err}</p>}
        <div className="mt-3 flex gap-2">
          <button className="btn-ghost flex-1" onClick={() => { setLines([]); setPayments([]); setDiscount(0); }}>
            Annulla
          </button>
          <button className="btn-primary flex-[2]" disabled={pending || !lines.length} onClick={submit}>
            {pending ? "Attendere…" : remaining > 0 && payments.length ? "Completa con sospeso" : "Procedi al pagamento"}
          </button>
        </div>
      </section>
    </div>
  );
}

const Row = ({ label, v }: { label: string; v: string }) => (
  <div className="flex justify-between text-grey">
    <span>{label}</span>
    <span>{v}</span>
  </div>
);
