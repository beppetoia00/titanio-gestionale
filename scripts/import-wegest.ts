/**
 * Import dati WeGest (i-salon) → gestionale Titanio.
 * Legge i JSON privati in ./migration-data (NON versionati) e popola Postgres via Prisma.
 * Idempotente: usa legacyId per non duplicare. Eseguire con:  npx tsx scripts/import-wegest.ts [--only=clienti,vendite,agenda]
 */
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { PrismaClient, type Prisma, type PaymentMethod, type SaleItemType } from "../src/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
const DIR = path.resolve(process.cwd(), "migration-data");
const only = (process.argv.find((a) => a.startsWith("--only=")) ?? "").replace("--only=", "").split(",").filter(Boolean);
const run = (k: string) => only.length === 0 || only.includes(k);

const J = <T = any>(f: string): T | null => {
  const p = path.join(DIR, f);
  return fs.existsSync(p) ? (JSON.parse(fs.readFileSync(p, "utf8")) as T) : null;
};
const money = (s: unknown) => {
  const n = parseFloat(String(s ?? "0").replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};
const pct = (s: unknown) => money(String(s ?? "0").replace("%", ""));
const si = (v: unknown) => String(v ?? "").toLowerCase() === "si";
const cap = (s: string) => s.trim().toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (m, p, c) => p + c.toUpperCase());
const MESI: Record<string, number> = { gennaio: 0, febbraio: 1, marzo: 2, aprile: 3, maggio: 4, giugno: 5, luglio: 6, agosto: 7, settembre: 8, ottobre: 9, novembre: 10, dicembre: 11 };
/** "22 ottobre 2025 - 17:54" → Date (ora locale Roma) */
function parseItDateTime(s: string): Date | null {
  const m = s.match(/(\d{1,2})\s+(\p{L}+)\s+(\d{4})(?:\s*-\s*(\d{1,2}):(\d{2}))?/u);
  if (!m) return null;
  const mese = MESI[m[2].toLowerCase()];
  if (mese === undefined) return null;
  return romeDate(+m[3], mese, +m[1], m[4] ? +m[4] : 12, m[5] ? +m[5] : 0);
}
/** "dd/mm/yyyy" → Date */
function parseDmy(s: string | undefined): Date | null {
  const m = (s ?? "").match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!m) return null;
  return new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]));
}
/** costruisce una data assoluta a partire da ora locale Europe/Rome */
function romeDate(y: number, m: number, d: number, hh: number, mm: number) {
  const guess = new Date(Date.UTC(y, m, d, hh, mm));
  const tz = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Rome", timeZoneName: "shortOffset" }).formatToParts(guess).find((p) => p.type === "timeZoneName")?.value ?? "GMT+1";
  const off = parseInt(tz.replace("GMT", "") || "1", 10);
  return new Date(guess.getTime() - off * 3600_000);
}

const stats: Record<string, number> = {};
const bump = (k: string, n = 1) => (stats[k] = (stats[k] ?? 0) + n);

/* ------------------------------------------------------------------ anagrafiche base */
async function importBase() {
  // Salone / orari
  const ai = J<any>("agenda_impostazioni.json");
  if (ai?.Orari_apertura) {
    const oh: Record<string, unknown> = {};
    for (const [k, v] of Object.entries<any>(ai.Orari_apertura)) {
      const key = k.toLowerCase().replace("ì", "i");
      oh[key] = v.Stato === "aperto" ? { stato: "aperto", f1: { inizio: v.F1.inizio, fine: v.F1.fine }, ...(v.F2?.inizio ? { f2: { inizio: v.F2.inizio, fine: v.F2.fine } } : {}) } : { stato: "chiuso" };
    }
    await prisma.salon.upsert({ where: { id: "default" }, update: { openingHours: oh as Prisma.InputJsonValue, agendaStepMin: parseInt(ai.Intervallo) || 15 }, create: { id: "default", openingHours: oh as Prisma.InputJsonValue } });
  }
  // Operatori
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
    bump("operatori");
  }
  // Reparti
  for (const r of J<any>("reparti.json")?.Reparti ?? []) {
    await prisma.department.upsert({ where: { legacyId: String(r.I) }, update: { name: r.N }, create: { legacyId: String(r.I), name: r.N } });
    bump("reparti");
  }
  const deps = await prisma.department.findMany();
  const depByName = new Map(deps.map((d) => [d.name.toLowerCase(), d.id]));
  // Categorie servizi
  let so = 0;
  for (const c of J<any>("servizi_categorie.json")?.Categorie ?? []) {
    await prisma.serviceCategory.upsert({
      where: { legacyId: String(c.I) },
      update: { name: c.C, color: c.S ? `#${c.S}` : null, departmentId: depByName.get(String(c.R ?? "").toLowerCase()) ?? null },
      create: { legacyId: String(c.I), name: c.C, color: c.S ? `#${c.S}` : null, departmentId: depByName.get(String(c.R ?? "").toLowerCase()) ?? null, sortOrder: so++ },
    });
    bump("categorie_servizi");
  }
  const cats = await prisma.serviceCategory.findMany();
  const catByLegacy = new Map(cats.map((c) => [c.legacyId, c.id]));
  // Servizi
  for (const s of J<any>("servizi.json")?.Servizi ?? []) {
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
    bump("servizi");
  }
  // Categorie prodotto
  for (const c of J<any>("prodotti_categorie.json")?.Categorie ?? []) {
    await prisma.productCategory.upsert({ where: { legacyId: String(c.I) }, update: { name: c.C }, create: { legacyId: String(c.I), name: c.C, departmentId: depByName.get(String(c.R ?? "").toLowerCase()) ?? null } });
    bump("categorie_prodotti");
  }
  // Fornitori
  for (const f of J<any>("fornitori.json")?.Fornitori ?? []) {
    await prisma.supplier.upsert({ where: { legacyId: String(f.I) }, update: { name: f.F }, create: { legacyId: String(f.I), name: f.F, email: f.C || null } });
    bump("fornitori");
  }
  // Fonti
  for (const f of J<any>("fonti.json")?.Fonti ?? []) {
    await prisma.acquisitionSource.upsert({ where: { legacyId: String(f.ID) }, update: { name: f.Fonte_acquisizione }, create: { legacyId: String(f.ID), name: f.Fonte_acquisizione } });
    bump("fonti");
  }
  // Professioni
  const prof = J<any>("professioni.json");
  for (const p of Array.isArray(prof) ? prof : prof?.Professioni ?? []) {
    await prisma.profession.upsert({ where: { legacyId: String(p.I) }, update: { name: p.P }, create: { legacyId: String(p.I), name: p.P } });
    bump("professioni");
  }
  // Etichette
  const et = J<any>("etichette.json");
  for (const e of et?.Etichette ?? []) {
    await prisma.tag.upsert({ where: { legacyId: String(e.I ?? e.ID) }, update: { name: e.N ?? e.E ?? e.Etichetta }, create: { legacyId: String(e.I ?? e.ID), name: e.N ?? e.E ?? e.Etichetta, color: e.C ? `#${e.C}` : null } });
    bump("etichette");
  }
  // Aree / voci / spese
  for (const a of J<any>("spese_aree.json")?.Aree ?? []) {
    const ex = await prisma.expenseArea.findFirst({ where: { name: a.A } });
    if (!ex) await prisma.expenseArea.create({ data: { name: a.A } });
  }
  const areas = await prisma.expenseArea.findMany();
  for (const v of J<any>("spese_voci.json")?.Voci ?? []) {
    const areaId = areas.find((x) => x.name === (v.A ?? v.Area))?.id ?? null;
    await prisma.expenseItem.upsert({ where: { legacyId: String(v.I) }, update: { name: v.V ?? v.N }, create: { legacyId: String(v.I), name: v.V ?? v.N, areaId } });
    bump("voci_spesa");
  }
  const items = await prisma.expenseItem.findMany();
  for (const s of J<any>("spese.json")?.S ?? []) {
    const date = parseDmy(s.D ?? s.Data) ?? parseItDateTime(String(s.D ?? s.Data ?? ""));
    if (!date) continue;
    await prisma.expense.upsert({
      where: { legacyId: String(s.I ?? s.ID) },
      update: {},
      create: { legacyId: String(s.I ?? s.ID), itemId: items.find((x) => x.name === (s.V ?? s.Voce))?.id ?? null, description: s.N ?? s.Nota ?? null, amount: money(s.Im ?? s.Importo), method: s.M ?? s.Metodo ?? null, paid: true, date },
    });
    bump("spese");
  }
  // Prodotti (se estratti)
  const prodFile = J<any>("prodotti.json");
  const prodotti: any[] = prodFile?.Prodotti ?? (Array.isArray(prodFile) ? prodFile : []);
  const pcats = await prisma.productCategory.findMany();
  const sups = await prisma.supplier.findMany();
  for (const p of prodotti) {
    // elenco: I,B(barcode),SK(sku),N,F(fornitore),C(categoria),PA(acquisto),Iva,P(prezzo),Q(giacenza),So(sottoscorta),M(mostra)
    // dettaglio: ID_categoria, ID_fornitore, Codice_a_Barre, Codice_fornitore, Unita, Abilitato_a_raccolta_punti, Numero_acquisti
    const legacyId = String(p.I ?? p.ID);
    const det = J<any>(`prodotti_dettaglio/${legacyId}.json`) ?? {};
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
      purchasePrice: money(det.Prezzo_di_acquisto ?? p.PA),
      salePrice: money(p.PJ ?? det.Prezzo ?? p.P),
      vat: parseInt(p.Iva ?? det.Iva ?? "22") || 22,
      stock: parseInt(det.Quantita_in_magazzino ?? p.Q ?? "0") || 0,
      minStock: parseInt(det.Sottoscorta ?? p.So ?? "0") || 0,
      showInCassa: p.M === undefined ? true : si(p.M),
      pointsEnabled: si(det.Abilitato_a_raccolta_punti),
      active: true,
    };
    await prisma.product.upsert({ where: { legacyId }, update: data, create: { legacyId, ...data } });
    bump("prodotti");
  }
}

/* ------------------------------------------------------------------ clienti */
type Lookups = { ops: Map<string, string>; services: Map<string, string>; products: Map<string, string>; sources: Map<string, string>; profs: Map<string, string>; tags: Map<string, string> };

async function lookups(): Promise<Lookups> {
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

async function importClienti(L: Lookups) {
  const elenco = J<any[]>("clienti_elenco.json") ?? [];
  const files = new Set(fs.existsSync(path.join(DIR, "clienti")) ? fs.readdirSync(path.join(DIR, "clienti")) : []);
  let n = 0;
  for (const e of elenco) {
    const id = String(e.ID);
    const det = files.has(`${id}.json`) ? J<any>(`clienti/${id}.json`) : null;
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
    // etichette
    for (const t of d.Etichette ?? []) {
      const tagId = L.tags.get(String(t.I ?? t.ID ?? t));
      if (tagId) await prisma.clientTag.upsert({ where: { clientId_tagId: { clientId: client.id, tagId } }, update: {}, create: { clientId: client.id, tagId } }).catch(() => {});
    }
    // note tecniche
    for (const nt of det?.note?.Note ?? []) {
      const legacyId = `note:${nt.I}`;
      const when = parseItDateTime(`${nt.G} ${nt.D} - ${nt.Ora || "12:00"}`) ?? new Date();
      const text = (nt.N ?? []).map((x: any) => (x.T && x.T !== "Generale" ? `${x.T}: ${x.N}` : x.N)).join("\n");
      if (!text) continue;
      await prisma.technicalNote.upsert({ where: { legacyId }, update: {}, create: { legacyId, clientId: client.id, text, photos: nt.Im?.length ? nt.Im : undefined, createdAt: when } });
      bump("note");
    }
    // storico punti
    for (const pm of det?.punti?.Storico ?? []) {
      const pts = parseInt(pm.P ?? pm.Punti ?? "0") || 0;
      if (!pts) continue;
      const exists = await prisma.pointsMovement.findFirst({ where: { clientId: client.id, points: pts, note: pm.N ?? pm.Nota ?? "WeGest" } });
      if (!exists) await prisma.pointsMovement.create({ data: { clientId: client.id, points: pts, note: pm.N ?? pm.Nota ?? "WeGest", createdAt: parseItDateTime(String(pm.D ?? "")) ?? undefined } });
    }
    // credito carta
    const credit = money(det?.credito?.Carta ?? det?.credito?.Credito ?? 0);
    if (credit) {
      const exists = await prisma.creditMovement.findFirst({ where: { clientId: client.id, note: "Saldo importato da WeGest" } });
      if (!exists) await prisma.creditMovement.create({ data: { clientId: client.id, amount: credit, kind: "prepagato", note: "Saldo importato da WeGest" } });
    }
    bump("clienti");
    if (++n % 200 === 0) console.log("clienti", n, "/", elenco.length);
  }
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

async function importVendite(L: Lookups) {
  const clients = await prisma.client.findMany({ where: { legacyId: { not: null } }, select: { id: true, legacyId: true } });
  const existing = new Set((await prisma.sale.findMany({ where: { legacyId: { not: null } }, select: { legacyId: true } })).map((s) => s.legacyId!));
  let n = 0;
  for (const c of clients) {
    const det = J<any>(`clienti/${c.legacyId}.json`);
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
      else if (methods.length > 1) {
        // WeGest espone solo i metodi usati, non la ripartizione: si attribuisce tutto al primo e si annota
        payments.push({ method: methods[0], amount: paid });
      } else if (paid > 0) payments.push({ method: "ALTRO", amount: paid });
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
      bump("vendite");
      bump("righe", items.length);
    }
    if (++n % 200 === 0) console.log("storico clienti", n, "/", clients.length, "vendite", stats.vendite ?? 0);
  }
}

/* ------------------------------------------------------------------ agenda */
async function importAgenda(L: Lookups) {
  const dir = path.join(DIR, "agenda");
  if (!fs.existsSync(dir)) return console.log("agenda: nessun file");
  const clients = new Map((await prisma.client.findMany({ where: { legacyId: { not: null } }, select: { id: true, legacyId: true } })).map((c) => [c.legacyId!, c.id]));
  const existing = new Set((await prisma.appointment.findMany({ where: { legacyId: { not: null } }, select: { legacyId: true } })).map((s) => s.legacyId!));
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
  for (const f of files) {
    const day = f.replace(".json", "");
    const raw = J<any>(`agenda/${f}`);
    const appts = decodeAgenda(raw, day);
    for (const a of appts) {
      if (existing.has(a.legacyId)) continue;
      if (a.clientName?.startsWith("Pausa") && a.start < new Date()) continue; // pause passate: inutili
      const clientId = a.clientLegacyId ? clients.get(a.clientLegacyId) ?? null : null;
      await prisma.appointment.create({
        data: {
          legacyId: a.legacyId,
          clientId,
          clientName: clientId ? null : a.clientName || null,
          operatorId: a.operatorLegacyId ? (await opByLegacy(a.operatorLegacyId)) ?? L.ops.get((a.operatorName ?? "").toLowerCase()) ?? null : L.ops.get((a.operatorName ?? "").toLowerCase()) ?? null,
          startAt: a.start,
          endAt: a.end,
          status: a.status,
          notes: a.notes || null,
          color: a.color || null,
          services: { create: a.services.map((s, i) => ({ name: s.name, durationMin: s.duration, serviceId: L.services.get(s.name.toLowerCase()) ?? null, sortOrder: i })) },
        },
      });
      bump("appuntamenti");
    }
  }
}
const opCache = new Map<string, string | null>();
/** operatore per legacyId; se non esiste più (ex collaboratore) lo crea disattivato per conservare lo storico */
async function opByLegacy(legacyId: string) {
  if (!opCache.has(legacyId)) {
    let op = await prisma.operator.findUnique({ where: { legacyId } });
    if (!op && /^\d+$/.test(legacyId)) op = await prisma.operator.create({ data: { legacyId, name: `Ex operatore ${legacyId}`, active: false, showInAgenda: false, showInCassa: false, sortOrder: 99 } });
    opCache.set(legacyId, op?.id ?? null);
  }
  return opCache.get(legacyId) ?? null;
}

type DecodedAppt = {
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
  services: { name: string; duration: number }[];
};

/**
 * Decodifica il formato compatto dell'agenda WeGest (verificato sui dati reali):
 *  IA = "<idAppHex>|<idClienteHex>"   G = "dd/mm/yyyy"   D = "ora|minuti" (decimali)
 *  C  = "cognome nome|flag|0|flag"    P = "A|n|n|<colore>|<nota>"  (A = appuntamento, P = pausa)
 *  St = "<completato s/n><flag><pausa s/n>"
 *  S[] = righe servizio: I = "<servizioHex>|<rigaHex>|<operatoreHex>|n|0|0", T = "<giornoHex>|<oraHex>|<minHex>|<durataClienteHex>|<durataOperatoreHex>|<giornoHex>"
 *  SN = { "N<servizioHex>": nome, "C<servizioHex>": colore }
 */
function decodeAgenda(raw: any, day: string): DecodedAppt[] {
  const out: DecodedAppt[] = [];
  if (!raw?.Appuntamenti) return out;
  const [y, mo, d] = day.split("-").map(Number);
  const SN: Record<string, string> = raw.SN ?? {};
  const hex = (h: string) => (h ? parseInt(h, 16) : NaN);
  const today = new Date();
  for (const a of raw.Appuntamenti as any[]) {
    const [idHex, clientHex] = String(a.IA ?? "").split("|");
    if (!idHex) {
      bump("agenda_scartati");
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
    for (const s of a.S ?? []) {
      const I = String(s.I ?? "").split("|");
      const T = String(s.T ?? "").split("|");
      const rowStart = romeDate(y, mo - 1, d, hex(T[1]) || hh || 0, hex(T[2]) || 0);
      const durC = hex(T[3]) || 30;
      const durO = hex(T[4]) || durC;
      const rowEnd = new Date(rowStart.getTime() + Math.max(durC, durO, 5) * 60000);
      if (rowEnd > end) end = rowEnd;
      if (!operatorLegacyId && I[2]) operatorLegacyId = String(hex(I[2]));
      if (I[0] && SN["N" + I[0]]) services.push({ name: SN["N" + I[0]], duration: durC });
      else if (!isPause) services.push({ name: "Servizio", duration: durC });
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
    bump(isPause ? "pause" : "agenda_decodificati");
  }
  return out;
}

/* ------------------------------------------------------------------ main */
async function main() {
  console.log("Import WeGest →", DIR, only.length ? `(solo: ${only.join(",")})` : "");
  if (run("base")) await importBase();
  const L = await lookups();
  if (run("clienti")) await importClienti(L);
  if (run("vendite")) await importVendite(L);
  if (run("agenda")) await importAgenda(L);
  console.table(stats);
  const counts = {
    clienti: await prisma.client.count(),
    operatori: await prisma.operator.count(),
    servizi: await prisma.service.count(),
    prodotti: await prisma.product.count(),
    vendite: await prisma.sale.count(),
    pagamenti: await prisma.payment.count(),
    appuntamenti: await prisma.appointment.count(),
    note: await prisma.technicalNote.count(),
  };
  console.table(counts);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
