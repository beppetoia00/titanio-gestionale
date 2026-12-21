/**
 * Import dati WeGest (i-salon) → gestionale Titanio.
 * Logica pura: riceve i JSON già letti (da filesystem o da richiesta HTTP) e popola Postgres via Prisma.
 * Idempotente: usa legacyId per non duplicare.
 */
import type { PrismaClient, Prisma, PaymentMethod, SaleItemType } from "@/generated/prisma/client";

/* eslint-disable @typescript-eslint/no-explicit-any */
export type Json = any;

/** File di base (anagrafiche): chiave = nome file senza estensione; prodotti_dettaglio = mappa id → dettaglio */
export type BaseFiles = {
  agenda_impostazioni?: Json;
  reparti?: Json;
  servizi_categorie?: Json;
  servizi?: Json;
  prodotti_categorie?: Json;
  fornitori?: Json;
  fonti?: Json;
  professioni?: Json;
  etichette?: Json;
  spese_aree?: Json;
  spese_voci?: Json;
  spese?: Json;
  prodotti?: Json;
  prodotti_dettaglio?: Record<string, Json>;
};

/**
 * Converte un importo WeGest in numero. Gestisce sia il formato italiano
 * ("1.020,50", "27,45") sia quello JS/US usato da alcuni campi ("25.00", "1,100.00").
 */
export const money = (s: unknown) => {
  if (typeof s === "number") return Number.isFinite(s) ? s : 0;
  const raw = String(s ?? "0").trim().replace(/[€\s]/g, "");
  if (!raw) return 0;
  const lastComma = raw.lastIndexOf(",");
  const lastDot = raw.lastIndexOf(".");
  let norm: string;
  if (lastComma >= 0 && lastDot >= 0) {
    // entrambi presenti: l'ultimo separatore è quello decimale
    norm = lastComma > lastDot ? raw.replace(/\./g, "").replace(",", ".") : raw.replace(/,/g, "");
  } else if (lastComma >= 0) {
    norm = raw.replace(/\./g, "").replace(",", ".");
  } else if (lastDot >= 0) {
    // solo punto: "25.00" è decimale, "1.020" (tre cifre dopo il punto, nessun'altra cifra decimale) è migliaia
    const after = raw.length - lastDot - 1;
    norm = after === 3 && (raw.match(/\./g) ?? []).length === 1 && raw.length > 4 ? raw.replace(/\./g, "") : raw;
  } else norm = raw;
  const n = parseFloat(norm);
  return Number.isFinite(n) ? n : 0;
};
export const pct = (s: unknown) => money(String(s ?? "0").replace("%", ""));
export const si = (v: unknown) => String(v ?? "").toLowerCase() === "si";
export const cap = (s: string) => s.trim().toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (m, p, c) => p + c.toUpperCase());
const MESI: Record<string, number> = { gennaio: 0, febbraio: 1, marzo: 2, aprile: 3, maggio: 4, giugno: 5, luglio: 6, agosto: 7, settembre: 8, ottobre: 9, novembre: 10, dicembre: 11 };

/** "22 ottobre 2025 - 17:54" → Date (ora locale Roma) */
export function parseItDateTime(s: string): Date | null {
  const m = s.match(/(\d{1,2})\s+(\p{L}+)\s+(\d{4})(?:\s*-\s*(\d{1,2}):(\d{2}))?/u);
  if (!m) return null;
  const mese = MESI[m[2].toLowerCase()];
  if (mese === undefined) return null;
  return romeDate(+m[3], mese, +m[1], m[4] ? +m[4] : 12, m[5] ? +m[5] : 0);
}
/** "dd/mm/yyyy" → Date */
export function parseDmy(s: string | undefined): Date | null {
  const m = (s ?? "").match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!m) return null;
  return new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]));
}
/** costruisce una data assoluta a partire da ora locale Europe/Rome */
export function romeDate(y: number, m: number, d: number, hh: number, mm: number) {
  const guess = new Date(Date.UTC(y, m, d, hh, mm));
  const tz = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Rome", timeZoneName: "shortOffset" }).formatToParts(guess).find((p) => p.type === "timeZoneName")?.value ?? "GMT+1";
  const off = parseInt(tz.replace("GMT", "") || "1", 10);
  return new Date(guess.getTime() - off * 3600_000);
}

export type Stats = Record<string, number>;
const bump = (stats: Stats, k: string, n = 1) => (stats[k] = (stats[k] ?? 0) + n);

/* ------------------------------------------------------------------ anagrafiche base */
export async function importBase(prisma: PrismaClient, F: BaseFiles, stats: Stats = {}) {
  const ai = F.agenda_impostazioni;
  if (ai?.Orari_apertura) {
    const oh: Record<string, unknown> = {};
    for (const [k, v] of Object.entries<any>(ai.Orari_apertura)) {
      const key = k.toLowerCase().replace("ì", "i");
      oh[key] = v.Stato === "aperto" ? { stato: "aperto", f1: { inizio: v.F1.inizio, fine: v.F1.fine }, ...(v.F2?.inizio ? { f2: { inizio: v.F2.inizio, fine: v.F2.fine } } : {}) } : { stato: "chiuso" };
    }
    await prisma.salon.upsert({ where: { id: "default" }, update: { openingHours: oh as Prisma.InputJsonValue, agendaStepMin: parseInt(ai.Intervallo) || 15 }, create: { id: "default", openingHours: oh as Prisma.InputJsonValue } });
  }
  const colors = ["#C9A75A", "#2C2926", "#8C7B5A", "#6B6660", "#A3875C", "#47423E"];
  let i = 0;
  for (const o of ai?.Operatori ?? []) {
    const shifts: Record<string, unknown> = {};
    for (const [k, v] of Object.entries<any>(o.Turni ?? {})) shifts[k.toLowerCase().replace("ì", "i")] = v.Stato === "presente" ? { stato: "lavora", inizio: v.F1.inizio, fine: v.F1.fine } : { stato: "riposo" };
    await prisma.operator.upsert({
      where: { legacyId: String(o.I) },
      update: { name: o.N, shifts: shifts as Prisma.InputJsonValue },
      create: { legacyId: String(o.I), name: o.N, initials: o.N.slice(0, 2), color: colors[i % colors.length], sortOrder: i, shifts: shifts as Prisma.InputJsonValue },
    });
    i++;
    bump(stats, "operatori");
  }
  for (const r of F.reparti?.Reparti ?? []) {
    await prisma.department.upsert({ where: { legacyId: String(r.I) }, update: { name: r.N }, create: { legacyId: String(r.I), name: r.N } });
    bump(stats, "reparti");
  }
  const deps = await prisma.department.findMany();
  const depByName = new Map(deps.map((d) => [d.name.toLowerCase(), d.id]));
  let so = 0;
  for (const c of F.servizi_categorie?.Categorie ?? []) {
    await prisma.serviceCategory.upsert({
      where: { legacyId: String(c.I) },
      update: { name: c.C, color: c.S ? `#${c.S}` : null, departmentId: depByName.get(String(c.R ?? "").toLowerCase()) ?? null },
      create: { legacyId: String(c.I), name: c.C, color: c.S ? `#${c.S}` : null, departmentId: depByName.get(String(c.R ?? "").toLowerCase()) ?? null, sortOrder: so++ },
    });
    bump(stats, "categorie_servizi");
  }
  const cats = await prisma.serviceCategory.findMany();
  const catByLegacy = new Map(cats.map((c) => [c.legacyId, c.id]));
  for (const s of F.servizi?.Servizi ?? []) {
    await prisma.service.upsert({
      where: { legacyId: String(s.I) },
      update: { name: s.N, price: money(s.P), categoryId: catByLegacy.get(String(s.IC)) ?? null, durationClient: parseInt(s.TC) || 30, durationOperator: parseInt(s.TO) || parseInt(s.TC) || 30, color: s.CS ? `#${s.CS}` : null },
      create: {
        legacyId: String(s.I),
        name: s.N,
        price: money(s.P),
        categoryId: catByLegacy.get(String(s.IC)) ?? null,
        durationClient: parseInt(s.TC) || 30,
        durationOperator: parseInt(s.TO) || parseInt(s.TC) || 30,
        color: s.CS ? `#${s.CS}` : null,
        showInCassa: si(s.CV) || si(s.M),
        active: s.T !== "eliminato",
      },
    });
    bump(stats, "servizi");
  }
  for (const c of F.prodotti_categorie?.Categorie ?? []) {
    await prisma.productCategory.upsert({ where: { legacyId: String(c.I) }, update: { name: c.C }, create: { legacyId: String(c.I), name: c.C, departmentId: depByName.get(String(c.R ?? "").toLowerCase()) ?? null } });
    bump(stats, "categorie_prodotti");
  }
  for (const f of F.fornitori?.Fornitori ?? []) {
    await prisma.supplier.upsert({ where: { legacyId: String(f.I) }, update: { name: f.F }, create: { legacyId: String(f.I), name: f.F, email: f.C || null } });
    bump(stats, "fornitori");
  }
  for (const f of F.fonti?.Fonti ?? []) {
    await prisma.acquisitionSource.upsert({ where: { legacyId: String(f.ID) }, update: { name: f.Fonte_acquisizione }, create: { legacyId: String(f.ID), name: f.Fonte_acquisizione } });
    bump(stats, "fonti");
  }
  const prof = F.professioni;
  for (const p of Array.isArray(prof) ? prof : prof?.Professioni ?? []) {
    await prisma.profession.upsert({ where: { legacyId: String(p.I) }, update: { name: p.P }, create: { legacyId: String(p.I), name: p.P } });
    bump(stats, "professioni");
  }
  for (const e of F.etichette?.Etichette ?? []) {
    await prisma.tag.upsert({ where: { legacyId: String(e.I ?? e.ID) }, update: { name: e.N ?? e.E ?? e.Etichetta }, create: { legacyId: String(e.I ?? e.ID), name: e.N ?? e.E ?? e.Etichetta, color: e.C ? `#${e.C}` : null } });
    bump(stats, "etichette");
  }
  for (const a of F.spese_aree?.Aree ?? []) {
    const ex = await prisma.expenseArea.findFirst({ where: { name: a.A } });
    if (!ex) await prisma.expenseArea.create({ data: { name: a.A } });
  }
  const areas = await prisma.expenseArea.findMany();
  for (const v of F.spese_voci?.Voci ?? []) {
    const areaId = areas.find((x) => x.name === (v.A ?? v.Area))?.id ?? null;
    await prisma.expenseItem.upsert({ where: { legacyId: String(v.I) }, update: { name: v.V ?? v.N }, create: { legacyId: String(v.I), name: v.V ?? v.N, areaId } });
    bump(stats, "voci_spesa");
  }
  const items = await prisma.expenseItem.findMany();
  for (const s of F.spese?.S ?? []) {
    const date = parseDmy(s.D ?? s.Data) ?? parseItDateTime(String(s.D ?? s.Data ?? ""));
    if (!date) continue;
    await prisma.expense.upsert({
      where: { legacyId: String(s.I ?? s.ID) },
      update: {},
      create: { legacyId: String(s.I ?? s.ID), itemId: items.find((x) => x.name === (s.V ?? s.Voce))?.id ?? null, description: s.N ?? s.Nota ?? null, amount: money(s.Im ?? s.Importo), method: s.M ?? s.Metodo ?? null, paid: true, date },
    });
    bump(stats, "spese");
  }
  await importProdotti(prisma, F, stats);
  return stats;
}

/** Prodotti e listini (costo = Prezzo_di_acquisto, vendita = Prezzo). Idempotente: aggiorna i prezzi dei prodotti già presenti. */
export async function importProdotti(prisma: PrismaClient, F: Pick<BaseFiles, "prodotti" | "prodotti_dettaglio">, stats: Stats = {}) {
  const prodFile = F.prodotti;
  const prodotti: any[] = prodFile?.Prodotti ?? (Array.isArray(prodFile) ? prodFile : []);
  const pcats = await prisma.productCategory.findMany();
  const sups = await prisma.supplier.findMany();
  for (const p of prodotti) {
    const legacyId = String(p.I ?? p.ID);
    const det = F.prodotti_dettaglio?.[legacyId] ?? {};
    const name = p.N ?? det.Nome_prodotto;
    if (!name) continue;
    const data = {
      name,
      barcode: det.Codice_a_Barre || p.B || null,
      sku: det.Codice_fornitore || p.SK || null,
      brand: p.Ma ?? null,
      unit: det.Unita || null,
      categoryId: pcats.find((c) => c.legacyId === String(det.ID_categoria) || c.name === p.C)?.id ?? null,
      supplierId: sups.find((c) => c.legacyId === String(det.ID_fornitore) || c.name === p.F)?.id ?? null,
      // Prezzo_di_acquisto / PA = costo (acquisto), Prezzo / P = prezzo di vendita (formato italiano "27,45")
      purchasePrice: money(det.Prezzo_di_acquisto ?? p.PA),
      salePrice: money(det.Prezzo ?? p.P ?? p.PJ),
      vat: parseInt(p.Iva ?? det.Iva ?? "22") || 22,
      stock: parseInt(det.Quantita_in_magazzino ?? p.Q ?? "0") || 0,
      minStock: parseInt(det.Sottoscorta ?? p.So ?? "0") || 0,
      showInCassa: p.M === undefined ? true : si(p.M),
      pointsEnabled: si(det.Abilitato_a_raccolta_punti),
      active: true,
    };
    await prisma.product.upsert({ where: { legacyId }, update: data, create: { legacyId, ...data } });
    bump(stats, "prodotti");
  }
  return stats;
}

/* ------------------------------------------------------------------ lookup */
export type Lookups = { ops: Map<string, string>; services: Map<string, string>; products: Map<string, string>; sources: Map<string, string>; profs: Map<string, string>; tags: Map<string, string> };

export async function lookups(prisma: PrismaClient): Promise<Lookups> {
  const [ops, services, products, sources, profs, tags] = await Promise.all([
    prisma.operator.findMany(),
    prisma.service.findMany(),
    prisma.product.findMany(),
    prisma.acquisitionSource.findMany(),
    prisma.profession.findMany(),
    prisma.tag.findMany(),
  ]);
  return {
    ops: new Map(ops.map((o) => [o.name.toLowerCase(), o.id])),
    services: new Map(services.map((s) => [s.name.toLowerCase(), s.id])),
    products: new Map(products.map((s) => [s.name.toLowerCase(), s.id])),
    sources: new Map(sources.map((s) => [s.legacyId!, s.id])),
    profs: new Map(profs.map((s) => [s.legacyId!, s.id])),
    tags: new Map(tags.map((s) => [s.legacyId!, s.id])),
  };
}

/* ------------------------------------------------------------------ clienti */
/**
 * @param elenco  righe di clienti_elenco.json (anche un sottoinsieme)
 * @param dettagli mappa legacyId → contenuto di clienti/<id>.json
 */
export async function importClienti(prisma: PrismaClient, L: Lookups, elenco: any[], dettagli: Record<string, Json>, stats: Stats = {}) {
  for (const e of elenco) {
    const id = String(e.ID);
    const det = dettagli[id] ?? null;
    const d = det?.dati ?? {};
    const mobile = String(d.Contatti?.Cellulare ?? e.Cel ?? "").replace(/\D/g, "") || null;
    const birth = parseDmy(d.Data_nascita) ?? parseDmy(e.DN);
    const data: Prisma.ClientUncheckedCreateInput = {
      legacyId: id,
      firstName: cap(d.Nome ?? e.N ?? ""),
      lastName: cap(d.Cognome ?? e.C ?? ""),
      gender: (d.Sesso ?? e.S) === "Femmina" ? "F" : (d.Sesso ?? e.S) === "Maschio" ? "M" : null,
      birthDate: birth,
      mobile,
      mobilePrefix: d.Contatti?.Prefisso_cellulare || "+39",
      phone: String(d.Contatti?.Telefono ?? "").replace(/\D/g, "") || null,
      email: (d.Contatti?.Email ?? e.E ?? "").trim().toLowerCase() || null,
      address: [d.Residenza?.Indirizzo, d.Residenza?.Civico].filter(Boolean).join(" ") || null,
      city: d.Residenza?.Comune || null,
      province: d.Residenza?.Sigla_provincia || null,
      cap: d.Residenza?.Cap || null,
      nationality: d.Residenza?.Nazionalita || null,
      fidelityCard: d.Card || d.Codice || null,
      notes: d.Note || null,
      showNoteInCassa: si(d.Mostra_nota_in_cassa),
      billingType: d.Fatturazione?.Tipologia_fatturazione || null,
      companyName: d.Fatturazione?.Ragione_sociale || null,
      vat: d.Fatturazione?.Partita_IVA || null,
      fiscalCode: d.Fatturazione?.Codice_fiscale || null,
      pec: d.Fatturazione?.Pec || null,
      sdiCode: d.Fatturazione?.Codice_destinatario || null,
      privacyAccepted: si(d.Privacy),
      privacyDate: parseDmy(d.Privacy_data),
      privacyProfiling: si(d.Privacy_profilazione),
      privacyMarketing: si(d.Privacy_marketing),
      privacyHealth: si(d.Privacy_salute),
      sourceId: L.sources.get(String(d.ID_suggerimento ?? "0")) ?? null,
      professionId: L.profs.get(String(d.ID_professione ?? "0")) ?? null,
      preferredOperatorId: d.Operatore_preferito ? L.ops.get(String(d.Operatore_preferito).toLowerCase()) ?? null : null,
      points: parseInt(det?.punti?.Punti ?? d.Punti ?? e.P ?? "0") || 0,
      frequency: d.Frequenza || e.F || null,
      registeredAt: parseDmy(d.Data_registrazione) ?? new Date(),
      hasApp: si(d.Con_app),
      active: !si(d.Eliminato),
      deletedAt: si(d.Eliminato) ? new Date() : null,
    };
    if (!data.firstName && !data.lastName) continue;
    const client = await prisma.client.upsert({ where: { legacyId: id }, update: data, create: data });
    for (const t of d.Etichette ?? []) {
      const tagId = L.tags.get(String(t.I ?? t.ID ?? t));
      if (tagId) await prisma.clientTag.upsert({ where: { clientId_tagId: { clientId: client.id, tagId } }, update: {}, create: { clientId: client.id, tagId } }).catch(() => {});
    }
    for (const nt of det?.note?.Note ?? []) {
      const legacyId = `note:${nt.I}`;
      const when = parseItDateTime(`${nt.G} ${nt.D} - ${nt.Ora || "12:00"}`) ?? new Date();
      const text = (nt.N ?? []).map((x: any) => (x.T && x.T !== "Generale" ? `${x.T}: ${x.N}` : x.N)).join("\n");
      if (!text) continue;
      await prisma.technicalNote.upsert({ where: { legacyId }, update: {}, create: { legacyId, clientId: client.id, text, photos: nt.Im?.length ? nt.Im : undefined, createdAt: when } });
      bump(stats, "note");
    }
    for (const pm of det?.punti?.Storico ?? []) {
      const pts = parseInt(pm.P ?? pm.Punti ?? "0") || 0;
      if (!pts) continue;
      const exists = await prisma.pointsMovement.findFirst({ where: { clientId: client.id, points: pts, note: pm.N ?? pm.Nota ?? "WeGest" } });
      if (!exists) await prisma.pointsMovement.create({ data: { clientId: client.id, points: pts, note: pm.N ?? pm.Nota ?? "WeGest", createdAt: parseItDateTime(String(pm.D ?? "")) ?? undefined } });
    }
    const credit = money(det?.credito?.Carta ?? det?.credito?.Credito ?? 0);
    if (credit) {
      const exists = await prisma.creditMovement.findFirst({ where: { clientId: client.id, note: "Saldo importato da WeGest" } });
      if (!exists) await prisma.creditMovement.create({ data: { clientId: client.id, amount: credit, kind: "prepagato", note: "Saldo importato da WeGest" } });
    }
    bump(stats, "clienti");
  }
  return stats;
}

/* ------------------------------------------------------------------ vendite (storico per cliente) */
function methodsOf(m: any): PaymentMethod[] {
  const out: PaymentMethod[] = [];
  if (si(m.Con)) out.push("CONTANTI");
  if (si(m.Ban)) out.push("BANCOMAT");
  if (si(m.Car)) out.push("CARTA");
  if (si(m.Alt)) out.push("ALTRO");
  if (si(m.Cre)) out.push("CREDITO");
  return out;
}

/** @param dettagli mappa legacyId cliente → contenuto di clienti/<id>.json (serve storico.Movimenti) */
export async function importVendite(prisma: PrismaClient, L: Lookups, dettagli: Record<string, Json>, stats: Stats = {}) {
  const legacyIds = Object.keys(dettagli);
  if (!legacyIds.length) return stats;
  const clients = await prisma.client.findMany({ where: { legacyId: { in: legacyIds } }, select: { id: true, legacyId: true } });
  const existing = new Set((await prisma.sale.findMany({ where: { clientId: { in: clients.map((c) => c.id) }, legacyId: { not: null } }, select: { legacyId: true } })).map((s) => s.legacyId!));
  for (const c of clients) {
    const det = dettagli[c.legacyId!];
    const movs: any[] = det?.storico?.Movimenti ?? [];
    for (let i = 0; i < movs.length; i++) {
      const m = movs[i];
      const date = parseItDateTime(m.DP);
      if (!date) continue;
      const legacyId = `${c.legacyId}:${date.toISOString()}:${i}`;
      if (existing.has(legacyId)) continue;
      const rows: any[] = m.R ?? [];
      const items = rows.map((r, idx) => {
        const type: SaleItemType = r.T === "Prodotto" ? "PRODOTTO" : r.T === "Servizio" ? "SERVIZIO" : r.T === "Abbonamento" ? "ABBONAMENTO" : r.T === "Gift card" ? "GIFT_CARD" : "ALTRO";
        const name = String(r.N ?? "").trim();
        return {
          type,
          name,
          serviceId: type === "SERVIZIO" ? L.services.get(name.toLowerCase()) ?? null : null,
          productId: type === "PRODOTTO" ? L.products.get(name.toLowerCase()) ?? null : null,
          operatorId: r.L ? L.ops.get(String(r.L).toLowerCase()) ?? null : null,
          quantity: parseInt(r.Q) || 1,
          listPrice: money(r.PB),
          discountPct: pct(r.S),
          price: money(r.P),
          proposal: si(r.RP) || si(r.IA),
          sortOrder: idx,
        };
      });
      const total = money(m.IP);
      const paid = money(m.IPS || m.IP);
      const subtotal = items.reduce((a, it) => a + it.listPrice * it.quantity, 0) || total;
      const methods = methodsOf(m);
      const suspended = Math.max(0, total - paid);
      const payments: { method: PaymentMethod; amount: number }[] = [];
      if (methods.length === 1) payments.push({ method: methods[0], amount: paid });
      else if (methods.length > 1) payments.push({ method: methods[0], amount: paid }); // WeGest non espone la ripartizione
      else if (paid > 0) payments.push({ method: "ALTRO", amount: paid });
      if (suspended > 0) payments.push({ method: "SOSPESO", amount: suspended });
      const noteParts = [m.No, methods.length > 1 ? `Pagamento misto WeGest: ${methods.join(" + ")}` : ""].filter(Boolean);
      await prisma.sale.create({
        data: {
          legacyId,
          clientId: c.id,
          date,
          status: suspended > 0 ? "SOSPESO" : "COMPLETATO",
          documentType: "NESSUNO",
          subtotal,
          discount: Math.max(0, subtotal - total),
          total,
          paid,
          suspended,
          notes: noteParts.join(" · ") || null,
          cashierId: items[0]?.operatorId ?? null,
          createdAt: date,
          items: { create: items.map(({ sortOrder: _s, ...it }) => it) },
          payments: { create: payments.map((p) => ({ ...p, createdAt: date })) },
        },
      });
      bump(stats, "vendite");
      bump(stats, "righe", items.length);
    }
  }
  return stats;
}

/* ------------------------------------------------------------------ agenda */
/** @param giorni mappa "YYYY-MM-DD" → contenuto di agenda/<giorno>.json */
export async function importAgenda(prisma: PrismaClient, L: Lookups, giorni: Record<string, Json>, stats: Stats = {}) {
  const days = Object.keys(giorni).sort();
  if (!days.length) return stats;
  const decoded = days.flatMap((day) => decodeAgenda(giorni[day], day, stats));
  const clientLegacy = [...new Set(decoded.map((a) => a.clientLegacyId).filter(Boolean))] as string[];
  const clients = new Map((await prisma.client.findMany({ where: { legacyId: { in: clientLegacy } }, select: { id: true, legacyId: true } })).map((c) => [c.legacyId!, c.id]));
  const existing = new Set((await prisma.appointment.findMany({ where: { legacyId: { in: decoded.map((a) => a.legacyId) } }, select: { legacyId: true } })).map((s) => s.legacyId!));
  const now = new Date();
  for (const a of decoded) {
    if (existing.has(a.legacyId)) continue;
    if (a.clientName?.startsWith("Pausa") && a.start < now) continue; // pause passate: inutili
    const clientId = a.clientLegacyId ? clients.get(a.clientLegacyId) ?? null : null;
    const byName = L.ops.get((a.operatorName ?? "").toLowerCase()) ?? null;
    await prisma.appointment.create({
      data: {
        legacyId: a.legacyId,
        clientId,
        clientName: clientId ? null : a.clientName || null,
        operatorId: a.operatorLegacyId ? (await opByLegacy(prisma, a.operatorLegacyId)) ?? byName : byName,
        startAt: a.start,
        endAt: a.end,
        status: a.status,
        notes: a.notes || null,
        color: a.color || null,
        services: { create: a.services.map((s, i) => ({ name: s.name, durationMin: s.duration, operatorMin: s.operatorMin, serviceId: L.services.get(s.name.toLowerCase()) ?? null, sortOrder: i })) },
      },
    });
    bump(stats, "appuntamenti");
  }
  return stats;
}

const opCache = new Map<string, string | null>();
/** operatore per legacyId; se non esiste più (ex collaboratore) lo crea disattivato per conservare lo storico */
async function opByLegacy(prisma: PrismaClient, legacyId: string) {
  if (!opCache.has(legacyId)) {
    let op = await prisma.operator.findUnique({ where: { legacyId } });
    if (!op && /^\d+$/.test(legacyId)) op = await prisma.operator.create({ data: { legacyId, name: `Ex operatore ${legacyId}`, active: false, showInAgenda: false, showInCassa: false, sortOrder: 99 } });
    opCache.set(legacyId, op?.id ?? null);
  }
  return opCache.get(legacyId) ?? null;
}

export type DecodedAppt = {
  legacyId: string;
  clientLegacyId?: string;
  clientName?: string;
  operatorLegacyId?: string;
  operatorName?: string;
  start: Date;
  end: Date;
  status: "PRENOTATO" | "CONFERMATO" | "COMPLETATO" | "ANNULLATO" | "NON_PRESENTATO" | "IN_LAVORAZIONE";
  notes?: string;
  color?: string;
  services: { name: string; duration: number; operatorMin: number }[];
};

/**
 * Decodifica il formato compatto dell'agenda WeGest (verificato sui dati reali):
 *  IA = "<idAppHex>|<idClienteHex>"   G = "dd/mm/yyyy"   D = "ora|minuti" (decimali)
 *  C  = "cognome nome|flag|0|flag"    P = "A|n|n|<colore>|<nota>"  (A = appuntamento, P = pausa)
 *  St = "<completato s/n><flag><pausa s/n>"
 *  S[] = righe servizio: I = "<servizioHex>|<rigaHex>|<operatoreHex>|n|0|0", T = "<giornoHex>|<oraHex>|<minHex>|<durataClienteHex>|<durataOperatoreHex>|<giornoHex>"
 *  SN = { "N<servizioHex>": nome, "C<servizioHex>": colore }
 */
export function decodeAgenda(raw: any, day: string, stats: Stats = {}): DecodedAppt[] {
  const out: DecodedAppt[] = [];
  if (!raw?.Appuntamenti) return out;
  const [y, mo, d] = day.split("-").map(Number);
  const SN: Record<string, string> = raw.SN ?? {};
  const hex = (h: string) => (h ? parseInt(h, 16) : NaN);
  const today = new Date();
  for (const a of raw.Appuntamenti as any[]) {
    const [idHex, clientHex] = String(a.IA ?? "").split("|");
    if (!idHex) {
      bump(stats, "agenda_scartati");
      continue;
    }
    const [hh, mm] = String(a.D ?? "0|0").split("|").map(Number);
    const start = romeDate(y, mo - 1, d, hh || 0, mm || 0);
    const P = String(a.P ?? "").split("|");
    const isPause = P[0] === "P";
    const C = String(a.C ?? "").split("|");
    const St = String(a.St ?? "nnn");
    const services: DecodedAppt["services"] = [];
    let end = new Date(start.getTime() + 15 * 60000);
    let operatorLegacyId: string | undefined;
    // Ogni riga servizio di WeGest ha il proprio orario di inizio: T[3] = minuti operatore (altezza del blocco in agenda), T[4] = tempo cliente del servizio.
    const rows: { name: string | null; start: number; work: number; client: number }[] = [];
    for (const s of a.S ?? []) {
      const I = String(s.I ?? "").split("|");
      const T = String(s.T ?? "").split("|");
      const rowStart = romeDate(y, mo - 1, d, hex(T[1]) || hh || 0, hex(T[2]) || 0);
      const work = hex(T[3]) || 30;
      const client = hex(T[4]) || work;
      const rowEnd = new Date(rowStart.getTime() + Math.max(client, work, 5) * 60000);
      if (rowEnd > end) end = rowEnd;
      if (!operatorLegacyId && I[2]) operatorLegacyId = String(hex(I[2]));
      const name = I[0] && SN["N" + I[0]] ? SN["N" + I[0]] : isPause ? null : "Servizio";
      rows.push({ name, start: rowStart.getTime(), work, client });
    }
    // Sequenza come in agenda: il servizio successivo parte al suo orario reale; il tempo fino a lì (oltre il lavoro) è la posa del precedente.
    rows.sort((r1, r2) => r1.start - r2.start);
    let cursor = start.getTime();
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const effStart = Math.max(cursor, r.start);
      const workEnd = effStart + r.work * 60000;
      const next = rows[i + 1];
      const effEnd = next ? Math.max(workEnd, next.start) : effStart + Math.max(r.work, r.client) * 60000;
      const duration = Math.max(5, Math.round((effEnd - effStart) / 60000));
      if (r.name) services.push({ name: r.name, duration, operatorMin: Math.min(r.work, duration) });
      cursor = effEnd;
    }
    let status: DecodedAppt["status"] = "PRENOTATO";
    if (St[0] === "s") status = "COMPLETATO";
    else if (St[1] === "s") status = "CONFERMATO";
    else if (!isPause && start < today) status = "NON_PRESENTATO";
    const note = P[4] || "";
    out.push({
      legacyId: `appt:${idHex}`,
      clientLegacyId: clientHex ? String(hex(clientHex)) : undefined,
      clientName: isPause ? `Pausa${note ? " · " + note : ""}` : cap(C[0] ?? ""),
      operatorLegacyId,
      start,
      end,
      status,
      notes: isPause ? undefined : note || undefined,
      color: P[3] ? `#${P[3]}` : undefined,
      services,
    });
    bump(stats, isPause ? "pause" : "agenda_decodificati");
  }
  return out;
}

/** Ricalcola i tempi (lavoro + posa) dei servizi degli appuntamenti già importati, a partire dagli orari reali delle righe WeGest. Idempotente. */
export async function fixAgendaTempi(prisma: PrismaClient, L: Lookups, giorni: Record<string, Json>, stats: Stats = {}) {
  const days = Object.keys(giorni).sort();
  const decoded = days.flatMap((day) => decodeAgenda(giorni[day], day, stats));
  const existing = await prisma.appointment.findMany({
    where: { legacyId: { in: decoded.map((a) => a.legacyId) } },
    select: { id: true, legacyId: true, services: { select: { name: true, durationMin: true, operatorMin: true }, orderBy: { sortOrder: "asc" } } },
  });
  const byLegacy = new Map(existing.map((e) => [e.legacyId!, e]));
  for (const a of decoded) {
    const e = byLegacy.get(a.legacyId);
    if (!e) continue;
    const same = e.services.length === a.services.length && e.services.every((s, i) => s.name === a.services[i].name && s.durationMin === a.services[i].duration && s.operatorMin === a.services[i].operatorMin);
    if (same) {
      bump(stats, "invariati");
      continue;
    }
    await prisma.$transaction([
      prisma.appointmentService.deleteMany({ where: { appointmentId: e.id } }),
      prisma.appointment.update({
        where: { id: e.id },
        data: { endAt: a.end, services: { create: a.services.map((s, i) => ({ name: s.name, durationMin: s.duration, operatorMin: s.operatorMin, serviceId: L.services.get(s.name.toLowerCase()) ?? null, sortOrder: i })) } },
      }),
    ]);
    bump(stats, "aggiornati");
  }
  return stats;
}

/* ------------------------------------------------------------------ conteggi */
export async function counts(prisma: PrismaClient) {
  const [clienti, operatori, servizi, prodotti, vendite, pagamenti, appuntamenti, note, utenti] = await Promise.all([
    prisma.client.count(),
    prisma.operator.count(),
    prisma.service.count(),
    prisma.product.count(),
    prisma.sale.count(),
    prisma.payment.count(),
    prisma.appointment.count(),
    prisma.technicalNote.count(),
    prisma.user.count(),
  ]);
  return { clienti, operatori, servizi, prodotti, vendite, pagamenti, appuntamenti, note, utenti };
}
