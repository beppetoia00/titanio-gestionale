"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requireSession } from "@/lib/auth";

/**
 * Pause, assenze e presenze degli operatori (menu sul nome dell'operatore in agenda, come WeGest).
 * Tutto in OperatorAbsence: status "pausa" (f1Start–f1End), "assente" (tutta la giornata),
 * "presente" (orario diverso dal turno: fascia 1 e, facoltativa, fascia 2).
 */
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const HM = /^\d{2}:\d{2}$/;
const dayOf = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);
const toMin = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
const clean = (s?: string | null) => (s ?? "").trim().slice(0, 300) || null;

async function assertOperator(operatorId: string) {
  const op = await prisma.operator.findUnique({ where: { id: operatorId }, select: { id: true } });
  if (!op) throw new Error("Operatore non trovato");
}

export async function addOperatorPause(input: { operatorId: string; date: string; start: string; end: string; note?: string | null }): Promise<{ ok: true } | { error: string }> {
  await requireSession();
  if (!YMD.test(input.date)) return { error: "Data non valida" };
  if (!HM.test(input.start) || !HM.test(input.end)) return { error: "Seleziona un orario di inizio e di fine" };
  if (toMin(input.end) <= toMin(input.start)) return { error: "L'orario di fine deve essere dopo quello di inizio" };
  await assertOperator(input.operatorId);
  await prisma.operatorAbsence.create({
    data: { operatorId: input.operatorId, date: dayOf(input.date), status: "pausa", f1Start: input.start, f1End: input.end, note: clean(input.note) },
  });
  revalidatePath("/agenda");
  return { ok: true };
}

/** Assenza per uno o più giorni (ferie, festa, malattia): un record per giorno; sostituisce una presenza/assenza già registrata in quei giorni. */
export async function addOperatorAbsence(input: { operatorId: string; from: string; to?: string | null; note?: string | null }): Promise<{ ok: true; days: number } | { error: string }> {
  await requireSession();
  const to = input.to || input.from;
  if (!YMD.test(input.from) || !YMD.test(to)) return { error: "Data non valida" };
  const a = dayOf(input.from);
  const b = dayOf(to);
  if (b < a) return { error: "La data finale è prima di quella iniziale" };
  const days = Math.round((b.getTime() - a.getTime()) / 86400000) + 1;
  if (days > 92) return { error: "Massimo 3 mesi alla volta" };
  await assertOperator(input.operatorId);
  const note = clean(input.note);
  await prisma.$transaction(async (tx) => {
    await tx.operatorAbsence.deleteMany({ where: { operatorId: input.operatorId, date: { gte: a, lte: b }, status: { in: ["assente", "presente"] } } });
    await tx.operatorAbsence.createMany({
      data: Array.from({ length: days }, (_, i) => ({ operatorId: input.operatorId, date: new Date(a.getTime() + i * 86400000), status: "assente", note })),
    });
  });
  revalidatePath("/agenda");
  return { ok: true, days };
}

/** Presenza con orario diverso dal turno per quella giornata (fascia 1 obbligatoria, fascia 2 facoltativa). */
export async function addOperatorPresence(input: { operatorId: string; date: string; f1Start: string; f1End: string; f2Start?: string | null; f2End?: string | null; note?: string | null }): Promise<{ ok: true } | { error: string }> {
  await requireSession();
  if (!YMD.test(input.date)) return { error: "Data non valida" };
  if (!HM.test(input.f1Start) || !HM.test(input.f1End)) return { error: "Seleziona gli orari della fascia 1" };
  if (toMin(input.f1End) <= toMin(input.f1Start)) return { error: "Fascia 1: l'orario di fine deve essere dopo quello di inizio" };
  const has2 = !!(input.f2Start || input.f2End);
  if (has2) {
    if (!HM.test(input.f2Start ?? "") || !HM.test(input.f2End ?? "")) return { error: "Fascia 2: compila inizio e fine, oppure lasciala vuota" };
    if (toMin(input.f2End!) <= toMin(input.f2Start!)) return { error: "Fascia 2: l'orario di fine deve essere dopo quello di inizio" };
    if (toMin(input.f2Start!) < toMin(input.f1End)) return { error: "La fascia 2 deve iniziare dopo la fine della fascia 1" };
  }
  await assertOperator(input.operatorId);
  const d = dayOf(input.date);
  await prisma.$transaction(async (tx) => {
    await tx.operatorAbsence.deleteMany({ where: { operatorId: input.operatorId, date: d, status: { in: ["assente", "presente"] } } });
    await tx.operatorAbsence.create({
      data: {
        operatorId: input.operatorId,
        date: d,
        status: "presente",
        f1Start: input.f1Start,
        f1End: input.f1End,
        f2Start: has2 ? input.f2Start : null,
        f2End: has2 ? input.f2End : null,
        note: clean(input.note),
      },
    });
  });
  revalidatePath("/agenda");
  return { ok: true };
}

export async function deleteOperatorAbsence(id: string): Promise<{ ok: true } | { error: string }> {
  await requireSession();
  await prisma.operatorAbsence.deleteMany({ where: { id } });
  revalidatePath("/agenda");
  return { ok: true };
}
