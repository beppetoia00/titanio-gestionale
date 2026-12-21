import { BarChart, Donut } from "@/components/charts/Charts";
import type { Periodo } from "@/lib/stats/periodo";
import type { Riepilogo, Vendita } from "@/lib/stats/queries";
import { Blocco, Vuoto } from "./ReportShell";
import { dataIt, dec, eur, int, pct } from "./fmt";

/* ---------- Riepilogo (giornaliero … periodico) ---------- */

function Voce({ label, value, tone = "blu" }: { label: string; value: string; tone?: "blu" | "arancio" | "verde" | "rosso" }) {
  const colori = { blu: "bg-[#5b6ab0]", arancio: "bg-[#f47230]", verde: "bg-[#00b894]", rosso: "bg-[#e05252]" };
  const testo = { blu: "text-[#5b6ab0]", arancio: "text-[#f47230]", verde: "text-[#00b894]", rosso: "text-[#e05252]" };
  return (
    <div className="flex items-center gap-3 py-3">
      <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${colori[tone]} text-white`}>
        <span className="h-3 w-3 rounded-sm border-2 border-white/90" />
      </span>
      <span>
        <span className={`block text-sm ${testo[tone]}`}>{label}</span>
        <span className="block font-medium">{value}</span>
      </span>
    </div>
  );
}

export function RiepilogoReport({ r, vendite, mostraGrafico = true }: { r: Riepilogo; vendite: Vendita[]; mostraGrafico?: boolean }) {
  const righe: { label: string; value: string; tone?: "blu" | "arancio" | "verde" | "rosso" }[][] = [
    [
      { label: "Fatturato", value: eur(r.fatturato) },
      { label: "Corrispettivi", value: eur(r.corrispettivi) },
      { label: "Presenze", value: int(r.presenze) },
    ],
    [
      { label: "Fiche uomo", value: eur(r.ficheUomo) },
      { label: "Fiche donna", value: eur(r.ficheDonna) },
      { label: "Fiche media", value: eur(r.scontrinoMedio) },
    ],
    [
      { label: "Giorni lavorati", value: int(r.giorniLavorati) },
      { label: "Presenze / Giorni lavorati", value: dec(r.presenzePerGiorno) },
      { label: "Totale / Giorni lavorati", value: eur(r.totalePerGiorno) },
    ],
    [
      { label: "Spese totali", value: eur(r.spese), tone: "arancio" },
      { label: "Margine totale", value: eur(r.margine), tone: "verde" },
      { label: "Iva a debito", value: eur(r.iva), tone: "rosso" },
    ],
    [
      { label: "Nuovi clienti", value: int(r.nuoviClienti), tone: "arancio" },
      { label: "Clienti movimentati", value: int(r.movimentati), tone: "arancio" },
      { label: "Saldo cassa (contanti)", value: eur(r.saldoCassa), tone: "arancio" },
    ],
  ];
  // andamento giornaliero del fatturato nel periodo
  const perGiorno = new Map<string, number>();
  for (const v of vendite) perGiorno.set(v.day, (perGiorno.get(v.day) ?? 0) + v.total);
  const giorni = [...perGiorno.entries()].sort();
  return (
    <>
      <div className="card px-4 sm:px-6">
        <p className="pt-4 text-sm text-grey">
          {r.ricevuteDa !== null ? (
            <>
              Ricevute da <b className="text-black">{r.ricevuteDa}</b> a <b className="text-black">{r.ricevuteA}</b>
            </>
          ) : (
            "Nessuna ricevuta nel periodo"
          )}
        </p>
        <div className="divide-y divide-sand/60">
          {righe.map((row, i) => (
            <div key={i} className="grid gap-x-6 sm:grid-cols-3">
              {row.map((c) => (
                <Voce key={c.label} {...c} />
              ))}
            </div>
          ))}
        </div>
      </div>
      {mostraGrafico && (
        <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
          <div className="card p-4 sm:p-5">
            <h3 className="mb-3 text-lg">Fatturato per giorno</h3>
            {giorni.length > 1 ? <BarChart labels={giorni.map(([d]) => dataIt(d, "d/M"))} values={giorni.map(([, v]) => v)} /> : <Vuoto testo="Il grafico compare per periodi di più giorni." />}
          </div>
          <Donut
            title="Fatturato"
            format="eur"
            slices={[
              { label: "Servizi", value: r.servizi },
              { label: "Prodotti", value: r.prodotti },
              { label: "Altro", value: Math.max(0, r.fatturato - r.servizi - r.prodotti) },
            ]}
          />
        </div>
      )}
    </>
  );
}

/* ---------- Dettagliato per settimane ---------- */

type Settimane = Awaited<ReturnType<typeof import("@/lib/stats/queries").dettagliato>>;

export function DettagliatoReport({ settimane }: { settimane: Settimane }) {
  if (settimane.length === 0) return <div className="card"><Vuoto /></div>;
  const th = ["Data", "Servizi / Prodotti", "Abbonamenti", "Credito prepagato", "Presenze", "Fatturato", "Scontrino medio", "Corrispettivi", "Corrispettivi servizi", "Corrispettivi prodotti"];
  return (
    <div className="space-y-3">
      {settimane.map((s, i) => (
        <Blocco key={s.lunedi.toISOString()} titolo={`Settimana ${dataIt(s.inizio)} - ${dataIt(s.fine)}`} destra={<b>{eur(s.totale.fatturato)}</b>} aperto={i === 0}>
          <table className="table">
            <thead>
              <tr>
                {th.map((h) => (
                  <th key={h} className={h === "Data" ? "" : "text-right"}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {s.giorni.map((g) => (
                <tr key={g.day}>
                  <td className="whitespace-nowrap">
                    {dataIt(g.data)} <span className="text-xs uppercase text-grey">({dataIt(g.data, "EEE")})</span>
                  </td>
                  <td className="text-right">
                    {g.servizi} / {g.prodotti}
                  </td>
                  <td className="text-right">{g.abbonamenti}</td>
                  <td className="text-right">{eur(g.prepagato)}</td>
                  <td className="text-right">{g.presenze}</td>
                  <td className="text-right">{eur(g.fatturato)}</td>
                  <td className="text-right">{eur(g.scontrinoMedio)}</td>
                  <td className="text-right">{eur(g.corrispettivi)}</td>
                  <td className="text-right">{eur(g.corrServizi)}</td>
                  <td className="text-right">{eur(g.corrProdotti)}</td>
                </tr>
              ))}
              <tr className="bg-ivory/60 font-semibold">
                <td>Totale</td>
                <td className="text-right">
                  {s.totale.servizi} / {s.totale.prodotti}
                </td>
                <td className="text-right">{s.totale.abbonamenti}</td>
                <td className="text-right">{eur(s.totale.prepagato)}</td>
                <td className="text-right">{s.totale.presenze}</td>
                <td className="text-right">{eur(s.totale.fatturato)}</td>
                <td className="text-right">{eur(s.totale.scontrinoMedio)}</td>
                <td className="text-right">{eur(s.totale.corrispettivi)}</td>
                <td className="text-right">{eur(s.totale.corrServizi)}</td>
                <td className="text-right">{eur(s.totale.corrProdotti)}</td>
              </tr>
            </tbody>
          </table>
        </Blocco>
      ))}
    </div>
  );
}

/* ---------- Operatori ---------- */

const Pallino = ({ color }: { color?: string | null }) => <span className="mr-2 inline-block h-2.5 w-2.5 rounded-full align-middle" style={{ background: color ?? "#C9A75A" }} />;

type Prod = Awaited<ReturnType<typeof import("@/lib/stats/queries").produttivitaOperatori>>;
export function ProduttivitaReport({ dati }: { dati: Prod }) {
  if (dati.length === 0) return <div className="card"><Vuoto testo="Nessun operatore." /></div>;
  const Tab = ({ titolo, righe, tot, col }: { titolo: string; righe: Prod[number]["servizi"]; tot: Prod[number]["totServizi"]; col: string }) => (
    <table className="table">
      <thead>
        <tr>
          <th>{titolo}</th>
          <th className="text-right">{col}</th>
          <th className="text-right">Valore totale</th>
          <th className="text-right">Proposta totale</th>
          <th className="text-right">Totale</th>
        </tr>
      </thead>
      <tbody>
        {righe.map((r) => (
          <tr key={r.nome}>
            <td>{r.nome}</td>
            <td className="text-right">{r.esecuzioni}</td>
            <td className="text-right">{eur(r.valore)}</td>
            <td className="text-right">{eur(r.proposta)}</td>
            <td className="text-right">{eur(r.totale)}</td>
          </tr>
        ))}
        {righe.length === 0 && (
          <tr>
            <td colSpan={5} className="text-grey">
              — —
            </td>
          </tr>
        )}
        <tr className="bg-ivory/60 font-semibold">
          <td>Totale {titolo.toLowerCase()}</td>
          <td className="text-right">{tot.esecuzioni}</td>
          <td className="text-right">{eur(tot.valore)}</td>
          <td className="text-right">{eur(tot.proposta)}</td>
          <td className="text-right">{eur(tot.totale)}</td>
        </tr>
      </tbody>
    </table>
  );
  return (
    <div className="space-y-3">
      {dati.map((d, i) => (
        <Blocco
          key={d.operatore.id}
          titolo={
            <>
              <Pallino color={d.operatore.color} />
              {d.operatore.name}
            </>
          }
          destra={<b>{eur(d.totale)}</b>}
          aperto={i === 0}
        >
          <Tab titolo="Servizio" righe={d.servizi} tot={d.totServizi} col="Esecuzioni totali" />
          <Tab titolo="Prodotto" righe={d.prodotti} tot={d.totProdotti} col="Vendite totali" />
        </Blocco>
      ))}
    </div>
  );
}

type ProdCat = Awaited<ReturnType<typeof import("@/lib/stats/queries").produttivitaPerCategoria>>;
export function ProduttivitaCategoriaReport({ dati }: { dati: ProdCat }) {
  return (
    <div className="space-y-3">
      {dati.map((d, i) => (
        <Blocco
          key={d.operatore.id}
          titolo={
            <>
              <Pallino color={d.operatore.color} />
              {d.operatore.name}
            </>
          }
          destra={<b>{eur(d.totServizi.fatturato + d.totProdotti.fatturato)}</b>}
          aperto={i === 0}
        >
          <table className="table">
            <thead>
              <tr>
                <th>Categoria servizi</th>
                <th className="text-right">Esecuzioni</th>
                <th className="text-right">Fatturato</th>
                <th className="text-right">Scontrino medio</th>
                <th className="text-right">Giorni lavorati</th>
                <th className="text-right">Presenze</th>
              </tr>
            </thead>
            <tbody>
              {d.servizi.map((r) => (
                <tr key={r.categoria}>
                  <td>{r.categoria}</td>
                  <td className="text-right">{r.esecuzioni}</td>
                  <td className="text-right">{eur(r.fatturato)}</td>
                  <td className="text-right">{eur(r.scontrinoMedio)}</td>
                  <td className="text-right">{r.giorni}</td>
                  <td className="text-right">{r.presenze}</td>
                </tr>
              ))}
              <tr className="bg-ivory/60 font-semibold">
                <td>Totale servizi</td>
                <td className="text-right">{d.totServizi.esecuzioni}</td>
                <td className="text-right">{eur(d.totServizi.fatturato)}</td>
                <td className="text-right">{eur(d.totServizi.scontrinoMedio)}</td>
                <td className="text-right">{d.giorniLavorati}</td>
                <td className="text-right">{d.presenze}</td>
              </tr>
            </tbody>
          </table>
          <table className="table">
            <thead>
              <tr>
                <th>Categoria prodotti</th>
                <th className="text-right">Vendite</th>
                <th className="text-right">Fatturato</th>
              </tr>
            </thead>
            <tbody>
              {d.prodotti.map((r) => (
                <tr key={r.categoria}>
                  <td>{r.categoria}</td>
                  <td className="text-right">{r.vendite}</td>
                  <td className="text-right">{eur(r.fatturato)}</td>
                </tr>
              ))}
              <tr className="bg-ivory/60 font-semibold">
                <td>Totale prodotti</td>
                <td className="text-right">{d.totProdotti.vendite}</td>
                <td className="text-right">{eur(d.totProdotti.fatturato)}</td>
              </tr>
            </tbody>
          </table>
        </Blocco>
      ))}
    </div>
  );
}

type Coef = Awaited<ReturnType<typeof import("@/lib/stats/queries").coefficienteOperatori>>;
export function CoefficienteReport({ dati }: { dati: Coef }) {
  return (
    <div className="space-y-3">
      <p className="text-xs text-grey">Punti = fatturato dell&apos;operatore × coefficiente personale (impostato in Impostazioni → Operatori). Rapporto = punti per unità venduta.</p>
      {dati.map((d, i) => (
        <Blocco
          key={d.operatore.id}
          titolo={
            <>
              <Pallino color={d.operatore.color} />
              {d.operatore.name} <span className="ml-2 text-xs font-normal normal-case text-grey">coeff. {dec(d.operatore.coefficient, 2)}</span>
            </>
          }
          destra={<b>{dec(d.totale)}</b>}
          aperto={i === 0}
        >
          <table className="table">
            <thead>
              <tr>
                <th>-</th>
                <th className="text-right">Quantità</th>
                <th className="text-right">Punti</th>
                <th className="text-right">Rapporto</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Servizi</td>
                <td className="text-right">{d.servizi.quantita}</td>
                <td className="text-right">{dec(d.servizi.punti)}</td>
                <td className="text-right">{dec(d.servizi.rapporto)}</td>
              </tr>
              <tr>
                <td>Prodotti</td>
                <td className="text-right">{d.prodotti.quantita}</td>
                <td className="text-right">{dec(d.prodotti.punti)}</td>
                <td className="text-right">{dec(d.prodotti.rapporto)}</td>
              </tr>
              <tr className="bg-ivory/60 font-semibold">
                <td>Totale</td>
                <td className="text-right">{d.servizi.quantita + d.prodotti.quantita}</td>
                <td className="text-right">{dec(d.totale)}</td>
                <td className="text-right">{dec(d.servizi.quantita + d.prodotti.quantita ? d.totale / (d.servizi.quantita + d.prodotti.quantita) : 0)}</td>
              </tr>
            </tbody>
          </table>
        </Blocco>
      ))}
    </div>
  );
}

type Promo = Awaited<ReturnType<typeof import("@/lib/stats/queries").promozioniOperatori>>;
export function PromozioniReport({ dati }: { dati: Promo }) {
  const Tab = ({ titolo, righe, tot }: { titolo: string; righe: Promo[number]["abbonamenti"]; tot: Promo[number]["totAbb"] }) => (
    <>
      <thead>
        <tr>
          <th>{titolo}</th>
          <th className="text-right">Quantità</th>
          <th className="text-right">Fatturato</th>
        </tr>
      </thead>
      <tbody>
        {righe.length === 0 && (
          <tr>
            <td className="text-grey">— —</td>
            <td className="text-right">0</td>
            <td className="text-right">{eur(0)}</td>
          </tr>
        )}
        {righe.map((r) => (
          <tr key={r.nome}>
            <td>{r.nome}</td>
            <td className="text-right">{r.quantita}</td>
            <td className="text-right">{eur(r.fatturato)}</td>
          </tr>
        ))}
        <tr className="bg-ivory/60 font-semibold">
          <td>Totale {titolo.toLowerCase()}</td>
          <td className="text-right">{tot.quantita}</td>
          <td className="text-right">{eur(tot.fatturato)}</td>
        </tr>
      </tbody>
    </>
  );
  return (
    <div className="space-y-3">
      {dati.map((d, i) => (
        <Blocco
          key={d.operatore.id}
          titolo={
            <>
              <Pallino color={d.operatore.color} />
              {d.operatore.name}
            </>
          }
          destra={<b>{eur(d.totAbb.fatturato + d.totPre.fatturato)}</b>}
          aperto={i === 0}
        >
          <table className="table">
            <Tab titolo="Abbonamenti" righe={d.abbonamenti} tot={d.totAbb} />
            <Tab titolo="Credito prepagato" righe={d.prepagato} tot={d.totPre} />
            <tbody>
              <tr className="bg-ivory/60 font-semibold">
                <td>Totale abbonamenti + prepagate</td>
                <td className="text-right">{d.totAbb.quantita + d.totPre.quantita}</td>
                <td className="text-right">{eur(d.totAbb.fatturato + d.totPre.fatturato)}</td>
              </tr>
            </tbody>
          </table>
        </Blocco>
      ))}
    </div>
  );
}

type Cons = Awaited<ReturnType<typeof import("@/lib/stats/queries").percentualeConsulenza>>;
export function ConsulenzaReport({ dati }: { dati: Cons }) {
  return (
    <div className="space-y-3">
      {dati.map((d, i) => (
        <Blocco
          key={d.operatore.id}
          titolo={
            <>
              <Pallino color={d.operatore.color} />
              {d.operatore.name} <span className="ml-2 font-normal normal-case text-grey">· Percentuale consulenza servizio {dec(d.percentuale, 0)}%</span>
            </>
          }
          destra={<b>{eur(d.totale)}</b>}
          aperto={i === 0}
        >
          <table className="table">
            <thead>
              <tr>
                <th>Servizio</th>
                <th className="text-right">Consulenze totali</th>
                <th className="text-right">Valore totale</th>
                <th className="text-right">Proposta totale</th>
                <th className="text-right">Totale</th>
              </tr>
            </thead>
            <tbody>
              {d.servizi.map((r) => (
                <tr key={r.nome}>
                  <td>{r.nome}</td>
                  <td className="text-right">{r.consulenze}</td>
                  <td className="text-right">{eur(r.valore)}</td>
                  <td className="text-right">{eur(r.proposta)}</td>
                  <td className="text-right">{eur(r.totale)}</td>
                </tr>
              ))}
              <tr className="bg-ivory/60 font-semibold">
                <td>Totale servizi</td>
                <td className="text-right">{d.consulenze}</td>
                <td className="text-right">{eur(0)}</td>
                <td className="text-right">{eur(d.totale)}</td>
                <td className="text-right">{eur(d.totale)}</td>
              </tr>
            </tbody>
            <thead>
              <tr>
                <th>Categoria</th>
                <th className="text-right">Esecuzioni totali</th>
                <th className="text-right">Valore totale</th>
                <th className="text-right">Proposta totale</th>
                <th className="text-right">Totale</th>
              </tr>
            </thead>
            <tbody>
              {d.categorie.map((r) => (
                <tr key={r.nome}>
                  <td>{r.nome}</td>
                  <td className="text-right">{r.esecuzioni}</td>
                  <td className="text-right">{eur(r.valore)}</td>
                  <td className="text-right">{eur(r.proposta)}</td>
                  <td className="text-right">{eur(r.totale)}</td>
                </tr>
              ))}
              <tr className="bg-ivory/60 font-semibold">
                <td>Consulenza {dec(d.percentuale, 0)}%</td>
                <td colSpan={3} />
                <td className="text-right">{eur(d.totale)}</td>
              </tr>
            </tbody>
          </table>
        </Blocco>
      ))}
    </div>
  );
}

type Pres = Awaited<ReturnType<typeof import("@/lib/stats/queries").presenzeOperatori>>;
export function PresenzeReport({ dati }: { dati: Pres }) {
  return (
    <div className="space-y-3">
      <div className="card overflow-x-auto">
        <table className="table">
          <thead>
            <tr>
              <th>Operatore</th>
              <th className="text-right">Giorni previsti da turno</th>
              <th className="text-right">Assenze</th>
              <th className="text-right">Giorni di presenza</th>
              <th className="text-right">Giorni con incassi</th>
            </tr>
          </thead>
          <tbody>
            {dati.map((d) => (
              <tr key={d.operatore.id}>
                <td>
                  <Pallino color={d.operatore.color} />
                  {d.operatore.name}
                </td>
                <td className="text-right">{d.previsti}</td>
                <td className="text-right">{d.assenze}</td>
                <td className="text-right font-semibold">{d.presenti}</td>
                <td className="text-right">{d.conIncassi}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {dati.map((d) => (
        <Blocco key={d.operatore.id} titolo={d.operatore.name} aperto={false} destra={<span className="text-sm text-grey">dettaglio giorni</span>}>
          <div className="grid grid-cols-7 gap-1 p-3 text-center text-xs sm:grid-cols-10 lg:grid-cols-14">
            {d.dettaglio.map((g) => (
              <div
                key={g.data.toISOString()}
                title={`${dataIt(g.data)}${g.nota ? " · " + g.nota : ""}`}
                className={`rounded-md px-1 py-1.5 ${g.assente ? "bg-danger/15 text-danger" : g.incassi ? "bg-ok/15 text-ok" : g.turno ? "bg-ivory text-charcoal" : "text-grey/50"}`}
              >
                {dataIt(g.data, "d/M")}
              </div>
            ))}
          </div>
          <p className="px-3 pb-3 text-xs text-grey">Verde: giornata con incassi · Beige: turno previsto · Rosso: assenza registrata</p>
        </Blocco>
      ))}
    </div>
  );
}

export function TimbratureReport() {
  return (
    <div className="card p-6 text-sm text-grey">
      <p>Le timbrature con badge non sono attive nel gestionale Titanio.</p>
      <p className="mt-2">
        Le presenze degli operatori sono calcolate dai turni impostati e dalle assenze registrate in agenda: vedi il report <b className="text-black">Presenze</b>. Se vuoi attivare le timbrature con
        ingresso e uscita, si possono aggiungere in un secondo momento.
      </p>
    </div>
  );
}

export const pctLabel = pct;
export type { Periodo };
