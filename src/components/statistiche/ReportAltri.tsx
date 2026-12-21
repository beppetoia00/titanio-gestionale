import Link from "next/link";
import { BarChart, Donut, HBars } from "@/components/charts/Charts";
import { Blocco, Vuoto } from "./ReportShell";
import { dataIt, dec, eur, int, pct } from "./fmt";

type Q = typeof import("@/lib/stats/queries");
type R<K extends keyof Q> = Q[K] extends (...a: never[]) => Promise<infer T> ? T : never;

/* ---------- Servizi ---------- */

export function ServiziReport({ dati, ordine }: { dati: R<"serviziRanking">; ordine: "esecuzioni" | "fatturato" }) {
  if (dati.totEsec === 0) return <div className="card"><Vuoto /></div>;
  const top = dati.gruppi.flatMap((g) => g.righe).sort((a, b) => (ordine === "esecuzioni" ? b.esecuzioni - a.esecuzioni : b.fatturato - a.fatturato)).slice(0, 10);
  return (
    <div className="space-y-3">
      <div className="card p-4 sm:p-5">
        <h3 className="mb-3 text-lg">{ordine === "esecuzioni" ? "I 10 servizi più eseguiti" : "I 10 servizi per fatturato"}</h3>
        <HBars rows={top.map((r) => ({ label: r.nome, value: ordine === "esecuzioni" ? r.esecuzioni : r.fatturato, sub: ordine === "esecuzioni" ? eur(r.fatturato) : `${r.esecuzioni} esecuzioni` }))} format={ordine === "esecuzioni" ? "number" : "eur"} />
      </div>
      {dati.gruppi.map((g, i) => (
        <Blocco key={g.nome} titolo={g.nome} destra={<b>{eur(g.fatturato)}</b>} aperto={i === 0 || dati.gruppi.length <= 3}>
          <table className="table">
            <thead>
              <tr>
                <th>Servizio</th>
                <th className="text-right">Esecuzioni</th>
                <th className="text-right">Fatturato</th>
                <th className="text-right">{ordine === "esecuzioni" ? "% delle esecuzioni" : "% del fatturato"}</th>
              </tr>
            </thead>
            <tbody>
              {g.righe.map((r) => (
                <tr key={r.nome}>
                  <td>{r.nome}</td>
                  <td className="text-right">{r.esecuzioni}</td>
                  <td className="text-right">{eur(r.fatturato)}</td>
                  <td className="text-right">{pct(ordine === "esecuzioni" ? r.pctEsec : r.pctFatt)}</td>
                </tr>
              ))}
              <tr className="bg-ivory/60 font-semibold">
                <td>Totale</td>
                <td className="text-right">{g.esecuzioni}</td>
                <td className="text-right">{eur(g.fatturato)}</td>
                <td className="text-right">{pct(ordine === "esecuzioni" ? (dati.totEsec ? (g.esecuzioni / dati.totEsec) * 100 : 0) : dati.totFatt ? (g.fatturato / dati.totFatt) * 100 : 0)}</td>
              </tr>
            </tbody>
          </table>
        </Blocco>
      ))}
    </div>
  );
}

export function AbbonamentiReport({ dati }: { dati: R<"abbonamentiVenduti"> }) {
  return (
    <div className="space-y-3">
      <Blocco titolo="Abbonamenti venduti" destra={<b>{eur(dati.totale)}</b>}>
        <table className="table">
          <thead>
            <tr>
              <th>Abbonamento</th>
              <th className="text-right">Quantità</th>
              <th className="text-right">Fatturato</th>
            </tr>
          </thead>
          <tbody>
            {dati.perPiano.length === 0 && (
              <tr>
                <td className="text-grey">— —</td>
                <td className="text-right">0</td>
                <td className="text-right">{eur(0)}</td>
              </tr>
            )}
            {dati.perPiano.map((r) => (
              <tr key={r.nome}>
                <td>{r.nome}</td>
                <td className="text-right">{r.quantita}</td>
                <td className="text-right">{eur(r.fatturato)}</td>
              </tr>
            ))}
            <tr className="bg-ivory/60 font-semibold">
              <td>Totale abbonamenti</td>
              <td className="text-right">{dati.elenco.length}</td>
              <td className="text-right">{eur(dati.totale)}</td>
            </tr>
          </tbody>
        </table>
      </Blocco>
      {dati.elenco.length > 0 && (
        <Blocco titolo="Dettaglio" aperto={false}>
          <table className="table">
            <thead>
              <tr>
                <th>Data</th>
                <th>Cliente</th>
                <th>Abbonamento</th>
                <th>Validità</th>
                <th className="text-right">Importo</th>
              </tr>
            </thead>
            <tbody>
              {dati.elenco.map((s) => (
                <tr key={s.id}>
                  <td>{dataIt(s.createdAt)}</td>
                  <td>
                    <Link href={`/clienti/${s.clientId}`} className="hover:underline">
                      {s.client.lastName} {s.client.firstName}
                    </Link>
                  </td>
                  <td>{s.plan.name}</td>
                  <td>
                    {dataIt(s.validFrom)}
                    {s.validTo ? ` → ${dataIt(s.validTo)}` : ""}
                  </td>
                  <td className="text-right">{eur(Number(s.pricePaid))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Blocco>
      )}
    </div>
  );
}

export function PrepagatoReport({ dati }: { dati: R<"creditoPrepagato"> }) {
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="kpi card p-5">
          <p className="kpi-label">Credito venduto</p>
          <p className="kpi-value font-display">{eur(dati.venduto)}</p>
          <p className="text-xs text-grey">{dati.nVenduto} ricariche</p>
        </div>
        <div className="kpi card p-5">
          <p className="kpi-label">Credito utilizzato</p>
          <p className="kpi-value font-display">{eur(dati.usato)}</p>
          <p className="text-xs text-grey">{dati.nUsato} utilizzi</p>
        </div>
      </div>
      <Blocco titolo="Credito prepagato venduto" destra={<b>{eur(dati.venduto)}</b>}>
        <table className="table">
          <thead>
            <tr>
              <th>Tipo</th>
              <th className="text-right">Quantità</th>
              <th className="text-right">Fatturato</th>
            </tr>
          </thead>
          <tbody>
            {dati.perTipo.length === 0 && (
              <tr>
                <td className="text-grey">— —</td>
                <td className="text-right">0</td>
                <td className="text-right">{eur(0)}</td>
              </tr>
            )}
            {dati.perTipo.map((r) => (
              <tr key={r.tipo}>
                <td className="capitalize">{r.tipo.replace("_", " ")}</td>
                <td className="text-right">{r.quantita}</td>
                <td className="text-right">{eur(r.importo)}</td>
              </tr>
            ))}
            <tr className="bg-ivory/60 font-semibold">
              <td>Totale prepagate</td>
              <td className="text-right">{dati.nVenduto}</td>
              <td className="text-right">{eur(dati.venduto)}</td>
            </tr>
          </tbody>
        </table>
      </Blocco>
      {dati.elenco.length > 0 && (
        <Blocco titolo="Movimenti" aperto={false}>
          <table className="table">
            <thead>
              <tr>
                <th>Data</th>
                <th>Cliente</th>
                <th>Tipo</th>
                <th>Nota</th>
                <th className="text-right">Importo</th>
              </tr>
            </thead>
            <tbody>
              {dati.elenco.map((m) => (
                <tr key={m.id}>
                  <td>{dataIt(m.createdAt)}</td>
                  <td>
                    <Link href={`/clienti/${m.clientId}`} className="hover:underline">
                      {m.client.lastName} {m.client.firstName}
                    </Link>
                  </td>
                  <td className="capitalize">{m.kind.replace("_", " ")}</td>
                  <td className="text-grey">{m.note ?? ""}</td>
                  <td className={`text-right ${Number(m.amount) < 0 ? "text-danger" : ""}`}>{eur(Number(m.amount))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Blocco>
      )}
    </div>
  );
}

/* ---------- Prodotti ---------- */

export function ProdottiReport({ dati, ordine }: { dati: R<"prodottiRanking">; ordine: "vendite" | "fatturato" | "margine" }) {
  if (dati.rows.length === 0) return <div className="card"><Vuoto /></div>;
  const top = dati.rows.slice(0, 10);
  return (
    <div className="space-y-3">
      <div className="card p-4 sm:p-5">
        <h3 className="mb-3 text-lg">{ordine === "vendite" ? "I 10 prodotti più venduti" : ordine === "fatturato" ? "I 10 prodotti per fatturato" : "I 10 prodotti più redditizi"}</h3>
        <HBars rows={top.map((r) => ({ label: r.nome, value: r[ordine], sub: r.fornitore }))} format={ordine === "vendite" ? "number" : "eur"} />
      </div>
      <Blocco titolo="Prodotti" destra={<b>{eur(dati.totFatt)}</b>}>
        <table className="table">
          <thead>
            <tr>
              <th>Prodotto</th>
              <th>Fornitore</th>
              <th className="text-right">Vendite</th>
              <th className="text-right">Fatturato</th>
              <th className="text-right">Costo</th>
              <th className="text-right">Margine</th>
              <th className="text-right">{ordine === "vendite" ? "% delle vendite" : "% del fatturato"}</th>
            </tr>
          </thead>
          <tbody>
            {dati.rows.map((r) => (
              <tr key={r.nome}>
                <td>{r.nome}</td>
                <td className="text-grey">{r.fornitore}</td>
                <td className="text-right">{r.vendite}</td>
                <td className="text-right">{eur(r.fatturato)}</td>
                <td className="text-right">{eur(r.costo)}</td>
                <td className={`text-right ${r.margine < 0 ? "text-danger" : ""}`}>{eur(r.margine)}</td>
                <td className="text-right">{pct(ordine === "vendite" ? r.pctVend : r.pctFatt)}</td>
              </tr>
            ))}
            <tr className="bg-ivory/60 font-semibold">
              <td colSpan={2}>Totale</td>
              <td className="text-right">{dati.totVend}</td>
              <td className="text-right">{eur(dati.totFatt)}</td>
              <td className="text-right">{eur(dati.totCosto)}</td>
              <td className="text-right">{eur(dati.totMargine)}</td>
              <td className="text-right">100%</td>
            </tr>
          </tbody>
        </table>
      </Blocco>
    </div>
  );
}

export function SottoscortaReport({ dati }: { dati: R<"sottoscorta"> }) {
  return (
    <Blocco titolo="Prodotti in sottoscorta" destra={<b>{dati.length} prodotti</b>}>
      {dati.length === 0 ? (
        <Vuoto testo="Nessun prodotto sotto la scorta minima." />
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th>Prodotto</th>
              <th>Fornitore</th>
              <th>Categoria</th>
              <th className="text-right">Giacenza</th>
              <th className="text-right">Scorta minima</th>
              <th className="text-right">Da ordinare</th>
            </tr>
          </thead>
          <tbody>
            {dati.map((r) => (
              <tr key={r.id}>
                <td>
                  <Link href={`/prodotti/${r.id}`} className="hover:underline">
                    {r.name}
                  </Link>
                </td>
                <td className="text-grey">{r.supplier?.name ?? "—"}</td>
                <td className="text-grey">{r.category?.name ?? "—"}</td>
                <td className={`text-right ${r.stock <= 0 ? "text-danger" : ""}`}>{r.stock}</td>
                <td className="text-right">{r.minStock}</td>
                <td className="text-right font-semibold">{r.daOrdinare}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Blocco>
  );
}

export function ValoreMagazzinoReport({ dati, base }: { dati: R<"valoreMagazzino">; base: "acquisto" | "vendita" }) {
  return (
    <div className="space-y-3">
      <div className="card flex flex-wrap gap-8 p-5">
        <div className="kpi min-w-[11rem] flex-1">
          <p className="kpi-label">Totale prodotti</p>
          <p className="kpi-value font-display">{int(dati.pezzi)}</p>
        </div>
        <div className="kpi min-w-[11rem] flex-1">
          <p className="kpi-label">Valore magazzino ({base === "acquisto" ? "costo di acquisto" : "prezzo di vendita"})</p>
          <p className="kpi-value font-display">{eur(dati.valore)}</p>
        </div>
      </div>
      <div className="card p-4 sm:p-5">
        <h3 className="mb-3 text-lg">Valore per fornitore</h3>
        <HBars rows={dati.gruppi.slice(0, 12).map((g) => ({ label: g.fornitore, value: g.valore, sub: `${g.pezzi} pezzi` }))} />
      </div>
      {dati.gruppi.map((g, i) => (
        <Blocco key={g.fornitore} titolo={g.fornitore} destra={<b>{eur(g.valore)}</b>} aperto={i === 0}>
          <table className="table">
            <thead>
              <tr>
                <th>Prodotto</th>
                <th className="text-right">{base === "acquisto" ? "Prezzo di acquisto" : "Prezzo di vendita"}</th>
                <th className="text-right">Giacenza</th>
                <th className="text-right">Valore</th>
              </tr>
            </thead>
            <tbody>
              {g.righe.map((r) => (
                <tr key={r.nome}>
                  <td>{r.nome}</td>
                  <td className="text-right">{eur(r.prezzo)}</td>
                  <td className="text-right">{r.giacenza}</td>
                  <td className="text-right">{eur(r.valore)}</td>
                </tr>
              ))}
              <tr className="bg-ivory/60 font-semibold">
                <td>Totale</td>
                <td />
                <td className="text-right">{g.pezzi}</td>
                <td className="text-right">{eur(g.valore)}</td>
              </tr>
            </tbody>
          </table>
        </Blocco>
      ))}
    </div>
  );
}

export function MovimentiMagazzinoReport({ dati }: { dati: R<"movimentiMagazzino"> }) {
  if (dati.elenco.length === 0) return <div className="card"><Vuoto testo="Nessun movimento di magazzino nel periodo." /></div>;
  return (
    <div className="space-y-3">
      {dati.gruppi.map((g, i) => (
        <Blocco
          key={g.categoria}
          titolo={g.categoria}
          destra={
            <span className="text-sm">
              <span className="mr-4">scaricati <b>{g.scaricati}</b></span>
              caricati <b>{g.caricati}</b>
            </span>
          }
          aperto={i === 0}
        >
          <table className="table">
            <thead>
              <tr>
                <th>Fornitore</th>
                <th>Prodotto</th>
                <th className="text-right">Scaricati</th>
                <th className="text-right">Caricati</th>
                <th className="text-right">Rettifiche</th>
                <th className="text-right">Valore carico</th>
              </tr>
            </thead>
            <tbody>
              {g.righe.map((r) => (
                <tr key={r.prodotto}>
                  <td className="text-grey">{r.fornitore}</td>
                  <td>{r.prodotto}</td>
                  <td className="text-right">{r.scaricati}</td>
                  <td className="text-right">{r.caricati}</td>
                  <td className="text-right">{r.rettifiche}</td>
                  <td className="text-right">{eur(r.valoreCarico)}</td>
                </tr>
              ))}
              <tr className="bg-ivory/60 font-semibold">
                <td colSpan={2}>Totale</td>
                <td className="text-right">{g.scaricati}</td>
                <td className="text-right">{g.caricati}</td>
                <td className="text-right">{g.righe.reduce((a, r) => a + r.rettifiche, 0)}</td>
                <td className="text-right">{eur(g.righe.reduce((a, r) => a + r.valoreCarico, 0))}</td>
              </tr>
            </tbody>
          </table>
        </Blocco>
      ))}
    </div>
  );
}

/* ---------- Spese ---------- */

export function SpeseReport({ dati }: { dati: R<"speseReport"> }) {
  if (dati.rows.length === 0) return <div className="card"><Vuoto testo="Nessuna spesa registrata nel periodo." /></div>;
  return (
    <div className="space-y-3">
      <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
        <div className="card p-4 sm:p-5">
          <h3 className="mb-3 text-lg">Spese per mese</h3>
          <BarChart labels={dati.perMese.map((m) => m.mese)} values={dati.perMese.map((m) => m.totale)} />
        </div>
        <Donut title="Per metodo di pagamento" format="eur" slices={dati.perMetodo.map((m) => ({ label: m.metodo, value: m.totale }))} />
      </div>
      {dati.perArea.map((a, i) => (
        <Blocco key={a.area} titolo={a.area} destra={<b>{eur(a.totale)}</b>} aperto={i === 0 || dati.perArea.length <= 3}>
          <table className="table">
            <thead>
              <tr>
                <th>Voce di spesa</th>
                {dati.mesi.map((m) => (
                  <th key={m} className="text-right">
                    {dataIt(m + "-01T12:00:00", "MMM yy")}
                  </th>
                ))}
                <th className="text-right">Totale</th>
              </tr>
            </thead>
            <tbody>
              {a.voci.map((v) => (
                <tr key={v.voce}>
                  <td>{v.voce}</td>
                  {v.perMese.map((x, j) => (
                    <td key={j} className="text-right">
                      {x ? eur(x) : <span className="text-grey">—</span>}
                    </td>
                  ))}
                  <td className="text-right font-semibold">{eur(v.totale)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Blocco>
      ))}
      <Blocco titolo="Elenco spese" aperto={false} destra={<b>{eur(dati.totale)}</b>}>
        <table className="table">
          <thead>
            <tr>
              <th>Data</th>
              <th>Area</th>
              <th>Voce</th>
              <th>Descrizione</th>
              <th>Metodo</th>
              <th className="text-right">Importo</th>
            </tr>
          </thead>
          <tbody>
            {dati.rows.map((r) => (
              <tr key={r.id}>
                <td>{dataIt(r.date)}</td>
                <td className="text-grey">{r.item?.area?.name ?? "—"}</td>
                <td>{r.item?.name ?? "—"}</td>
                <td className="text-grey">{r.description ?? ""}</td>
                <td className="text-grey">{r.method ?? "—"}</td>
                <td className="text-right">{eur(Number(r.amount))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Blocco>
    </div>
  );
}

export function ScadenzeReport({ dati, filtro }: { dati: R<"scadenze">; filtro: string }) {
  const rows = filtro ? dati.rows.filter((r) => `${r.description ?? ""} ${r.item?.name ?? ""}`.toLowerCase().includes(filtro.toLowerCase())) : dati.rows;
  const oggi = new Date();
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        {[
          { l: "Scadute", v: dati.scadute, c: "text-danger" },
          { l: "Proiezioni", v: dati.proiezioni, c: "" },
          { l: "Totale da pagare", v: dati.totale, c: "" },
        ].map((k) => (
          <div key={k.l} className="kpi card p-5">
            <p className="kpi-label">{k.l}</p>
            <p className={`kpi-value font-display ${k.c}`}>{eur(k.v)}</p>
          </div>
        ))}
      </div>
      <Blocco titolo="Scadenze" destra={<b>{eur(rows.filter((r) => !r.paid).reduce((a, r) => a + Number(r.amount), 0))}</b>}>
        {rows.length === 0 ? (
          <Vuoto testo="Nessuna scadenza da pagare." />
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Voce</th>
                <th>Descrizione</th>
                <th className="text-right">Importo</th>
                <th>Tipo di pagamento</th>
                <th>Stato</th>
                <th>Data</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const data = r.dueDate ?? r.date;
                const scaduta = !r.paid && data < oggi;
                return (
                  <tr key={r.id}>
                    <td>{r.item?.name ?? "—"}</td>
                    <td className="text-grey">{r.description ?? "— —"}</td>
                    <td className="text-right">{eur(Number(r.amount))}</td>
                    <td className="text-grey">{r.method ?? "— —"}</td>
                    <td>{r.paid ? <span className="badge">Pagata</span> : scaduta ? <span className="badge bg-danger/15 text-danger">Scaduta</span> : <span className="badge bg-warn/15 text-warn">Da pagare</span>}</td>
                    <td>{dataIt(data)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Blocco>
    </div>
  );
}

/* ---------- Clienti ---------- */

export function SospesiReport({ dati }: { dati: R<"sospesiAperti"> }) {
  return (
    <Blocco titolo="Sospesi" destra={<b>{eur(dati.totale)}</b>}>
      <table className="table">
        <thead>
          <tr>
            <th>Cliente</th>
            <th className="text-right">Documenti</th>
            <th>Ultimo</th>
            <th className="text-right">Sospeso di pagamento</th>
          </tr>
        </thead>
        <tbody>
          {dati.perCliente.length === 0 && (
            <tr>
              <td className="text-grey">— —</td>
              <td />
              <td />
              <td className="text-right">{eur(0)}</td>
            </tr>
          )}
          {dati.perCliente.map((c) => (
            <tr key={c.clientId ?? c.cliente}>
              <td>{c.clientId ? <Link href={`/clienti/${c.clientId}`} className="hover:underline">{c.cliente}</Link> : c.cliente}</td>
              <td className="text-right">{c.documenti}</td>
              <td>{dataIt(c.ultimo)}</td>
              <td className="text-right font-semibold">{eur(c.sospeso)}</td>
            </tr>
          ))}
          <tr className="bg-ivory/60 font-semibold">
            <td>Totale</td>
            <td colSpan={2} />
            <td className="text-right">{eur(dati.totale)}</td>
          </tr>
        </tbody>
      </table>
    </Blocco>
  );
}

const STATO: Record<string, string> = { PRENOTATO: "Prenotati", CONFERMATO: "Confermati", IN_LAVORAZIONE: "In lavorazione", COMPLETATO: "Completati", ANNULLATO: "Annullati", NON_PRESENTATO: "Non presentati" };
const FONTE: Record<string, string> = { SALONE: "Salone", TELEFONO: "Telefono", WHATSAPP: "WhatsApp", APP: "App", SITO: "Sito", INSTAGRAM: "Instagram", GOOGLE: "Google", ALTRO: "Altro" };

export function AppuntamentiReport({ dati }: { dati: R<"appuntamentiReport"> }) {
  if (dati.totale === 0) return <div className="card"><Vuoto testo="Nessun appuntamento nel periodo." /></div>;
  const completati = dati.perStato.find((s) => s.stato === "COMPLETATO")?.n ?? 0;
  const assenti = dati.perStato.find((s) => s.stato === "NON_PRESENTATO")?.n ?? 0;
  const annullati = dati.perStato.find((s) => s.stato === "ANNULLATO")?.n ?? 0;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { l: "Appuntamenti", v: int(dati.totale) },
          { l: "Completati", v: int(completati), s: dati.totale ? pct((completati / dati.totale) * 100) : "" },
          { l: "Non presentati", v: int(assenti), s: dati.totale ? pct((assenti / dati.totale) * 100) : "" },
          { l: "Annullati", v: int(annullati), s: dati.totale ? pct((annullati / dati.totale) * 100) : "" },
        ].map((k) => (
          <div key={k.l} className="kpi card p-5">
            <p className="kpi-label">{k.l}</p>
            <p className="kpi-value font-display">{k.v}</p>
            {k.s && <p className="text-xs text-grey">{k.s}</p>}
          </div>
        ))}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Donut title="Per stato" slices={dati.perStato.map((s) => ({ label: STATO[s.stato] ?? s.stato, value: s.n }))} />
        <Donut title="Per fonte di prenotazione" slices={dati.perFonte.map((s) => ({ label: FONTE[s.fonte] ?? s.fonte, value: s.n }))} />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="card p-4 sm:p-5">
          <h3 className="mb-3 text-lg">Per giorno della settimana</h3>
          <BarChart labels={dati.perGiorno.map((g) => g.giorno)} values={dati.perGiorno.map((g) => g.n)} format="number" height={180} />
        </div>
        <div className="card p-4 sm:p-5">
          <h3 className="mb-3 text-lg">Per fascia oraria</h3>
          <BarChart labels={dati.perOra.map((g) => g.ora)} values={dati.perOra.map((g) => g.n)} format="number" height={180} />
        </div>
      </div>
      {dati.andamento.length > 1 && (
        <div className="card p-4 sm:p-5">
          <h3 className="mb-3 text-lg">Appuntamenti per giorno</h3>
          <BarChart labels={dati.andamento.map((g) => dataIt(g.day, "d/M"))} values={dati.andamento.map((g) => g.n)} format="number" height={180} />
        </div>
      )}
      <Blocco titolo="Per operatore">
        <table className="table">
          <thead>
            <tr>
              <th>Operatore</th>
              <th className="text-right">Appuntamenti</th>
              <th className="text-right">Completati</th>
              <th className="text-right">Non presentati</th>
              <th className="text-right">Annullati</th>
              <th className="text-right">Ore prenotate</th>
            </tr>
          </thead>
          <tbody>
            {dati.perOperatore.map((o) => (
              <tr key={o.operatore}>
                <td>{o.operatore}</td>
                <td className="text-right">{o.n}</td>
                <td className="text-right">{o.completati}</td>
                <td className="text-right">{o.assenti}</td>
                <td className="text-right">{o.annullati}</td>
                <td className="text-right">{dec(o.minuti / 60, 1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Blocco>
      <div className="card p-4 sm:p-5">
        <h3 className="mb-3 text-lg">Servizi più prenotati</h3>
        <HBars rows={dati.perServizio.map((s) => ({ label: s.servizio, value: s.n }))} format="number" />
      </div>
    </div>
  );
}
