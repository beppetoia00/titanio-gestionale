"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requireSession } from "@/lib/auth";
import { fireCrmEvent } from "@/lib/crm";
import { enqueueAutomation } from "@/lib/messaging/automations";
import type { PaymentMethod, SaleItemType, DocumentType } from "@/generated/prisma/client";

export type CartLine = {
  type: SaleItemType;
  refId?: string | null;
  name: string;
  operatorId?: string | null;
  quantity: number;
  listPrice: number;
  discountPct: number;
  price: number; // totale riga applicato
  proposal?: boolean;
};

export type CheckoutInput = {
  clientId?: string | null;
  appointmentId?: string | null;
  lines: CartLine[];
  payments: { method: PaymentMethod; amount: number }[];
  discount: number; // sconto sul totale (euro)
  documentType: DocumentType;
  notes?: string;
  suspended: number;
  pointsToAdd?: number;
};

export async function checkout(input: CheckoutInput) {
  const session = await requireSession();
  if (!input.lines.length) throw new Error("Nessuna voce in cassa");
  const subtotal = round(input.lines.reduce((a, l) => a + l.price, 0));
  const total = round(Math.max(0, subtotal - input.discount));
  const paid = round(input.payments.reduce((a, p) => a + p.amount, 0));
  const suspended = round(Math.max(0, total - paid));

  const sale = await prisma.$transaction(async (tx) => {
    const s = await tx.sale.create({
      data: {
        clientId: input.clientId || null,
        appointmentId: input.appointmentId || null,
        cashierId: session.operatorId,
        status: suspended > 0 ? "SOSPESO" : "COMPLETATO",
        documentType: input.documentType,
        subtotal,
        discount: input.discount,
        total,
        paid,
        suspended,
        notes: input.notes || null,
        items: {
          create: input.lines.map((l) => ({
            type: l.type,
            serviceId: l.type === "SERVIZIO" ? l.refId ?? null : null,
            productId: l.type === "PRODOTTO" ? l.refId ?? null : null,
            name: l.name,
            operatorId: l.operatorId || null,
            quantity: l.quantity,
            listPrice: l.listPrice,
            discountPct: l.discountPct,
            price: l.price,
            proposal: !!l.proposal,
          })),
        },
        payments: { create: input.payments.filter((p) => p.amount > 0).map((p) => ({ method: p.method, amount: p.amount })) },
      },
    });
    // scarico magazzino
    for (const l of input.lines) {
      if (l.type === "PRODOTTO" && l.refId) {
        await tx.product.update({ where: { id: l.refId }, data: { stock: { decrement: l.quantity } } });
        await tx.stockMovement.create({ data: { productId: l.refId, type: "VENDITA", quantity: -l.quantity, value: l.price, description: `Vendita cassa #${s.number}` } });
      }
    }
    // credito prepagato usato
    const credit = input.payments.find((p) => p.method === "CREDITO");
    if (credit && credit.amount > 0 && input.clientId) {
      await tx.creditMovement.create({ data: { clientId: input.clientId, amount: -credit.amount, kind: "prepagato", note: `Pagamento cassa #${s.number}` } });
    }
    if (input.clientId) {
      if (suspended > 0) await tx.creditMovement.create({ data: { clientId: input.clientId, amount: -suspended, kind: "sospeso", note: `Sospeso cassa #${s.number}` } });
      if (input.pointsToAdd) {
        await tx.pointsMovement.create({ data: { clientId: input.clientId, points: input.pointsToAdd, note: `Passaggio cassa #${s.number}` } });
        await tx.client.update({ where: { id: input.clientId }, data: { points: { increment: input.pointsToAdd } } });
      }
      await tx.client.update({ where: { id: input.clientId }, data: { frequency: await computeFrequency(tx, input.clientId) } });
    }
    if (input.appointmentId) await tx.appointment.update({ where: { id: input.appointmentId }, data: { status: "COMPLETATO" } });
    return s;
  });

  await fireCrmEvent("sale.completed", sale.id);
  if (input.clientId) await enqueueAutomation("POST_VISITA", { clientId: input.clientId, saleId: sale.id });
  revalidatePath("/cassa");
  revalidatePath("/");
  return { id: sale.id, number: sale.number };
}

async function computeFrequency(tx: { sale: { findMany: typeof prisma.sale.findMany } }, clientId: string) {
  const last = await tx.sale.findMany({ where: { clientId, status: { in: ["COMPLETATO", "SOSPESO"] } }, orderBy: { date: "desc" }, take: 6, select: { date: true } });
  if (last.length < 2) return "occasionale";
  const gaps: number[] = [];
  for (let i = 0; i < last.length - 1; i++) gaps.push((last[i].date.getTime() - last[i + 1].date.getTime()) / 86400000);
  const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  if (avg <= 21) return "quindicinale";
  if (avg <= 45) return "mensile";
  if (avg <= 75) return "bimestrale";
  if (avg <= 105) return "trimestrale";
  if (avg <= 140) return "quadrimestrale";
  return "occasionale";
}

/** Un passaggio chiuso può essere corretto (metodo di pagamento, prezzi, righe, sconto…): l'admin sempre, lo staff solo se non ci sono contanti. */
export async function canEditSale(session: { role: string }, payments: { method: PaymentMethod }[], status: string) {
  if (status === "ANNULLATO") return false;
  if (session.role === "ADMIN") return true;
  return !payments.some((p) => p.method === "CONTANTI");
}

/** Modifica un passaggio cassa già chiuso: sostituisce righe e pagamenti, riallinea magazzino, credito e sospeso. */
export async function updateSale(saleId: string, input: CheckoutInput) {
  const session = await requireSession();
  if (!input.lines.length) throw new Error("Nessuna voce in cassa");
  const old = await prisma.sale.findUniqueOrThrow({ where: { id: saleId }, include: { items: true, payments: true } });
  if (!(await canEditSale(session, old.payments, old.status))) throw new Error("Questo passaggio può essere modificato solo dall'amministratore");
  const subtotal = round(input.lines.reduce((a, l) => a + l.price, 0));
  const total = round(Math.max(0, subtotal - input.discount));
  const paid = round(input.payments.reduce((a, p) => a + p.amount, 0));
  const suspended = round(Math.max(0, total - paid));
  const clientId = input.clientId || old.clientId || null;

  await prisma.$transaction(async (tx) => {
    // 1) magazzino: rimetti a posto le vecchie righe prodotto
    for (const it of old.items) {
      if (it.productId) {
        await tx.product.update({ where: { id: it.productId }, data: { stock: { increment: it.quantity } } });
        await tx.stockMovement.create({ data: { productId: it.productId, type: "RETTIFICA", quantity: it.quantity, description: `Modifica cassa #${old.number} (storno)` } });
      }
    }
    await tx.saleItem.deleteMany({ where: { saleId } });
    await tx.payment.deleteMany({ where: { saleId } });
    // 2) credito / sospeso legati a questo passaggio: ricalcolati da zero
    if (old.clientId) await tx.creditMovement.deleteMany({ where: { clientId: old.clientId, note: { in: [`Pagamento cassa #${old.number}`, `Sospeso cassa #${old.number}`] } } });
    await tx.sale.update({
      where: { id: saleId },
      data: {
        clientId,
        status: suspended > 0 ? "SOSPESO" : "COMPLETATO",
        documentType: input.documentType,
        subtotal,
        discount: input.discount,
        total,
        paid,
        suspended,
        notes: input.notes || null,
        items: {
          create: input.lines.map((l) => ({
            type: l.type,
            serviceId: l.type === "SERVIZIO" ? l.refId ?? null : null,
            productId: l.type === "PRODOTTO" ? l.refId ?? null : null,
            name: l.name,
            operatorId: l.operatorId || null,
            quantity: l.quantity,
            listPrice: l.listPrice,
            discountPct: l.discountPct,
            price: l.price,
            proposal: !!l.proposal,
          })),
        },
        payments: { create: input.payments.filter((p) => p.amount > 0).map((p) => ({ method: p.method, amount: p.amount })) },
      },
    });
    for (const l of input.lines) {
      if (l.type === "PRODOTTO" && l.refId) {
        await tx.product.update({ where: { id: l.refId }, data: { stock: { decrement: l.quantity } } });
        await tx.stockMovement.create({ data: { productId: l.refId, type: "VENDITA", quantity: -l.quantity, value: l.price, description: `Modifica cassa #${old.number}` } });
      }
    }
    if (clientId) {
      const credit = input.payments.find((p) => p.method === "CREDITO");
      if (credit && credit.amount > 0) await tx.creditMovement.create({ data: { clientId, amount: -credit.amount, kind: "prepagato", note: `Pagamento cassa #${old.number}` } });
      if (suspended > 0) await tx.creditMovement.create({ data: { clientId, amount: -suspended, kind: "sospeso", note: `Sospeso cassa #${old.number}` } });
    }
  });
  revalidatePath("/cassa");
  revalidatePath("/cassa/storico");
  revalidatePath("/clienti");
  revalidatePath("/");
  return { id: saleId, number: old.number };
}

export async function cancelSale(id: string) {
  const s = await requireSession();
  if (s.role !== "ADMIN") throw new Error("Solo l'amministratore può annullare un passaggio cassa");
  const sale = await prisma.sale.findUniqueOrThrow({ where: { id }, include: { items: true } });
  await prisma.$transaction(async (tx) => {
    await tx.sale.update({ where: { id }, data: { status: "ANNULLATO" } });
    for (const it of sale.items) {
      if (it.productId) {
        await tx.product.update({ where: { id: it.productId }, data: { stock: { increment: it.quantity } } });
        await tx.stockMovement.create({ data: { productId: it.productId, type: "RETTIFICA", quantity: it.quantity, description: `Annullamento cassa #${sale.number}` } });
      }
    }
  });
  revalidatePath("/cassa/storico");
}

export async function settleSuspended(saleId: string, formData: FormData) {
  await requireSession();
  const method = String(formData.get("method") ?? "CONTANTI") as PaymentMethod;
  const amount = Number(String(formData.get("amount") ?? "0").replace(",", "."));
  if (!amount) return;
  const sale = await prisma.sale.findUniqueOrThrow({ where: { id: saleId } });
  const newSusp = round(Math.max(0, Number(sale.suspended) - amount));
  await prisma.$transaction([
    prisma.payment.create({ data: { saleId, method, amount, note: "Saldo sospeso" } }),
    prisma.sale.update({ where: { id: saleId }, data: { paid: { increment: amount }, suspended: newSusp, status: newSusp > 0 ? "SOSPESO" : "COMPLETATO" } }),
    ...(sale.clientId ? [prisma.creditMovement.create({ data: { clientId: sale.clientId, amount, kind: "sospeso", note: `Saldo sospeso cassa #${sale.number}` } })] : []),
  ]);
  revalidatePath("/cassa/storico");
}

const round = (n: number) => Math.round(n * 100) / 100;
