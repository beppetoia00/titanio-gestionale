"use client";

import { useState } from "react";
import { Donut, LineChart } from "@/components/charts/Charts";
import type { Riepilogo } from "@/lib/stats/queries";

const eur = (v: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(v);
const int = (v: number) => new Intl.NumberFormat("it-IT").format(v);

type Andamento = Awaited<ReturnType<typeof import("@/lib/stats/queries").andamentoAnnuale>>;

export function StatisticheHome({
  andamento,
  riepiloghi,
}: {
  andamento: Andamento;
  riepiloghi: { mese: Riepilogo; oggi: Riepilogo; ieri: Riepilogo };
}) {
  const [grafici, setGrafici] = useState(true);
  const [metrica, setMetrica] = useState<"fatturato" | "scontrinoMedio" | "presenze">("fatturato");
  const [tab, setTab] = useState<"mese" | "oggi" | "ieri">("mese");
  const r = riepiloghi[tab];
  const labels = andamento.confronto[0]?.valori.map((v) => v.mese) ?? [];
  const series = andamento.confronto.map((a) => ({
    name: String(a.anno),
    values: a.valori.map((v) => (v.futuro ? null : v[metrica])),
  }));
  const delta = andamento.annoPrecedenteAdOggi.fatturato
    ? ((andamento.annoCorrenteAdOggi.fatturato - andamento.annoPrecedenteAdOggi.fatturato) / andamento.annoPrecedenteAdOggi.fatturato) * 100
    : null;

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-4xl">Statistiche</h1>
        <button type="button" className="btn-primary text-xs uppercase tracking-widest" onClick={() => setGrafici((g) => !g)}>
          {grafici ? "Nascondi grafici" : "Mostra grafici"}
        </button>
      </div>

      {grafici && (
        <section className="card p-5 sm:p-6">
          <h2 className="text-center text-2xl">Andamento annuale</h2>
          <div className="mt-3 flex justify-center gap-1 border-b border-sand/60">
            {(
              [
                ["fatturato", "Fatturato"],
                ["scontrinoMedio", "Scontrino medio"],
                ["presenze", "Presenze"],
              ] as const
            ).map(([k, l]) => (
              <button key={k} type="button" className={`tab ${metrica === k ? "tab-active" : ""}`} onClick={() => setMetrica(k)}>
                {l}
              </button>
            ))}
          </div>
          <div className="mt-5">
            <LineChart labels={labels} series={series} format={metrica === "presenze" ? "number" : "eur"} />
          </div>
          <div className="mt-4 grid gap-3 text-center text-sm sm:grid-cols-3">
            <div className="kpi rounded-xl bg-ivory/60 p-3">
              <p className="kpi-label">Fatturato ad oggi</p>
              <p className="kpi-value font-display">{eur(andamento.annoCorrenteAdOggi.fatturato)}</p>
              <p className="text-xs text-grey">{int(andamento.annoCorrenteAdOggi.presenze)} presenze</p>
            </div>
            <div className="kpi rounded-xl bg-ivory/60 p-3">
              <p className="kpi-label">Stesso periodo anno precedente</p>
              <p className="kpi-value font-display">{eur(andamento.annoPrecedenteAdOggi.fatturato)}</p>
              <p className="text-xs text-grey">{int(andamento.annoPrecedenteAdOggi.presenze)} presenze</p>
            </div>
            <div className="kpi rounded-xl bg-ivory/60 p-3">
              <p className="kpi-label">Variazione</p>
              <p className={`kpi-value font-display ${delta === null ? "" : delta >= 0 ? "text-ok" : "text-danger"}`}>
                {delta === null ? "—" : `${delta >= 0 ? "+" : ""}${delta.toFixed(1)}%`}
              </p>
              <p className="text-xs text-grey">fatturato anno su anno</p>
            </div>
          </div>
          <details className="mt-4 text-sm">
            <summary className="cursor-pointer text-grey">Tabella dei valori</summary>
            <div className="mt-2 overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>Anno</th>
                    {labels.map((l) => (
                      <th key={l} className="text-right">
                        {l}
                      </th>
                    ))}
                    <th className="text-right">Totale</th>
                  </tr>
                </thead>
                <tbody>
                  {andamento.confronto.map((a) => (
                    <tr key={a.anno}>
                      <td className="font-medium">{a.anno}</td>
                      {a.valori.map((v) => (
                        <td key={v.mese} className="text-right">
                          {v.futuro ? "—" : metrica === "presenze" ? int(v.presenze) : eur(v[metrica])}
                        </td>
                      ))}
                      <td className="text-right font-semibold">
                        {metrica === "presenze"
                          ? int(a.valori.reduce((s, v) => s + v.presenze, 0))
                          : metrica === "fatturato"
                            ? eur(a.valori.reduce((s, v) => s + v.fatturato, 0))
                            : eur(a.valori.reduce((s, v) => s + v.presenze, 0) ? a.valori.reduce((s, v) => s + v.fatturato, 0) / a.valori.reduce((s, v) => s + v.presenze, 0) : 0)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </section>
      )}

      <section className="card p-5 sm:p-6">
        <h2 className="text-center text-2xl">Riepilogo</h2>
        <div className="mt-3 flex justify-center gap-1 border-b border-sand/60">
          {(
            [
              ["mese", "Mese corrente"],
              ["oggi", "Oggi"],
              ["ieri", "Ieri"],
            ] as const
          ).map(([k, l]) => (
            <button key={k} type="button" className={`tab ${tab === k ? "tab-active" : ""}`} onClick={() => setTab(k)}>
              {l}
            </button>
          ))}
        </div>
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:gap-4">
          {[
            { v: eur(r.fatturato), l: "Fatturato" },
            { v: eur(r.corrispettivi), l: "Corrispettivi" },
            { v: eur(r.scontrinoMedio), l: "Scontrino medio" },
            { v: int(r.presenze), l: "Presenze" },
            { v: int(r.nuoviClienti), l: "Nuovi clienti" },
            { v: int(r.movimentati), l: "Movimentati" },
            { v: eur(r.spese), l: "Spese totali", tone: "border-danger/50 bg-danger/5" },
            { v: eur(r.margine), l: "Margine totale", tone: "border-ok/50 bg-ok/5" },
            { v: eur(r.iva), l: "Iva", tone: "border-warn/50 bg-warn/5" },
          ].map((k) => (
            <div key={k.l} className={`rounded-2xl border p-4 text-center ${k.tone ?? "border-gold/40 bg-ivory/40"}`}>
              <p className="font-display text-xl sm:text-2xl">{k.v}</p>
              <p className="text-xs text-grey sm:text-sm">{k.l}</p>
            </div>
          ))}
        </div>
        {grafici && (
          <div className="mt-5 grid gap-4 md:grid-cols-3">
            <Donut
              title="Presenze"
              slices={[
                { label: "Donne di ritorno", value: r.donneDiRitorno },
                { label: "Donne nuove", value: r.donneNuove },
                { label: "Uomini di ritorno", value: r.uominiDiRitorno },
                { label: "Uomini nuovi", value: r.uominiNuovi },
              ]}
            />
            <Donut
              title="Movimentati"
              slices={[
                { label: "Donne", value: r.movimentatiDonne },
                { label: "Uomini", value: r.movimentatiUomini },
                { label: "Non indicato", value: Math.max(0, r.movimentati - r.movimentatiDonne - r.movimentatiUomini) },
              ]}
            />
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
      </section>
    </>
  );
}
