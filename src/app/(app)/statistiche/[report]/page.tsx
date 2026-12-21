import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import * as Q from "@/lib/stats/queries";
import { type PresetKey, risolviPeriodo, type Periodo } from "@/lib/stats/periodo";
import { trovaReport } from "@/components/statistiche/reportIndex";
import { ReportShell, type Filtro } from "@/components/statistiche/ReportShell";
import {
  CoefficienteReport,
  ConsulenzaReport,
  DettagliatoReport,
  PresenzeReport,
  ProduttivitaCategoriaReport,
  ProduttivitaReport,
  PromozioniReport,
  RiepilogoReport,
  TimbratureReport,
} from "@/components/statistiche/ReportEntrate";
import {
  AbbonamentiReport,
  AppuntamentiReport,
  MovimentiMagazzinoReport,
  PrepagatoReport,
  ProdottiReport,
  ScadenzeReport,
  ServiziReport,
  SospesiReport,
  SottoscortaReport,
  SpeseReport,
  ValoreMagazzinoReport,
} from "@/components/statistiche/ReportAltri";

export const dynamic = "force-dynamic";

type SP = Record<string, string | undefined>;

const PRESET_DI: Record<string, PresetKey> = {
  "riepilogo-giornaliero": "giornaliero",
  "riepilogo-giorno-precedente": "giorno_precedente",
  "riepilogo-settimana-precedente": "settimana_precedente",
  "riepilogo-settimana-corrente": "settimana_corrente",
  "riepilogo-mese-precedente": "mese_precedente",
  "riepilogo-mese-corrente": "mese_corrente",
  "riepilogo-periodico": "periodico",
};

export async function generateMetadata({ params }: { params: Promise<{ report: string }> }) {
  const { report } = await params;
  return { title: trovaReport(report)?.titolo ?? "Statistiche" };
}

export default async function ReportPage({ params, searchParams }: { params: Promise<{ report: string }>; searchParams: Promise<SP> }) {
  await requireAdmin();
  const { report } = await params;
  const sp = await searchParams;
  const voce = trovaReport(report);
  if (!voce) notFound();

  const soloAttivi = sp.operatori !== "tutti";
  const filtroOperatori: Filtro = {
    tipo: "select",
    name: "operatori",
    label: "Operatori analizzati",
    value: soloAttivi ? "attivi" : "tutti",
    opzioni: [
      { value: "attivi", label: "Solo operatori attivi" },
      { value: "tutti", label: "Tutti gli operatori" },
    ],
  };
  const shell = (p: Periodo | undefined, extra: Partial<Parameters<typeof ReportShell>[0]>, body: React.ReactNode) => (
    <ReportShell slug={report} titolo={voce.titolo} periodo={p} {...extra}>
      {body}
    </ReportShell>
  );

  // ---- Riepilogo entrate
  if (report in PRESET_DI) {
    const p = risolviPeriodo(sp, PRESET_DI[report]);
    const [vendite, spese] = await Promise.all([Q.caricaVendite(p), Q.speseTotali(p)]);
    const r = Q.calcolaRiepilogo(vendite, spese, p);
    return shell(p, { presetTabs: true, mostraPeriodo: p.preset === "periodico" }, <RiepilogoReport r={r} vendite={vendite} />);
  }
  if (report === "dettagliato") {
    const p = risolviPeriodo(sp, "periodico");
    return shell(p, {}, <DettagliatoReport settimane={await Q.dettagliato(p)} />);
  }

  // ---- Operatori
  if (report === "produttivita-operatori") {
    const p = risolviPeriodo(sp);
    return shell(p, { filtri: [filtroOperatori] }, <ProduttivitaReport dati={await Q.produttivitaOperatori(p, soloAttivi)} />);
  }
  if (report === "produttivita-operatori-categoria") {
    const p = risolviPeriodo(sp);
    return shell(p, { filtri: [filtroOperatori] }, <ProduttivitaCategoriaReport dati={await Q.produttivitaPerCategoria(p, soloAttivi)} />);
  }
  if (report === "coefficiente-operatori") {
    const p = risolviPeriodo(sp, "periodico");
    return shell(p, { filtri: [filtroOperatori] }, <CoefficienteReport dati={await Q.coefficienteOperatori(p, soloAttivi)} />);
  }
  if (report === "promozioni-operatori") {
    const p = risolviPeriodo(sp);
    return shell(p, { filtri: [filtroOperatori] }, <PromozioniReport dati={await Q.promozioniOperatori(p, soloAttivi)} />);
  }
  if (report === "percentuale-consulenza") {
    const p = risolviPeriodo(sp);
    return shell(p, { filtri: [filtroOperatori] }, <ConsulenzaReport dati={await Q.percentualeConsulenza(p, soloAttivi)} />);
  }
  if (report === "timbrature") {
    return shell(undefined, { mostraPeriodo: false }, <TimbratureReport />);
  }
  if (report === "presenze-operatori") {
    const p = risolviPeriodo(sp);
    return shell(p, { filtri: [filtroOperatori] }, <PresenzeReport dati={await Q.presenzeOperatori(p, soloAttivi)} />);
  }

  // ---- Servizi
  if (report === "servizi-per-esecuzioni" || report === "servizi-per-fatturato") {
    const p = risolviPeriodo(sp);
    const ordine = report === "servizi-per-esecuzioni" ? "esecuzioni" : "fatturato";
    const perCategoria = sp.categorie === "1";
    const filtri: Filtro[] = [{ tipo: "toggle", name: "categorie", label: "Visualizzazione", descrizione: "Raggruppa i servizi in base alla categoria di appartenenza", checked: perCategoria }];
    return shell(p, { filtri }, <ServiziReport dati={await Q.serviziRanking(p, ordine, perCategoria)} ordine={ordine} />);
  }
  if (report === "abbonamenti") {
    const p = risolviPeriodo(sp);
    return shell(p, {}, <AbbonamentiReport dati={await Q.abbonamentiVenduti(p)} />);
  }
  if (report === "credito-prepagato") {
    const p = risolviPeriodo(sp);
    return shell(p, {}, <PrepagatoReport dati={await Q.creditoPrepagato(p)} />);
  }

  // ---- Prodotti
  if (report === "prodotti-per-vendite" || report === "prodotti-per-fatturato" || report === "prodotti-redditizi") {
    const p = risolviPeriodo(sp, "periodico");
    const def = report === "prodotti-per-vendite" ? "vendite" : report === "prodotti-per-fatturato" ? "fatturato" : "margine";
    const ordine = (["vendite", "fatturato", "margine"].includes(sp.ordina ?? "") ? sp.ordina : def) as "vendite" | "fatturato" | "margine";
    const conIva = sp.iva === "con";
    const forn = await Q.fornitori();
    const filtri: Filtro[] = [
      { tipo: "select", name: "fornitore", label: "Fornitore", value: sp.fornitore ?? "", opzioni: [{ value: "", label: "Tutti i fornitori" }, ...forn.map((f) => ({ value: f.id, label: f.name }))] },
      { tipo: "select", name: "iva", label: "Costo / Margine", value: conIva ? "con" : "senza", opzioni: [{ value: "senza", label: "Senza IVA" }, { value: "con", label: "Con IVA" }] },
      { tipo: "select", name: "ordina", label: "Ordina per", value: ordine, opzioni: [{ value: "vendite", label: "Vendite" }, { value: "fatturato", label: "Fatturato" }, { value: "margine", label: "Margine" }] },
    ];
    return shell(p, { filtri }, <ProdottiReport dati={await Q.prodottiRanking(p, { ordine, fornitoreId: sp.fornitore || null, conIva })} ordine={ordine} />);
  }
  if (report === "sottoscorta") {
    return shell(undefined, { mostraPeriodo: false }, <SottoscortaReport dati={await Q.sottoscorta()} />);
  }
  if (report === "valore-magazzino") {
    const base = sp.base === "vendita" ? "vendita" : "acquisto";
    const filtri: Filtro[] = [{ tipo: "select", name: "base", label: "Dato di riferimento", value: base, opzioni: [{ value: "acquisto", label: "Costo di acquisto" }, { value: "vendita", label: "Prezzo di vendita" }] }];
    return shell(undefined, { mostraPeriodo: false, filtri }, <ValoreMagazzinoReport dati={await Q.valoreMagazzino(base)} base={base} />);
  }
  if (report === "movimenti-magazzino") {
    const p = risolviPeriodo(sp);
    return shell(p, {}, <MovimentiMagazzinoReport dati={await Q.movimentiMagazzino(p)} />);
  }

  // ---- Spese
  if (report === "spese") {
    const p = risolviPeriodo(sp, "periodico");
    return shell(p, {}, <SpeseReport dati={await Q.speseReport(p)} />);
  }
  if (report === "scadenze") {
    const p = risolviPeriodo(sp, "periodico");
    const filtri: Filtro[] = [{ tipo: "text", name: "q", label: "Descrizione", value: sp.q ?? "", placeholder: "Cerca nella descrizione" }];
    return shell(p, { filtri }, <ScadenzeReport dati={await Q.scadenze(p)} filtro={sp.q ?? ""} />);
  }

  // ---- Clienti
  if (report === "sospesi-aperti") {
    return shell(undefined, { mostraPeriodo: false }, <SospesiReport dati={await Q.sospesiAperti()} />);
  }
  if (report === "appuntamenti") {
    const p = risolviPeriodo(sp);
    return shell(p, {}, <AppuntamentiReport dati={await Q.appuntamentiReport(p)} />);
  }
  notFound();
}
