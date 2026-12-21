import {
  AlertTriangle,
  BarChart3,
  Boxes,
  CalendarCheck,
  CalendarDays,
  CalendarRange,
  Clock,
  Coins,
  CreditCard,
  Gift,
  Layers,
  type LucideIcon,
  PackageSearch,
  Percent,
  Receipt,
  Scale,
  Scissors,
  ShoppingBag,
  Sparkles,
  Sun,
  Sunrise,
  Table2,
  Tags,
  TrendingUp,
  UserCheck,
  Users,
  Wallet,
  Warehouse,
} from "lucide-react";

export type VoceReport = { slug: string; titolo: string; descrizione: string; icona: LucideIcon };

/** Indice dei report, identico alla sezione Statistiche di WeGest. */
export const GRUPPI_REPORT: { titolo: string; voci: VoceReport[] }[] = [
  {
    titolo: "Riepilogo entrate",
    voci: [
      { slug: "riepilogo-giornaliero", titolo: "Riepilogo giornaliero", descrizione: "Riepilogo dei movimenti emessi nella giornata corrente", icona: Sun },
      { slug: "riepilogo-giorno-precedente", titolo: "Riepilogo giorno precedente", descrizione: "Riepilogo dei movimenti emessi nella giornata precedente", icona: Sunrise },
      { slug: "riepilogo-settimana-precedente", titolo: "Riepilogo settimana precedente", descrizione: "Riepilogo dei movimenti emessi tra il lunedì e la domenica della settimana precedente", icona: CalendarRange },
      { slug: "riepilogo-settimana-corrente", titolo: "Riepilogo settimana corrente", descrizione: "Riepilogo dei movimenti emessi a partire dal lunedì della settimana corrente", icona: CalendarDays },
      { slug: "riepilogo-mese-precedente", titolo: "Riepilogo mese precedente", descrizione: "Riepilogo dei movimenti emessi nel mese precedente", icona: CalendarCheck },
      { slug: "riepilogo-mese-corrente", titolo: "Riepilogo mese corrente", descrizione: "Riepilogo dei movimenti emessi dall'inizio del mese ad oggi", icona: BarChart3 },
      { slug: "riepilogo-periodico", titolo: "Riepilogo periodico", descrizione: "Riepilogo dei movimenti emessi tra due date definibili", icona: CalendarRange },
      { slug: "dettagliato", titolo: "Dettagliato", descrizione: "Dettaglio suddiviso per settimane", icona: Table2 },
    ],
  },
  {
    titolo: "Operatori",
    voci: [
      { slug: "produttivita-operatori", titolo: "Produttività operatori", descrizione: "Analisi dei servizi eseguiti e delle vendite effettuate da ogni operatore", icona: Users },
      { slug: "produttivita-operatori-categoria", titolo: "Produttività operatori per categoria", descrizione: "Analisi dei servizi eseguiti e prodotti venduti da ogni operatore raggruppati per categoria", icona: Layers },
      { slug: "coefficiente-operatori", titolo: "Coefficiente produttività operatori", descrizione: "Produttività degli operatori calcolata in base al coefficiente personale", icona: Scale },
      { slug: "promozioni-operatori", titolo: "Promozioni operatori", descrizione: "Abbonamenti e credito prepagato venduti", icona: Gift },
      { slug: "percentuale-consulenza", titolo: "Percentuale consulenza", descrizione: "I servizi venduti in consulenza dagli operatori", icona: Percent },
      { slug: "timbrature", titolo: "Timbrature", descrizione: "Le timbrature effettuate dagli operatori", icona: Clock },
      { slug: "presenze-operatori", titolo: "Presenze", descrizione: "I giorni di presenza degli operatori, con le timbrature", icona: UserCheck },
    ],
  },
  {
    titolo: "Servizi",
    voci: [
      { slug: "servizi-per-esecuzioni", titolo: "Servizi per numero di esecuzione", descrizione: "Analisi dei servizi ordinati per numero di esecuzioni", icona: Scissors },
      { slug: "servizi-per-fatturato", titolo: "Servizi per fatturato", descrizione: "Analisi dei servizi ordinati per fatturato generato", icona: TrendingUp },
      { slug: "abbonamenti", titolo: "Abbonamenti", descrizione: "Abbonamenti venduti", icona: Tags },
      { slug: "credito-prepagato", titolo: "Credito prepagato", descrizione: "Credito prepagato venduto", icona: CreditCard },
    ],
  },
  {
    titolo: "Prodotti",
    voci: [
      { slug: "prodotti-per-vendite", titolo: "Prodotti per numero di vendite", descrizione: "Analisi dei prodotti ordinati per numero di vendite", icona: ShoppingBag },
      { slug: "prodotti-per-fatturato", titolo: "Prodotti per fatturato", descrizione: "Analisi dei prodotti ordinati per fatturato generato", icona: Coins },
      { slug: "prodotti-redditizi", titolo: "Prodotti più redditizi", descrizione: "Analisi dei prodotti ordinati per margine sviluppato", icona: Sparkles },
      { slug: "sottoscorta", titolo: "Sottoscorta", descrizione: "Elenco dei prodotti in sottoscorta", icona: AlertTriangle },
      { slug: "valore-magazzino", titolo: "Valore magazzino", descrizione: "Valore dei prodotti in magazzino", icona: Warehouse },
      { slug: "movimenti-magazzino", titolo: "Report movimenti magazzino", descrizione: "Report dei movimenti dei prodotti", icona: Boxes },
    ],
  },
  {
    titolo: "Spese",
    voci: [
      { slug: "spese", titolo: "Spese", descrizione: "Spese affrontate, suddivise per periodo e tipo", icona: Wallet },
      { slug: "scadenze", titolo: "Scadenze", descrizione: "Scadenze pagamenti da effettuare", icona: Receipt },
    ],
  },
  {
    titolo: "Clienti",
    voci: [
      { slug: "sospesi-aperti", titolo: "Sospesi aperti", descrizione: "Elenco dei sospesi di pagamento ancora aperti", icona: PackageSearch },
      { slug: "appuntamenti", titolo: "Appuntamenti", descrizione: "Analisi degli appuntamenti", icona: CalendarCheck },
    ],
  },
];

export const TUTTI_I_REPORT = GRUPPI_REPORT.flatMap((g) => g.voci);
export const trovaReport = (slug: string) => TUTTI_I_REPORT.find((v) => v.slug === slug) ?? null;
