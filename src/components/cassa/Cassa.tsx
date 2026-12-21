"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { format, parseISO } from "date-fns";
import { Trash2, Percent, CheckCircle2, Plus, Search, X, LayoutGrid, Receipt } from "lucide-react";
import { ClientSearch } from "@/components/ClientSearch";
import { checkout, updateSale, type CartLine } from "@/lib/actions/cassa";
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
  appointmentTime?: string | null;
  operatorId: string | null;
  services: { id: string | null; name: string; price: number }[];
  showNote: string | null;
  /** passaggio già chiuso da correggere: righe e pagamenti precompilati */
  edit?: { saleId: string; number: number; lines: CartLine[]; payments: { method: PaymentMethod; amount: number }[]; discount: number; documentType: DocumentType; notes: string } | null;
};

const eur = (n: number) => n.toLocaleString("it-IT", { style: "currency", currency: "EUR" });
const r2 = (n: number) => Math.round(n * 100) / 100;
const METHOD_LABEL: Record<PaymentMethod, string> = { CONTANTI: "Contanti", BANCOMAT: "Bancomat", CARTA: "Carta", ALTRO: "Altro", CREDITO: "Credito cliente" } as Record<PaymentMethod, string>;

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
  const edit = initial?.edit ?? null;
  const [client, setClient] = useState<{ id: string | null; name: string } | null>(initial ? { id: initial.clientId || null, name: initial.clientName } : null);
  const [appointmentId] = useState(initial?.appointmentId ?? null);
  const [defaultOp, setDefaultOp] = useState(initial?.operatorId ?? operators[0]?.id ?? "");
  const [lines, setLines] = useState<CartLine[]>(() =>
    edit
      ? edit.lines
      : (initial?.services ?? []).map((s) => {
      const full = services.find((x) => x.id === s.id) ?? services.find((x) => x.name.toLowerCase() === s.name.toLowerCase());
      const price = full?.price ?? s.price;
      return { type: "SERVIZIO", refId: full?.id ?? s.id, name: full?.name ?? s.name, operatorId: initial?.operatorId ?? operators[0]?.id, quantity: 1, listPrice: price, discountPct: 0, price };
        }),
  );
  // "conto": schermata di chiusura conto (da agenda / cliente), "cassa": vista completa con catalogo
  const [view, setView] = useState<"conto" | "cassa">(initial ? "conto" : "cassa");
  const [picker, setPicker] = useState<null | "servizi" | "prodotti">(null);
  const [tab, setTab] = useState<"servizi" | "prodotti">("servizi");
  const [q, setQ] = useState("");
  const [discount, setDiscount] = useState(edit?.discount ?? 0);
  const [payments, setPayments] = useState<{ method: PaymentMethod; amount: number }[]>(edit?.payments ?? []);
  const [doc, setDoc] = useState<DocumentType>(edit?.documentType ?? "NESSUNO");
  const [notes, setNotes] = useState(edit?.notes ?? "");
  const [received, setReceived] = useState("");
  const [done, setDone] = useState<{ id: string; number: number; edited?: boolean } | null>(null);
  const [pending, start] = useTransition();
  const [err, setErr] = useState("");

  const subtotal = r2(lines.reduce((a, l) => a + l.price, 0));
  const total = r2(Math.max(0, subtotal - discount));
  const paid = r2(payments.reduce((a, p) => a + p.amount, 0));
  const remaining = r2(total - paid);
  const change = received ? r2(Number(received.replace(",", ".")) - total) : 0;

  const addLine = (l: CartLine) => {
    setLines((ls) => [...ls, l]);
    setPayments([]);
  };
  const addService = (s: Svc) => addLine({ type: "SERVIZIO", refId: s.id, name: s.name, operatorId: defaultOp, quantity: 1, listPrice: s.price, discountPct: 0, price: s.price });
  const addProduct = (p: Prd) => addLine({ type: "PRODOTTO", refId: p.id, name: p.name, operatorId: defaultOp, quantity: 1, listPrice: p.price, discountPct: 0, price: p.price });
  const removeLine = (i: number) => {
    setLines((ls) => ls.filter((_, j) => j !== i));
    setPayments([]);
  };
  const update = (i: number, patch: Partial<CartLine>) => {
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
    if (patch.price !== undefined || patch.quantity !== undefined || patch.discountPct !== undefined || patch.listPrice !== undefined) setPayments([]);
  };
  /** cambia il servizio/prodotto di una riga mantenendo operatore e quantità */
  const swapRef = (i: number, id: string) => {
    const l = lines[i];
    if (l.type === "SERVIZIO") {
      const s = services.find((x) => x.id === id);
      if (s) update(i, { refId: s.id, name: s.name, listPrice: s.price, discountPct: 0 });
    } else {
      const p = products.find((x) => x.id === id);
      if (p) update(i, { refId: p.id, name: p.name, listPrice: p.price, discountPct: 0 });
    }
  };

  const methods: PaymentMethod[] = ["CONTANTI", "BANCOMAT", "CARTA", "ALTRO", "CREDITO"];
  const payAll = (m: PaymentMethod) => setPayments([{ method: m, amount: total }]);
  const addPayment = (m: PaymentMethod) => {
    if (remaining <= 0) return;
    setPayments((p) => [...p, { method: m, amount: remaining }]);
  };

  const submit = () => {
    if (!lines.length) return setErr("Aggiungi almeno un servizio o prodotto");
    if (lines.some((l) => !l.operatorId)) return setErr("Seleziona un operatore per ogni riga");
    if (!payments.length) return setErr("Scegli la modalità di pagamento");
    if (remaining > 0 && !client?.id) return setErr("Il sospeso richiede un cliente con scheda");
    setErr("");
    start(async () => {
      const points = client?.id ? Math.floor(total) : 0;
      const input = {
        clientId: client?.id ?? null,
        appointmentId,
        lines,
        payments,
        discount,
        documentType: doc,
        notes,
        suspended: remaining > 0 ? remaining : 0,
        pointsToAdd: lines.some((l) => services.find((s) => s.id === l.refId)?.points) ? points : 0,
      };
      try {
        const res = edit ? await updateSale(edit.saleId, input) : await checkout(input);
        setDone({ id: res.id, number: res.number, edited: !!edit });
      } catch (e) {
        setErr((e as Error).message || "Errore durante il salvataggio. Riprova.");
      }
    });
  };

  if (done) {
    return (
      <div className="card mx-auto max-w-lg p-10 text-center">
        <CheckCircle2 size={56} className="mx-auto text-ok" />
        <h2 className="mt-4 text-3xl">{done.edited ? "Passaggio aggiornato" : "Pagamento effettuato"}</h2>
        <p className="mt-1 text-grey">
          Passaggio cassa n. {done.number} · {eur(total)}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button className="btn-outline" onClick={() => window.print()}>
            Stampa ricevuta
          </button>
          <button className="btn-outline" onClick={() => window.location.assign(`/cassa?modifica=${done.id}`)}>
            Modifica passaggio
          </button>
          {appointmentId && (
            <button className="btn-outline" onClick={() => router.push("/agenda")}>
              Torna in agenda
            </button>
          )}
          <button className="btn-primary" onClick={() => { setDone(null); setLines([]); setPayments([]); setClient(null); setDiscount(0); router.replace("/cassa"); router.refresh(); }}>
            Nuovo passaggio
          </button>
        </div>
      </div>
    );
  }

  /* ------------------------------------------------------------- blocchi riutilizzati */
  const clientBox = client ? (
    <div className="flex flex-1 items-center justify-between gap-3 rounded-xl border border-gold bg-gold/10 px-4 py-2">
      <div className="min-w-0">
        <p className="truncate font-semibold capitalize">{client.name}</p>
        {initial && client.id === initial.clientId && (
          <p className="text-xs text-grey">
            {initial.appointmentTime && <>appuntamento delle {format(parseISO(initial.appointmentTime), "HH:mm")} · </>}
            credito {eur(initial.credit)} · sospeso {eur(initial.suspended)}
            {initial.subscriptions.length > 0 && ` · ${initial.subscriptions.length} abbonamenti attivi`}
          </p>
        )}
      </div>
      <button className="shrink-0 text-xs underline" onClick={() => setClient(null)}>
        cambia
      </button>
    </div>
  ) : (
    <div className="flex-1">
      <ClientSearch placeholder="Cerca un cliente da inserire in lavorazione…" onPick={(c) => router.push(`/cassa?cliente=${c.id}`)} />
    </div>
  );

  const paymentBox = (
    <>
      <div className="mt-3 space-y-1 border-t border-ivory pt-3 text-sm">
        <Row label="Totale servizi" v={eur(lines.filter((l) => l.type === "SERVIZIO").reduce((a, l) => a + l.price, 0))} />
        <Row label="Totale prodotti" v={eur(lines.filter((l) => l.type === "PRODOTTO").reduce((a, l) => a + l.price, 0))} />
        {/* sconto: si può scrivere la percentuale, l'importo in euro o direttamente il totale finale; gli altri due si aggiornano da soli */}
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1 text-grey">
            <Percent size={12} /> Sconto
          </span>
          <span className="flex items-center gap-1.5">
            <input
              type="number"
              step="1"
              min={0}
              max={100}
              aria-label="Sconto in percentuale"
              className="input w-20 py-1 text-right"
              value={subtotal ? Math.round((discount / subtotal) * 1000) / 10 : 0}
              onChange={(e) => {
                const pct = Math.min(100, Math.max(0, Number(e.target.value) || 0));
                setDiscount(r2((subtotal * pct) / 100));
                setPayments([]);
              }}
            />
            <span className="text-xs text-grey">%</span>
            <input
              type="number"
              step="0.5"
              min={0}
              max={subtotal}
              aria-label="Sconto in euro"
              className="input w-24 py-1 text-right"
              value={discount}
              onChange={(e) => {
                setDiscount(Math.min(subtotal, Math.max(0, Number(e.target.value) || 0)));
                setPayments([]);
              }}
            />
            <span className="text-xs text-grey">€</span>
          </span>
        </div>
        <div className="flex items-center justify-between gap-2 text-lg font-semibold">
          <span>Totale conto</span>
          <span className="flex items-center gap-1.5">
            <input
              type="number"
              step="0.5"
              min={0}
              max={subtotal}
              aria-label="Totale conto (modificabile)"
              title="Scrivi il totale finale: lo sconto si calcola da solo"
              className="input w-28 py-1 text-right text-lg font-semibold tabular-nums"
              value={total}
              onChange={(e) => {
                const t = Math.min(subtotal, Math.max(0, Number(e.target.value) || 0));
                setDiscount(r2(subtotal - t));
                setPayments([]);
              }}
            />
            <span className="text-base">€</span>
          </span>
        </div>
      </div>

      <div className="mt-3">
        <p className="label">Modalità di pagamento</p>
        <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">
          {methods.map((m) => {
            const active = payments.some((p) => p.method === m);
            return (
              <button key={m} onClick={() => (payments.length ? addPayment(m) : payAll(m))} className={`rounded-full border px-2 py-1.5 text-xs ${active ? "border-black bg-black text-white" : "border-sand hover:border-gold"}`}>
                {METHOD_LABEL[m] ?? m}
              </button>
            );
          })}
        </div>
        <p className="mt-1 text-[11px] text-grey">Tocca una modalità per pagare tutto; toccane un&apos;altra per dividere il conto.</p>
        {payments.length > 0 && (
          <ul className="mt-2 space-y-1 text-sm">
            {payments.map((p, i) => (
              <li key={i} className="flex items-center justify-between gap-2">
                <span>{METHOD_LABEL[p.method] ?? p.method}</span>
                <input type="number" step="0.5" className="input w-28 py-1 text-right" value={p.amount} onChange={(e) => setPayments((ps) => ps.map((x, j) => (j === i ? { ...x, amount: Number(e.target.value) } : x)))} />
                <button onClick={() => setPayments((ps) => ps.filter((_, j) => j !== i))} className="text-grey hover:text-danger" aria-label="Rimuovi pagamento">
                  <Trash2 size={14} />
                </button>
              </li>
            ))}
            {remaining > 0 && <li className="text-warn">Residuo {eur(remaining)} → resta in sospeso sulla scheda cliente</li>}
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
          Svuota
        </button>
        <button className="btn-primary flex-[2]" disabled={pending || !lines.length} onClick={submit}>
          {pending ? "Attendere…" : edit ? "Salva modifiche" : remaining > 0 && payments.length ? "Chiudi con sospeso" : "Chiudi il conto"}
        </button>
      </div>
    </>
  );

  const lineEditor = (wide: boolean) => (
    <div className={`space-y-2 ${wide ? "" : "max-h-[38vh] overflow-auto"}`}>
      {lines.length === 0 && <p className="text-sm text-grey">Nessuna voce: aggiungi un servizio o un prodotto.</p>}
      {lines.map((l, i) => (
        <LineRow key={i} line={l} wide={wide} operators={operators} services={services} products={products} onChange={(p) => update(i, p)} onSwap={(id) => swapRef(i, id)} onRemove={() => removeLine(i)} />
      ))}
    </div>
  );

  /* ------------------------------------------------------------- vista CONTO (da agenda) */
  if (view === "conto") {
    return (
      <div className="mx-auto max-w-4xl space-y-4">
        <div className="card p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-center gap-3">
            <Receipt size={18} className="text-gold" />
            <h2 className="text-xl">{edit ? `Modifica passaggio n. ${edit.number}` : "Chiusura conto"}</h2>
            {edit && <span className="badge bg-warn/15 text-warn">Correggi righe, prezzi o pagamento e salva</span>}
            <button className="btn-ghost ml-auto py-1 text-xs" onClick={() => setView("cassa")}>
              <LayoutGrid size={14} /> Cassa completa
            </button>
          </div>
          <div className="mb-3 flex flex-wrap items-center gap-3">
            {clientBox}
            <label className="flex items-center gap-2 text-xs text-grey">
              Operatore predefinito
              <select className="input w-40 py-1.5" value={defaultOp} onChange={(e) => setDefaultOp(e.target.value)}>
                {operators.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {initial?.showNote && client?.id === initial.clientId && <p className="mb-3 rounded-xl bg-gold/15 px-4 py-2 text-sm">📝 {initial.showNote}</p>}

          {/* intestazione colonne (solo desktop) */}
          <div className="mb-1 hidden grid-cols-[1fr_160px_72px_110px_32px] gap-2 px-2 text-[10px] uppercase tracking-wider text-grey sm:grid">
            <span>Servizio / prodotto</span>
            <span>Operatore</span>
            <span>Q.tà</span>
            <span className="text-right">Prezzo</span>
            <span />
          </div>
          {lineEditor(true)}

          <div className="mt-3 flex flex-wrap gap-2">
            <button className="btn-outline py-1.5 text-xs" onClick={() => setPicker(picker === "servizi" ? null : "servizi")}>
              <Plus size={14} /> Aggiungi servizio
            </button>
            <button className="btn-outline py-1.5 text-xs" onClick={() => setPicker(picker === "prodotti" ? null : "prodotti")}>
              <Plus size={14} /> Aggiungi prodotto
            </button>
          </div>
          {picker && (
            <Picker
              kind={picker}
              services={services}
              products={products}
              onClose={() => setPicker(null)}
              onPick={(item) => {
                if ("stock" in item) addProduct(item);
                else addService(item);
                setPicker(null);
              }}
            />
          )}

          {paymentBox}
        </div>
      </div>
    );
  }

  /* ------------------------------------------------------------- vista CASSA completa */
  const filtered = (() => {
    const t = q.toLowerCase();
    if (tab === "prodotti") return products.filter((p) => !t || p.name.toLowerCase().includes(t) || p.barcode?.includes(t)) as (Svc | Prd)[];
    return services.filter((s) => !t || s.name.toLowerCase().includes(t)) as (Svc | Prd)[];
  })();
  const grouped = groupBy(filtered);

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
          {clientBox}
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
                  <button key={i.id} onClick={() => ("stock" in i ? addProduct(i) : addService(i))} className="rounded-xl border border-ivory px-3 py-2 text-left text-sm transition hover:border-gold hover:bg-cream">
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
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-xl">Scontrino</h2>
          {lines.length > 0 && (
            <button className="btn-ghost py-1 text-xs" onClick={() => setView("conto")}>
              <Receipt size={14} /> Chiusura conto
            </button>
          )}
        </div>
        {lineEditor(false)}
        {paymentBox}
      </section>
    </div>
  );
}

/* ------------------------------------------------------------- riga del conto */
function LineRow({
  line: l,
  wide,
  operators,
  services,
  products,
  onChange,
  onSwap,
  onRemove,
}: {
  line: CartLine;
  wide: boolean;
  operators: { id: string; name: string }[];
  services: Svc[];
  products: Prd[];
  onChange: (p: Partial<CartLine>) => void;
  onSwap: (id: string) => void;
  onRemove: () => void;
}) {
  const options: (Svc | Prd)[] = l.type === "SERVIZIO" ? services : products;
  const known = options.some((o) => o.id === l.refId);
  const refSelect = (
    <select className="input w-full py-1.5" value={known ? (l.refId ?? "") : "__custom"} onChange={(e) => e.target.value !== "__custom" && onSwap(e.target.value)} title={l.type === "SERVIZIO" ? "Cambia servizio" : "Cambia prodotto"}>
      {!known && <option value="__custom">{l.name}</option>}
      {groupBy(options).map(([cat, items]) => (
        <optgroup key={cat} label={cat}>
          {items.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name} · {eur(o.price)}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
  const opSelect = (
    <select className="input w-full py-1.5" value={l.operatorId ?? ""} onChange={(e) => onChange({ operatorId: e.target.value })} title="Operatore">
      {operators.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </select>
  );
  const qty = <input type="number" min={1} className="input w-full py-1.5" value={l.quantity} onChange={(e) => onChange({ quantity: Math.max(1, Number(e.target.value)) })} title="Quantità" />;
  const price = <input type="number" step="0.5" min={0} className="input w-full py-1.5 text-right tabular-nums" value={l.price} onChange={(e) => onChange({ price: Math.max(0, Number(e.target.value)) })} title="Prezzo applicato (€)" />;
  const del = (
    <button onClick={onRemove} className="flex h-8 w-8 items-center justify-center rounded-full text-grey hover:bg-danger/10 hover:text-danger" aria-label="Rimuovi riga">
      <Trash2 size={15} />
    </button>
  );

  if (wide) {
    return (
      <div className="rounded-xl border border-ivory p-2 text-sm">
        {/* desktop: una riga a colonne */}
        <div className="hidden sm:grid sm:grid-cols-[1fr_160px_72px_110px_32px] sm:items-center sm:gap-2">
          {refSelect}
          {opSelect}
          {qty}
          {price}
          {del}
        </div>
        {/* mobile: campi impilati con etichette */}
        <div className="space-y-2 sm:hidden">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <span className="mb-0.5 block text-[10px] uppercase tracking-wider text-grey">{l.type === "SERVIZIO" ? "Servizio" : "Prodotto"}</span>
              {refSelect}
            </div>
            {del}
          </div>
          <div>
            <span className="mb-0.5 block text-[10px] uppercase tracking-wider text-grey">Operatore</span>
            {opSelect}
          </div>
          <div className="grid grid-cols-[88px_1fr] gap-2">
            <div>
              <span className="mb-0.5 block text-[10px] uppercase tracking-wider text-grey">Q.tà</span>
              {qty}
            </div>
            <div>
              <span className="mb-0.5 block text-[10px] uppercase tracking-wider text-grey">Prezzo €</span>
              {price}
            </div>
          </div>
        </div>
        <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-grey">
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={!!l.proposal} onChange={(e) => onChange({ proposal: e.target.checked })} /> proposta dell&apos;operatore
          </label>
          <span>
            listino {eur(l.listPrice)}
            {l.price !== r2(l.listPrice * l.quantity) && <> · sconto {eur(r2(l.listPrice * l.quantity - l.price))}</>}
          </span>
        </div>
      </div>
    );
  }
  return (
    <div className="rounded-xl border border-ivory p-2 text-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">{refSelect}</div>
        {del}
      </div>
      <div className="mt-1 grid grid-cols-4 gap-1 text-xs">
        {opSelect}
        {qty}
        <input type="number" min={0} max={100} className="input py-1" value={l.discountPct} onChange={(e) => onChange({ discountPct: Number(e.target.value) })} title="Sconto %" />
        {price}
      </div>
      <label className="mt-1 flex items-center gap-1 text-[11px] text-grey">
        <input type="checkbox" checked={!!l.proposal} onChange={(e) => onChange({ proposal: e.target.checked })} /> proposta dell&apos;operatore
      </label>
    </div>
  );
}

/* ------------------------------------------------------------- selettore rapido */
function Picker({ kind, services, products, onPick, onClose }: { kind: "servizi" | "prodotti"; services: Svc[]; products: Prd[]; onPick: (i: Svc | Prd) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const items = useMemo(() => {
    const t = q.toLowerCase();
    const src: (Svc | Prd)[] = kind === "prodotti" ? products : services;
    return src.filter((i) => !t || i.name.toLowerCase().includes(t) || ("barcode" in i && i.barcode?.includes(t)));
  }, [q, kind, services, products]);
  const grouped = groupBy(items);
  return (
    <div className="mt-3 rounded-2xl border border-gold/40 bg-cream/60 p-3">
      <div className="mb-2 flex items-center gap-2">
        <Search size={14} className="text-grey" />
        <input ref={ref} className="input flex-1 py-1.5" placeholder={kind === "prodotti" ? "Cerca prodotto o codice a barre…" : "Cerca servizio…"} value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn-ghost py-1" onClick={onClose} aria-label="Chiudi">
          <X size={16} />
        </button>
      </div>
      <div className="max-h-72 overflow-auto">
        {grouped.length === 0 && <p className="p-2 text-sm text-grey">Nessun risultato.</p>}
        {grouped.map(([cat, list]) => (
          <div key={cat} className="mb-2">
            <p className="mb-1 text-[10px] uppercase tracking-wider text-grey">{cat}</p>
            <div className="grid grid-cols-2 gap-1.5 md:grid-cols-3">
              {list.map((i) => (
                <button key={i.id} onClick={() => onPick(i)} className="rounded-xl border border-ivory bg-white px-3 py-2 text-left text-sm transition hover:border-gold">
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
    </div>
  );
}

function groupBy<T extends { category: string }>(items: T[]): [string, T[]][] {
  const m = new Map<string, T[]>();
  for (const i of items) m.set(i.category, [...(m.get(i.category) ?? []), i]);
  return [...m.entries()];
}

const Row = ({ label, v }: { label: string; v: string }) => (
  <div className="flex justify-between text-grey">
    <span>{label}</span>
    <span className="tabular-nums">{v}</span>
  </div>
);
