import { endOfMonth, format, getISODay, startOfMonth, startOfWeek, endOfWeek, startOfYear, subYears } from "date-fns";
import { it } from "date-fns/locale";
import { prisma } from "@/lib/db";
import { num } from "@/lib/money";
import type { Gender, PaymentMethod } from "@/generated/prisma/client";
import { type Periodo, giorni as giorniPeriodo, rangeWhere, iso } from "./periodo";

/* ---------- caricamento vendite del periodo (base di quasi tutti i report) ---------- */

export type Riga = {
  type: string;
  serviceId: string | null;
  productId: string | null;
  name: string;
  operatorId: string | null;
  quantity: number;
  price: number;
  proposal: boolean;
  categoria: string;
  fornitore: string;
  fornitoreId: string | null;
  costoUnit: number; // prezzo d'acquisto iva esclusa
  iva: number;
};
export type Vendita = {
  id: string;
  number: number;
  date: Date;
  day: string;
  total: number;
  fiscale: boolean;
  suspended: number;
  clientId: string | null;
  clientName: string;
  gender: Gender | null;
  nuovo: boolean; // cliente registrato nel periodo
  items: Riga[];
  payments: { method: PaymentMethod; amount: number }[];
};

export async function caricaVendite(p: Periodo): Promise<Vendita[]> {
  const rows = await prisma.sale.findMany({
    where: { date: rangeWhere(p), status: { not: "ANNULLATO" } },
    orderBy: { date: "asc" },
    select: {
      id: true,
      number: true,
      date: true,
      total: true,
      documentType: true,
      suspended: true,
      clientId: true,
      client: { select: { firstName: true, lastName: true, gender: true, registeredAt: true } },
      items: {
        select: {
          type: true,
          serviceId: true,
          productId: true,
          name: true,
          operatorId: true,
          quantity: true,
          price: true,
          proposal: true,
          service: { select: { category: { select: { name: true } } } },
          product: { select: { purchasePrice: true, vat: true, supplierId: true, supplier: { select: { name: true } }, category: { select: { name: true } } } },
        },
      },
      payments: { select: { method: true, amount: true } },
    },
  });
  return rows.map((s) => ({
    id: s.id,
    number: s.number,
    date: s.date,
    day: iso(s.date),
    total: num(s.total),
    fiscale: s.documentType !== "NESSUNO",
    suspended: num(s.suspended),
    clientId: s.clientId,
    clientName: s.client ? `${s.client.lastName} ${s.client.firstName}`.trim() : "—",
    gender: s.client?.gender ?? null,
    nuovo: !!s.client && s.client.registeredAt >= p.dal && s.client.registeredAt <= p.al,
    items: s.items.map((i) => ({
      type: i.type,
      serviceId: i.serviceId,
      productId: i.productId,
      name: i.name,
      operatorId: i.operatorId,
      quantity: i.quantity,
      price: num(i.price),
      proposal: i.proposal,
      categoria: i.type === "SERVIZIO" ? (i.service?.category?.name ?? "Senza categoria") : (i.product?.category?.name ?? "Senza categoria"),
      fornitore: i.product?.supplier?.name ?? "Senza fornitore",
      fornitoreId: i.product?.supplierId ?? null,
      costoUnit: num(i.product?.purchasePrice),
      iva: i.product?.vat ?? 22,
    })),
    payments: s.payments.map((x) => ({ method: x.method, amount: num(x.amount) })),
  }));
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const by = <T, K extends string>(xs: T[], k: (x: T) => K) =>
  xs.reduce<Record<K, T[]>>((acc, x) => ((acc[k(x)] ??= []).push(x), acc), {} as Record<K, T[]>);

/* ---------- Riepilogo (come WeGest: Fatturato, Corrispettivi, Scontrino medio, Presenze…) ---------- */

export type Riepilogo = ReturnType<typeof calcolaRiepilogo>;

export function calcolaRiepilogo(v: Vendita[], spese: number, p: Periodo) {
  const fatturato = sum(v.map((s) => s.total));
  const presenze = v.length;
  const clienti = new Set(v.filter((s) => s.clientId).map((s) => s.clientId as string));
  const fisc = v.filter((s) => s.fiscale);
  const corrispettivi = sum(fisc.map((s) => s.total));
  const corrServizi = sum(fisc.flatMap((s) => s.items.filter((i) => i.type === "SERVIZIO").map((i) => i.price)));
  const corrProdotti = sum(fisc.flatMap((s) => s.items.filter((i) => i.type === "PRODOTTO").map((i) => i.price)));
  const uomini = v.filter((s) => s.gender === "M");
  const donne = v.filter((s) => s.gender === "F");
  const gg = new Set(v.map((s) => s.day)).size;
  const nuoviIds = new Set(v.filter((s) => s.nuovo && s.clientId).map((s) => s.clientId as string));
  const movU = new Set(uomini.filter((s) => s.clientId).map((s) => s.clientId as string));
  const movD = new Set(donne.filter((s) => s.clientId).map((s) => s.clientId as string));
  const uominiNuovi = [...movU].filter((id) => nuoviIds.has(id)).length;
  const donneNuove = [...movD].filter((id) => nuoviIds.has(id)).length;
  const contanti = sum(v.flatMap((s) => s.payments.filter((x) => x.method === "CONTANTI").map((x) => x.amount)));
  return {
    periodo: p,
    fatturato,
    corrispettivi,
    corrServizi,
    corrProdotti,
    presenze,
    scontrinoMedio: presenze ? fatturato / presenze : 0,
    ficheUomo: uomini.length ? sum(uomini.map((s) => s.total)) / uomini.length : 0,
    ficheDonna: donne.length ? sum(donne.map((s) => s.total)) / donne.length : 0,
    giorniLavorati: gg,
    presenzePerGiorno: gg ? presenze / gg : 0,
    totalePerGiorno: gg ? fatturato / gg : 0,
    movimentati: clienti.size,
    movimentatiUomini: movU.size,
    movimentatiDonne: movD.size,
    nuoviClienti: nuoviIds.size,
    uominiNuovi,
    uominiDiRitorno: movU.size - uominiNuovi,
    donneNuove,
    donneDiRitorno: movD.size - donneNuove,
    servizi: sum(v.flatMap((s) => s.items.filter((i) => i.type === "SERVIZIO").map((i) => i.price))),
    prodotti: sum(v.flatMap((s) => s.items.filter((i) => i.type === "PRODOTTO").map((i) => i.price))),
    spese,
    margine: fatturato - spese,
    iva: corrispettivi * (22 / 122),
    saldoCassa: contanti,
    ricevuteDa: v.length ? Math.min(...v.map((s) => s.number)) : null,
    ricevuteA: v.length ? Math.max(...v.map((s) => s.number)) : null,
  };
}

export async function speseTotali(p: Periodo) {
  const r = await prisma.expense.aggregate({ where: { date: rangeWhere(p) }, _sum: { amount: true } });
  return num(r._sum.amount);
}

export async function riepilogo(p: Periodo) {
  const [v, spese] = await Promise.all([caricaVendite(p), speseTotali(p)]);
  return calcolaRiepilogo(v, spese, p);
}

/* ---------- Andamento annuale: confronto anni, mese per mese ---------- */

export const MESI = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];

export async function andamentoAnnuale() {
  const [sales, spese] = await Promise.all([
    prisma.sale.findMany({
      where: { status: { not: "ANNULLATO" } },
      select: { date: true, total: true, clientId: true, documentType: true, client: { select: { registeredAt: true } } },
    }),
    prisma.expense.findMany({ select: { date: true, amount: true } }),
  ]);
  type M = { fatturato: number; corrispettivi: number; presenze: number; clienti: Set<string>; nuovi: Set<string>; spese: number };
  const anni = new Map<number, M[]>();
  const blank = (): M[] => Array.from({ length: 12 }, () => ({ fatturato: 0, corrispettivi: 0, presenze: 0, clienti: new Set(), nuovi: new Set(), spese: 0 }));
  for (const s of sales) {
    const y = s.date.getFullYear();
    const m = s.date.getMonth();
    if (!anni.has(y)) anni.set(y, blank());
    const cell = anni.get(y)![m];
    cell.fatturato += num(s.total);
    cell.presenze += 1;
    if (s.documentType !== "NESSUNO") cell.corrispettivi += num(s.total);
    if (s.clientId) {
      cell.clienti.add(s.clientId);
      if (s.client && s.client.registeredAt.getFullYear() === y && s.client.registeredAt.getMonth() === m) cell.nuovi.add(s.clientId);
    }
  }
  for (const e of spese) {
    const y = e.date.getFullYear();
    if (!anni.has(y)) anni.set(y, blank());
    anni.get(y)![e.date.getMonth()].spese += num(e.amount);
  }
  const oggi = new Date();
  const annoCorr = oggi.getFullYear();
  const confronto = [...anni.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([anno, mesi]) => ({
      anno,
      valori: mesi.map((c, i) => {
        const futuro = anno === annoCorr && i > oggi.getMonth();
        return {
          mese: MESI[i],
          futuro,
          fatturato: c.fatturato,
          corrispettivi: c.corrispettivi,
          scontrinoMedio: c.presenze ? c.fatturato / c.presenze : 0,
          presenze: c.presenze,
          nuovi: c.nuovi.size,
          movimentati: c.clienti.size,
          diRitorno: c.clienti.size - c.nuovi.size,
          spese: c.spese,
          utile: c.fatturato - c.spese,
        };
      }),
    }));
  // stesso giorno dell'anno precedente (da inizio anno)
  const prevStart = startOfYear(subYears(oggi, 1));
  const prevEnd = subYears(oggi, 1);
  const prev = sales.filter((s) => s.date >= prevStart && s.date <= prevEnd);
  const curr = sales.filter((s) => s.date >= startOfYear(oggi) && s.date <= oggi);
  return {
    confronto,
    annoPrecedenteAdOggi: { fatturato: sum(prev.map((s) => num(s.total))), presenze: prev.length },
    annoCorrenteAdOggi: { fatturato: sum(curr.map((s) => num(s.total))), presenze: curr.length },
  };
}

/* ---------- Dettagliato: settimane → giorni ---------- */

export async function dettagliato(p: Periodo) {
  const [v, abbonamenti, prepagato] = await Promise.all([
    caricaVendite(p),
    prisma.clientSubscription.findMany({ where: { createdAt: rangeWhere(p) }, select: { createdAt: true, pricePaid: true } }),
    prisma.creditMovement.findMany({ where: { createdAt: rangeWhere(p), kind: "prepagato", amount: { gt: 0 } }, select: { createdAt: true, amount: true } }),
  ]);
  const perGiorno = by(v, (s) => s.day);
  const abbPerGiorno = by(abbonamenti, (a) => iso(a.createdAt));
  const prePerGiorno = by(prepagato, (a) => iso(a.createdAt));
  const giorniSet = new Set([...Object.keys(perGiorno), ...Object.keys(abbPerGiorno), ...Object.keys(prePerGiorno)]);
  const giorni = [...giorniSet].sort().map((day) => {
    const vs = perGiorno[day] ?? [];
    const fisc = vs.filter((s) => s.fiscale);
    const fatturato = sum(vs.map((s) => s.total));
    return {
      day,
      data: new Date(day + "T12:00:00"),
      servizi: sum(vs.flatMap((s) => s.items.filter((i) => i.type === "SERVIZIO").map((i) => i.quantity))),
      prodotti: sum(vs.flatMap((s) => s.items.filter((i) => i.type === "PRODOTTO").map((i) => i.quantity))),
      abbonamenti: (abbPerGiorno[day] ?? []).length,
      prepagato: sum((prePerGiorno[day] ?? []).map((x) => num(x.amount))),
      presenze: vs.length,
      fatturato,
      scontrinoMedio: vs.length ? fatturato / vs.length : 0,
      corrispettivi: sum(fisc.map((s) => s.total)),
      corrServizi: sum(fisc.flatMap((s) => s.items.filter((i) => i.type === "SERVIZIO").map((i) => i.price))),
      corrProdotti: sum(fisc.flatMap((s) => s.items.filter((i) => i.type === "PRODOTTO").map((i) => i.price))),
    };
  });
  type G = (typeof giorni)[number];
  const settimane = Object.values(by(giorni, (g) => iso(startOfWeek(g.data, { weekStartsOn: 1 }))))
    .map((gs: G[]) => {
      const tot = (k: keyof G) => sum(gs.map((g) => g[k] as number));
      const first = gs[0].data;
      return {
        inizio: gs[0].data,
        fine: gs[gs.length - 1].data,
        lunedi: startOfWeek(first, { weekStartsOn: 1 }),
        domenica: endOfWeek(first, { weekStartsOn: 1 }),
        giorni: gs,
        totale: {
          servizi: tot("servizi"),
          prodotti: tot("prodotti"),
          abbonamenti: tot("abbonamenti"),
          prepagato: tot("prepagato"),
          presenze: tot("presenze"),
          fatturato: tot("fatturato"),
          scontrinoMedio: tot("presenze") ? tot("fatturato") / tot("presenze") : 0,
          corrispettivi: tot("corrispettivi"),
          corrServizi: tot("corrServizi"),
          corrProdotti: tot("corrProdotti"),
        },
      };
    })
    .sort((a, b) => b.lunedi.getTime() - a.lunedi.getTime());
  return settimane;
}

/* ---------- Operatori ---------- */

export async function operatori(soloAttivi: boolean) {
  return prisma.operator.findMany({ where: soloAttivi ? { active: true } : {}, orderBy: { sortOrder: "asc" } });
}

export async function produttivitaOperatori(p: Periodo, soloAttivi = true) {
  const [v, ops] = await Promise.all([caricaVendite(p), operatori(soloAttivi)]);
  const righe = v.flatMap((s) => s.items.map((i) => ({ ...i, saleId: s.id, day: s.day })));
  return ops.map((o) => {
    const mie = righe.filter((r) => r.operatorId === o.id);
    const agg = (tipo: string) =>
      Object.values(
        by(
          mie.filter((r) => r.type === tipo),
          (r) => r.serviceId ?? r.productId ?? r.name,
        ),
      )
        .map((rs) => ({
          nome: rs[0].name,
          esecuzioni: sum(rs.map((r) => r.quantity)),
          valore: sum(rs.filter((r) => !r.proposal).map((r) => r.price)),
          proposta: sum(rs.filter((r) => r.proposal).map((r) => r.price)),
          totale: sum(rs.map((r) => r.price)),
        }))
        .sort((a, b) => b.totale - a.totale);
    const servizi = agg("SERVIZIO");
    const prodotti = agg("PRODOTTO");
    const tot = (xs: { esecuzioni: number; valore: number; proposta: number; totale: number }[]) => ({
      esecuzioni: sum(xs.map((x) => x.esecuzioni)),
      valore: sum(xs.map((x) => x.valore)),
      proposta: sum(xs.map((x) => x.proposta)),
      totale: sum(xs.map((x) => x.totale)),
    });
    return { operatore: o, servizi, prodotti, totServizi: tot(servizi), totProdotti: tot(prodotti), totale: sum(mie.map((r) => r.price)) };
  });
}

export async function produttivitaPerCategoria(p: Periodo, soloAttivi = true) {
  const [v, ops] = await Promise.all([caricaVendite(p), operatori(soloAttivi)]);
  const righe = v.flatMap((s) => s.items.map((i) => ({ ...i, saleId: s.id, day: s.day })));
  return ops.map((o) => {
    const mie = righe.filter((r) => r.operatorId === o.id);
    const serv = Object.values(by(mie.filter((r) => r.type === "SERVIZIO"), (r) => r.categoria))
      .map((rs) => ({
        categoria: rs[0].categoria,
        esecuzioni: sum(rs.map((r) => r.quantity)),
        fatturato: sum(rs.map((r) => r.price)),
        scontrinoMedio: rs.length ? sum(rs.map((r) => r.price)) / sum(rs.map((r) => r.quantity)) : 0,
        giorni: new Set(rs.map((r) => r.day)).size,
        presenze: new Set(rs.map((r) => r.saleId)).size,
      }))
      .sort((a, b) => b.esecuzioni - a.esecuzioni);
    const prod = Object.values(by(mie.filter((r) => r.type === "PRODOTTO"), (r) => r.categoria))
      .map((rs) => ({ categoria: rs[0].categoria, vendite: sum(rs.map((r) => r.quantity)), fatturato: sum(rs.map((r) => r.price)) }))
      .sort((a, b) => b.fatturato - a.fatturato);
    const totServ = { esecuzioni: sum(serv.map((x) => x.esecuzioni)), fatturato: sum(serv.map((x) => x.fatturato)) };
    return {
      operatore: o,
      servizi: serv,
      prodotti: prod,
      totServizi: { ...totServ, scontrinoMedio: totServ.esecuzioni ? totServ.fatturato / totServ.esecuzioni : 0 },
      totProdotti: { vendite: sum(prod.map((x) => x.vendite)), fatturato: sum(prod.map((x) => x.fatturato)) },
      giorniLavorati: new Set(mie.map((r) => r.day)).size,
      presenze: new Set(mie.map((r) => r.saleId)).size,
    };
  });
}

export async function coefficienteOperatori(p: Periodo, soloAttivi = true) {
  const [v, ops] = await Promise.all([caricaVendite(p), operatori(soloAttivi)]);
  const righe = v.flatMap((s) => s.items);
  return ops.map((o) => {
    const mie = righe.filter((r) => r.operatorId === o.id);
    const s = mie.filter((r) => r.type === "SERVIZIO");
    const pr = mie.filter((r) => r.type === "PRODOTTO");
    const punti = (xs: Riga[]) => sum(xs.map((r) => r.price)) * (o.coefficient || 1);
    const qS = sum(s.map((r) => r.quantity));
    const qP = sum(pr.map((r) => r.quantity));
    return {
      operatore: o,
      servizi: { quantita: qS, punti: punti(s), rapporto: qS ? punti(s) / qS : 0 },
      prodotti: { quantita: qP, punti: punti(pr), rapporto: qP ? punti(pr) / qP : 0 },
      totale: punti(mie),
    };
  });
}

export async function promozioniOperatori(p: Periodo, soloAttivi = true) {
  const [v, ops] = await Promise.all([caricaVendite(p), operatori(soloAttivi)]);
  const righe = v.flatMap((s) => s.items);
  return ops.map((o) => {
    const mie = righe.filter((r) => r.operatorId === o.id);
    const grp = (tipi: string[]) =>
      Object.values(by(mie.filter((r) => tipi.includes(r.type)), (r) => r.name))
        .map((rs) => ({ nome: rs[0].name, quantita: sum(rs.map((r) => r.quantity)), fatturato: sum(rs.map((r) => r.price)) }))
        .sort((a, b) => b.fatturato - a.fatturato);
    const abb = grp(["ABBONAMENTO"]);
    const pre = grp(["CREDITO", "GIFT_CARD"]);
    return {
      operatore: o,
      abbonamenti: abb,
      prepagato: pre,
      totAbb: { quantita: sum(abb.map((x) => x.quantita)), fatturato: sum(abb.map((x) => x.fatturato)) },
      totPre: { quantita: sum(pre.map((x) => x.quantita)), fatturato: sum(pre.map((x) => x.fatturato)) },
    };
  });
}

export async function percentualeConsulenza(p: Periodo, soloAttivi = true) {
  const [v, ops] = await Promise.all([caricaVendite(p), operatori(soloAttivi)]);
  const righe = v.flatMap((s) => s.items).filter((r) => r.type === "SERVIZIO");
  return ops.map((o) => {
    const mie = righe.filter((r) => r.operatorId === o.id);
    const cons = mie.filter((r) => r.proposal);
    const servizi = Object.values(by(cons, (r) => r.serviceId ?? r.name))
      .map((rs) => ({ nome: rs[0].name, consulenze: sum(rs.map((r) => r.quantity)), valore: 0, proposta: sum(rs.map((r) => r.price)), totale: sum(rs.map((r) => r.price)) }))
      .sort((a, b) => b.totale - a.totale);
    const categorie = Object.values(by(cons, (r) => r.categoria))
      .map((rs) => ({ nome: rs[0].categoria, esecuzioni: sum(rs.map((r) => r.quantity)), valore: 0, proposta: sum(rs.map((r) => r.price)), totale: sum(rs.map((r) => r.price)) }))
      .sort((a, b) => b.totale - a.totale);
    const totMie = sum(mie.map((r) => r.quantity));
    return {
      operatore: o,
      percentuale: totMie ? (sum(cons.map((r) => r.quantity)) / totMie) * 100 : 0,
      servizi,
      categorie,
      totale: sum(cons.map((r) => r.price)),
      consulenze: sum(cons.map((r) => r.quantity)),
    };
  });
}

/** Giorni di presenza: turni previsti (Operator.shifts) meno assenze, più giorni con lavoro in cassa. */
export async function presenzeOperatori(p: Periodo, soloAttivi = true) {
  const [ops, assenze, v] = await Promise.all([
    operatori(soloAttivi),
    prisma.operatorAbsence.findMany({ where: { date: rangeWhere(p) } }),
    caricaVendite(p),
  ]);
  const gg = giorniPeriodo(p);
  const days: Date[] = [];
  for (let i = 0; i < gg; i++) days.push(new Date(p.dal.getTime() + i * 86400000));
  return ops.map((o) => {
    const turni = (o.shifts ?? null) as Record<string, unknown> | unknown[] | null;
    const giorniTurno = (d: Date) => {
      if (!turni) return getISODay(d) !== 7; // senza turni: lun-sab
      const k = String(getISODay(d));
      if (Array.isArray(turni)) return !!turni[getISODay(d) % 7];
      const t = (turni as Record<string, unknown>)[k] ?? (turni as Record<string, unknown>)[["", "lun", "mar", "mer", "gio", "ven", "sab", "dom"][getISODay(d)]];
      return t !== undefined && t !== null && t !== false;
    };
    const previsti = days.filter(giorniTurno);
    const mieAss = assenze.filter((a) => a.operatorId === o.id);
    const assenti = new Set(mieAss.filter((a) => a.status === "assente").map((a) => iso(a.date)));
    const lavorati = new Set(v.filter((s) => s.items.some((i) => i.operatorId === o.id)).map((s) => s.day));
    const presenti = previsti.filter((d) => !assenti.has(iso(d)));
    return {
      operatore: o,
      previsti: previsti.length,
      assenze: assenti.size,
      presenti: presenti.length,
      conIncassi: lavorati.size,
      dettaglio: days.map((d) => ({
        data: d,
        turno: giorniTurno(d),
        assente: assenti.has(iso(d)),
        incassi: lavorati.has(iso(d)),
        nota: mieAss.find((a) => iso(a.date) === iso(d))?.note ?? null,
      })),
    };
  });
}

/* ---------- Servizi ---------- */

export async function serviziRanking(p: Periodo, ordine: "esecuzioni" | "fatturato", perCategoria = false) {
  const v = await caricaVendite(p);
  const righe = v.flatMap((s) => s.items).filter((r) => r.type === "SERVIZIO");
  const totEsec = sum(righe.map((r) => r.quantity));
  const totFatt = sum(righe.map((r) => r.price));
  const gruppi = perCategoria ? by(righe, (r) => r.categoria) : { Servizi: righe };
  return {
    totEsec,
    totFatt,
    gruppi: Object.entries(gruppi)
      .map(([nome, rs]) => ({
        nome,
        esecuzioni: sum(rs.map((r) => r.quantity)),
        fatturato: sum(rs.map((r) => r.price)),
        righe: Object.values(by(rs, (r) => r.serviceId ?? r.name))
          .map((xs) => ({
            nome: xs[0].name,
            esecuzioni: sum(xs.map((r) => r.quantity)),
            fatturato: sum(xs.map((r) => r.price)),
            pctEsec: totEsec ? (sum(xs.map((r) => r.quantity)) / totEsec) * 100 : 0,
            pctFatt: totFatt ? (sum(xs.map((r) => r.price)) / totFatt) * 100 : 0,
          }))
          .sort((a, b) => (ordine === "esecuzioni" ? b.esecuzioni - a.esecuzioni : b.fatturato - a.fatturato)),
      }))
      .sort((a, b) => (ordine === "esecuzioni" ? b.esecuzioni - a.esecuzioni : b.fatturato - a.fatturato)),
  };
}

export async function abbonamentiVenduti(p: Periodo) {
  const rows = await prisma.clientSubscription.findMany({
    where: { createdAt: rangeWhere(p) },
    include: { plan: true, client: { select: { firstName: true, lastName: true } } },
    orderBy: { createdAt: "desc" },
  });
  const perPiano = Object.values(by(rows, (r) => r.planId)).map((rs) => ({ nome: rs[0].plan.name, quantita: rs.length, fatturato: sum(rs.map((r) => num(r.pricePaid))) }));
  return { perPiano: perPiano.sort((a, b) => b.fatturato - a.fatturato), elenco: rows, totale: sum(rows.map((r) => num(r.pricePaid))) };
}

export async function creditoPrepagato(p: Periodo) {
  const rows = await prisma.creditMovement.findMany({
    where: { createdAt: rangeWhere(p) },
    include: { client: { select: { firstName: true, lastName: true } } },
    orderBy: { createdAt: "desc" },
  });
  const venduto = rows.filter((r) => num(r.amount) > 0);
  const usato = rows.filter((r) => num(r.amount) < 0);
  return {
    venduto: sum(venduto.map((r) => num(r.amount))),
    nVenduto: venduto.length,
    usato: -sum(usato.map((r) => num(r.amount))),
    nUsato: usato.length,
    perTipo: Object.values(by(venduto, (r) => r.kind)).map((rs) => ({ tipo: rs[0].kind, quantita: rs.length, importo: sum(rs.map((r) => num(r.amount))) })),
    elenco: rows,
  };
}

/* ---------- Prodotti ---------- */

export async function prodottiRanking(p: Periodo, opts: { ordine: "vendite" | "fatturato" | "margine"; fornitoreId?: string | null; conIva?: boolean }) {
  const v = await caricaVendite(p);
  let righe = v.flatMap((s) => s.items).filter((r) => r.type === "PRODOTTO");
  if (opts.fornitoreId) righe = righe.filter((r) => r.fornitoreId === opts.fornitoreId);
  const totVend = sum(righe.map((r) => r.quantity));
  const totFatt = sum(righe.map((r) => r.price));
  const rows = Object.values(by(righe, (r) => r.productId ?? r.name)).map((xs) => {
    const vendite = sum(xs.map((r) => r.quantity));
    const fatturato = sum(xs.map((r) => r.price));
    const costo = sum(xs.map((r) => r.costoUnit * r.quantity * (opts.conIva ? 1 + r.iva / 100 : 1)));
    return {
      nome: xs[0].name,
      fornitore: xs[0].fornitore,
      vendite,
      fatturato,
      costo,
      margine: fatturato - costo,
      pctVend: totVend ? (vendite / totVend) * 100 : 0,
      pctFatt: totFatt ? (fatturato / totFatt) * 100 : 0,
    };
  });
  rows.sort((a, b) => (opts.ordine === "vendite" ? b.vendite - a.vendite : opts.ordine === "fatturato" ? b.fatturato - a.fatturato : b.margine - a.margine));
  return { rows, totVend, totFatt, totCosto: sum(rows.map((r) => r.costo)), totMargine: sum(rows.map((r) => r.margine)) };
}

export async function fornitori() {
  return prisma.supplier.findMany({ orderBy: { name: "asc" } });
}

export async function sottoscorta() {
  const rows = await prisma.product.findMany({ where: { active: true }, include: { supplier: true, category: true }, orderBy: { name: "asc" } });
  return rows.filter((r) => r.stock <= r.minStock && r.minStock > 0).map((r) => ({ ...r, daOrdinare: Math.max(0, r.minStock - r.stock) }));
}

export async function valoreMagazzino(base: "acquisto" | "vendita") {
  const rows = await prisma.product.findMany({ where: { active: true }, include: { supplier: true }, orderBy: { name: "asc" } });
  const prezzo = (r: (typeof rows)[number]) => (base === "acquisto" ? num(r.purchasePrice) : num(r.salePrice));
  const gruppi = Object.values(by(rows, (r) => r.supplier?.name ?? "Senza fornitore"))
    .map((rs) => ({
      fornitore: rs[0].supplier?.name ?? "Senza fornitore",
      pezzi: sum(rs.map((r) => Math.max(0, r.stock))),
      valore: sum(rs.map((r) => Math.max(0, r.stock) * prezzo(r))),
      righe: rs.map((r) => ({ nome: r.name, prezzo: prezzo(r), giacenza: r.stock, valore: Math.max(0, r.stock) * prezzo(r) })),
    }))
    .sort((a, b) => b.valore - a.valore);
  return { gruppi, pezzi: sum(gruppi.map((g) => g.pezzi)), valore: sum(gruppi.map((g) => g.valore)) };
}

export async function movimentiMagazzino(p: Periodo) {
  const rows = await prisma.stockMovement.findMany({
    where: { createdAt: rangeWhere(p) },
    include: { product: { include: { supplier: true, category: true } } },
    orderBy: { createdAt: "desc" },
  });
  const gruppi = Object.values(by(rows, (m) => m.product.category?.name ?? "Senza categoria")).map((ms) => {
    const perProd = Object.values(by(ms, (m) => m.productId)).map((xs) => ({
      fornitore: xs[0].product.supplier?.name ?? "—",
      prodotto: xs[0].product.name,
      scaricati: sum(xs.filter((m) => m.type === "SCARICO" || m.type === "VENDITA").map((m) => Math.abs(m.quantity))),
      caricati: sum(xs.filter((m) => m.type === "CARICO").map((m) => Math.abs(m.quantity))),
      rettifiche: sum(xs.filter((m) => m.type === "RETTIFICA" || m.type === "INVENTARIO").map((m) => m.quantity)),
      valoreCarico: sum(xs.filter((m) => m.type === "CARICO").map((m) => num(m.value))),
    }));
    return {
      categoria: ms[0].product.category?.name ?? "Senza categoria",
      scaricati: sum(perProd.map((x) => x.scaricati)),
      caricati: sum(perProd.map((x) => x.caricati)),
      righe: perProd.sort((a, b) => b.scaricati - a.scaricati),
    };
  });
  return { gruppi, elenco: rows };
}

/* ---------- Spese ---------- */

export async function speseReport(p: Periodo) {
  const rows = await prisma.expense.findMany({ where: { date: rangeWhere(p) }, include: { item: { include: { area: true } } }, orderBy: { date: "desc" } });
  const mesi = [...new Set(rows.map((r) => format(r.date, "yyyy-MM")))].sort();
  const perArea = Object.values(by(rows, (r) => r.item?.area?.name ?? "Senza area")).map((rs) => ({
    area: rs[0].item?.area?.name ?? "Senza area",
    totale: sum(rs.map((r) => num(r.amount))),
    voci: Object.values(by(rs, (r) => r.item?.name ?? "Senza voce")).map((xs) => ({
      voce: xs[0].item?.name ?? "Senza voce",
      totale: sum(xs.map((r) => num(r.amount))),
      perMese: mesi.map((m) => sum(xs.filter((r) => format(r.date, "yyyy-MM") === m).map((r) => num(r.amount)))),
    })),
  }));
  const perMese = mesi.map((m) => ({ mese: format(new Date(m + "-01T12:00:00"), "MMM yy", { locale: it }), totale: sum(rows.filter((r) => format(r.date, "yyyy-MM") === m).map((r) => num(r.amount))) }));
  const perMetodo = Object.values(by(rows, (r) => r.method ?? "Non indicato")).map((rs) => ({ metodo: rs[0].method ?? "Non indicato", totale: sum(rs.map((r) => num(r.amount))) }));
  return { rows, mesi, perArea: perArea.sort((a, b) => b.totale - a.totale), perMese, perMetodo, totale: sum(rows.map((r) => num(r.amount))) };
}

export async function scadenze(p: Periodo) {
  const rows = await prisma.expense.findMany({
    where: { OR: [{ paid: false }, { dueDate: rangeWhere(p) }] },
    include: { item: { include: { area: true } } },
    orderBy: [{ dueDate: "asc" }, { date: "asc" }],
  });
  const oggi = new Date();
  const scadute = rows.filter((r) => !r.paid && (r.dueDate ?? r.date) < oggi);
  const future = rows.filter((r) => !r.paid && (r.dueDate ?? r.date) >= oggi);
  return { rows, scadute: sum(scadute.map((r) => num(r.amount))), proiezioni: sum(future.map((r) => num(r.amount))), totale: sum(rows.filter((r) => !r.paid).map((r) => num(r.amount))) };
}

/* ---------- Clienti ---------- */

export async function sospesiAperti() {
  const rows = await prisma.sale.findMany({
    where: { suspended: { gt: 0 }, status: { not: "ANNULLATO" } },
    include: { client: { select: { id: true, firstName: true, lastName: true } } },
    orderBy: { date: "desc" },
  });
  const perCliente = Object.values(by(rows, (r) => r.clientId ?? "—"))
    .map((rs) => ({
      clientId: rs[0].clientId,
      cliente: rs[0].client ? `${rs[0].client.lastName} ${rs[0].client.firstName}` : "Cliente senza scheda",
      sospeso: sum(rs.map((r) => num(r.suspended))),
      documenti: rs.length,
      ultimo: rs[0].date,
    }))
    .sort((a, b) => b.sospeso - a.sospeso);
  return { perCliente, totale: sum(perCliente.map((c) => c.sospeso)) };
}

export async function appuntamentiReport(p: Periodo) {
  const rows = await prisma.appointment.findMany({
    where: { startAt: rangeWhere(p) },
    include: { operator: { select: { id: true, name: true, color: true } }, services: { include: { service: { select: { name: true } } } } },
  });
  const perStato = Object.values(by(rows, (a) => a.status)).map((as) => ({ stato: as[0].status, n: as.length }));
  const perFonte = Object.values(by(rows, (a) => a.source)).map((as) => ({ fonte: as[0].source, n: as.length }));
  const perOperatore = Object.values(by(rows, (a) => a.operatorId ?? "—"))
    .map((as) => ({
      operatore: as[0].operator?.name ?? "Senza operatore",
      n: as.length,
      completati: as.filter((a) => a.status === "COMPLETATO").length,
      annullati: as.filter((a) => a.status === "ANNULLATO").length,
      assenti: as.filter((a) => a.status === "NON_PRESENTATO").length,
      minuti: sum(as.map((a) => (a.endAt.getTime() - a.startAt.getTime()) / 60000)),
    }))
    .sort((a, b) => b.n - a.n);
  const giorniSett = ["Lun", "Mar", "Mer", "Gio", "Ven", "Sab", "Dom"];
  const perGiorno = giorniSett.map((g, i) => ({ giorno: g, n: rows.filter((a) => getISODay(a.startAt) === i + 1).length }));
  const perOra = Array.from({ length: 14 }, (_, i) => i + 8).map((h) => ({ ora: `${h}:00`, n: rows.filter((a) => a.startAt.getHours() === h).length }));
  const perServizio = Object.values(by(rows.flatMap((a) => a.services.map((s) => s.service?.name ?? "—")), (n) => n))
    .map((xs) => ({ servizio: xs[0], n: xs.length }))
    .sort((a, b) => b.n - a.n)
    .slice(0, 15);
  const andamento = Object.values(by(rows, (a) => iso(a.startAt)))
    .map((as) => ({ day: iso(as[0].startAt), n: as.length }))
    .sort((a, b) => a.day.localeCompare(b.day));
  return { totale: rows.length, perStato, perFonte, perOperatore, perGiorno, perOra, perServizio, andamento };
}

/* ---------- Periodo del mese per il riepilogo "Mese corrente / Oggi / Ieri" ---------- */
export const meseCorrente = (d = new Date()) => ({ dal: startOfMonth(d), al: endOfMonth(d) });
