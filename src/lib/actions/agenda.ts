"use server";

import { revalidatePath } from "next/cache";
import { addMinutes } from "date-fns";
import { prisma } from "@/lib/db";
import { requireSession } from "@/lib/auth";
import { enqueueAutomation, rescheduleReminder, cancelQueued } from "@/lib/messaging/automations";
import { fireCrmEvent } from "@/lib/crm";
import { syncAppointmentToGoogle, deleteGoogleEvent } from "@/lib/google-calendar";
import { findClientByPhone } from "@/lib/messaging/chat";
import { normalizePhone } from "@/lib/messaging/whatsapp";

const cap = (s: string) => s.toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
import type { AppointmentStatus } from "@/generated/prisma/client";

export type AppointmentInput = {
  /** cliente non ancora in anagrafica: viene creata al volo insieme all'appuntamento (se il cellulare esiste già, si riusa quella scheda) */
  newClient?: { firstName: string; lastName: string; mobile?: string | null } | null;
  id?: string;
  clientId?: string | null;
  clientName?: string | null;
  operatorId: string;
  startAt: string; // ISO
  serviceIds: string[];
  notes?: string | null;
  color?: string | null;
  status?: AppointmentStatus;
  sendConfirmation?: boolean;
  force?: boolean; // salva anche se si sovrappone a un altro appuntamento dello stesso operatore
};

type Seg = { from: number; to: number; label: string };
/** Intervalli in cui l'operatore è davvero impegnato: per ogni servizio solo il tempo operatore, non il tempo di posa. */
function busySegments(startAt: Date, services: { name: string; durationMin: number; operatorMin: number | null }[]): Seg[] {
  const out: Seg[] = [];
  let t = startAt.getTime();
  for (const s of services) {
    const op = Math.min(s.operatorMin ?? s.durationMin, s.durationMin);
    if (op > 0) out.push({ from: t, to: t + op * 60000, label: s.name });
    t += s.durationMin * 60000;
  }
  return out;
}

/** Controlla se i segmenti di lavoro si sovrappongono a quelli di altri appuntamenti dello stesso operatore. */
async function findConflict(operatorId: string, startAt: Date, endAt: Date, mine: Seg[], excludeId?: string) {
  const others = await prisma.appointment.findMany({
    where: { operatorId, id: excludeId ? { not: excludeId } : undefined, status: { notIn: ["ANNULLATO", "NON_PRESENTATO"] }, startAt: { lt: endAt }, endAt: { gt: startAt } },
    include: { services: { orderBy: { sortOrder: "asc" } }, client: { select: { firstName: true, lastName: true } } },
  });
  for (const o of others) {
    const segs = o.services.length ? busySegments(o.startAt, o.services) : [{ from: o.startAt.getTime(), to: o.endAt.getTime(), label: "" }];
    for (const a of mine)
      for (const b of segs)
        if (a.from < b.to && b.from < a.to) {
          const who = o.client ? `${o.client.lastName} ${o.client.firstName}` : o.clientName ?? "altro cliente";
          const hm = (ms: number) => new Date(ms).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" });
          return `Si sovrappone a ${who} (${b.label || "appuntamento"} ${hm(b.from)}–${hm(b.to)}): l'operatore è già impegnato in quel momento.`;
        }
  }
  return null;
}

export async function saveAppointment(input: AppointmentInput): Promise<{ id: string } | { error: string; conflict?: boolean }> {
  await requireSession();
  if (!input.clientId && input.newClient) {
    const firstName = cap(input.newClient.firstName.trim());
    const lastName = cap(input.newClient.lastName.trim());
    if (!firstName || !lastName) return { error: "Nome e cognome della nuova cliente sono obbligatori" };
    const mobile = input.newClient.mobile?.replace(/[^\d+]/g, "") || null;
    const existing = mobile ? await findClientByPhone(normalizePhone(mobile)) : null;
    if (existing) input.clientId = existing.id;
    else {
      const c = await prisma.client.create({ data: { firstName, lastName, mobile, whatsappOptIn: true, active: true }, select: { id: true } });
      input.clientId = c.id;
      await fireCrmEvent("client.created", c.id).catch(() => null);
    }
    input.clientName = null;
  }
  const services = await prisma.service.findMany({ where: { id: { in: input.serviceIds } } });
  const ordered = input.serviceIds.map((id) => services.find((s) => s.id === id)!).filter(Boolean);
  const duration = Math.max(15, ordered.reduce((a, s) => a + s.durationClient, 0));
  const startAt = new Date(input.startAt);
  const endAt = addMinutes(startAt, duration);
  const data = {
    clientId: input.clientId || null,
    clientName: input.clientName || null,
    operatorId: input.operatorId,
    startAt,
    endAt,
    notes: input.notes || null,
    color: input.color || ordered[0]?.color || null,
    status: input.status ?? "PRENOTATO",
  };
  const servicesData = ordered.map((s, i) => ({
    serviceId: s.id,
    name: s.name,
    durationMin: s.durationClient,
    operatorMin: Math.min(s.durationOperator || s.durationClient, s.durationClient),
    price: s.price,
    sortOrder: i,
  }));
  // Sovrapposizioni: conta solo il tempo operatore; durante la posa l'operatore può seguire un'altra cliente
  if (!input.force) {
    const conflict = await findConflict(input.operatorId, startAt, endAt, busySegments(startAt, servicesData), input.id);
    if (conflict) return { error: conflict, conflict: true };
  }

  let id = input.id;
  let moved = false;
  if (id) {
    const prev = await prisma.appointment.findUnique({ where: { id } });
    moved = !!prev && prev.startAt.getTime() !== startAt.getTime();
    await prisma.$transaction([
      prisma.appointmentService.deleteMany({ where: { appointmentId: id } }),
      prisma.appointment.update({ where: { id }, data: { ...data, services: { create: servicesData } } }),
    ]);
  } else {
    const a = await prisma.appointment.create({ data: { ...data, services: { create: servicesData } } });
    id = a.id;
  }

  if (data.clientId) {
    if (moved) await rescheduleReminder(id);
    else await enqueueAutomation("PROMEMORIA_APPUNTAMENTO", { appointmentId: id });
    if (input.sendConfirmation && !input.id) await enqueueAutomation("CONFERMA_PRENOTAZIONE", { appointmentId: id });
  }
  await fireCrmEvent(input.id ? "appointment.updated" : "appointment.created", id);
  await syncAppointmentToGoogle(id).catch(() => null);
  revalidatePath("/agenda");
  return { id };
}

export async function moveAppointment(id: string, startAt: string, operatorId?: string, force = false): Promise<{ ok: true } | { error: string; conflict?: boolean }> {
  await requireSession();
  const a = await prisma.appointment.findUniqueOrThrow({ where: { id }, include: { services: { orderBy: { sortOrder: "asc" } } } });
  const dur = (a.endAt.getTime() - a.startAt.getTime()) / 60000;
  const s = new Date(startAt);
  const opId = operatorId ?? a.operatorId;
  if (!force && opId) {
    const mine = a.services.length ? busySegments(s, a.services) : [{ from: s.getTime(), to: addMinutes(s, dur).getTime(), label: "" }];
    const conflict = await findConflict(opId, s, addMinutes(s, dur), mine, id);
    if (conflict) return { error: conflict, conflict: true };
  }
  await prisma.appointment.update({
    where: { id },
    data: { startAt: s, endAt: addMinutes(s, dur), ...(operatorId ? { operatorId } : {}) },
  });
  if (a.clientId) await rescheduleReminder(id);
  await syncAppointmentToGoogle(id).catch(() => null);
  revalidatePath("/agenda");
  return { ok: true };
}

/**
 * Sposta solo alcuni servizi di un appuntamento (es. la sola piega) in un altro orario/giorno/operatore, come su WeGest:
 * i servizi scelti diventano un nuovo appuntamento della stessa cliente; quelli rimasti restano al loro orario.
 * Se si spostano tutti i servizi equivale a moveAppointment.
 */
export async function moveAppointmentPart(id: string, indexes: number[], startAt: string, operatorId: string, force = false): Promise<{ ok: true; newId?: string } | { error: string; conflict?: boolean }> {
  await requireSession();
  const a = await prisma.appointment.findUniqueOrThrow({ where: { id }, include: { services: { orderBy: { sortOrder: "asc" } } } });
  const idx = [...new Set(indexes)].filter((i) => i >= 0 && i < a.services.length).sort((x, y) => x - y);
  if (a.services.length === 0 || idx.length === 0 || idx.length === a.services.length) return moveAppointment(id, startAt, operatorId, force);
  if (idx.some((v, i) => i > 0 && v !== idx[i - 1] + 1)) return { error: "Si possono spostare solo servizi consecutivi." };

  const moving = idx.map((i) => a.services[i]);
  const remaining = a.services.filter((_, i) => !idx.includes(i)).map((x) => ({ ...x }));
  const movedMin = moving.reduce((t, x) => t + x.durationMin, 0);
  const s = new Date(startAt);
  const e = addMinutes(s, movedMin);

  // orari di ciò che resta: se parte l'inizio, l'appuntamento comincia dopo; se parte un pezzo centrale, il servizio precedente copre il buco (posa) così gli altri non slittano
  let newStart = a.startAt;
  if (idx[0] === 0) newStart = addMinutes(a.startAt, movedMin);
  else if (idx[idx.length - 1] !== a.services.length - 1) {
    const prev = remaining.find((x) => x.sortOrder === a.services[idx[0] - 1].sortOrder)!;
    prev.durationMin += movedMin;
  }
  const newEnd = addMinutes(newStart, remaining.reduce((t, x) => t + x.durationMin, 0));

  if (!force) {
    const mine = busySegments(s, moving);
    const conflict = await findConflict(operatorId, s, e, mine, id);
    if (conflict) return { error: conflict, conflict: true };
    if (operatorId === a.operatorId) {
      // anche contro ciò che resta dello stesso appuntamento
      for (const m of mine) for (const r of busySegments(newStart, remaining)) if (m.from < r.to && r.from < m.to) return { error: `Si sovrappone a ${r.label} della stessa cliente.`, conflict: true };
    }
  }

  const created = await prisma.$transaction(async (tx) => {
    await tx.appointmentService.deleteMany({ where: { id: { in: moving.map((x) => x.id) } } });
    for (const [i, r] of remaining.entries()) await tx.appointmentService.update({ where: { id: r.id }, data: { durationMin: r.durationMin, sortOrder: i } });
    await tx.appointment.update({ where: { id }, data: { startAt: newStart, endAt: newEnd } });
    return tx.appointment.create({
      data: {
        clientId: a.clientId,
        clientName: a.clientName,
        operatorId,
        startAt: s,
        endAt: e,
        notes: a.notes,
        color: a.color,
        status: a.status === "COMPLETATO" || a.status === "ANNULLATO" || a.status === "NON_PRESENTATO" ? "PRENOTATO" : a.status,
        services: { create: moving.map((x, i) => ({ serviceId: x.serviceId, name: x.name, durationMin: x.durationMin, operatorMin: x.operatorMin, price: x.price, sortOrder: i })) },
      },
      select: { id: true },
    });
  });
  if (a.clientId) {
    await rescheduleReminder(id);
    await enqueueAutomation("PROMEMORIA_APPUNTAMENTO", { appointmentId: created.id });
  }
  await syncAppointmentToGoogle(id).catch(() => null);
  await syncAppointmentToGoogle(created.id).catch(() => null);
  revalidatePath("/agenda");
  return { ok: true, newId: created.id };
}

/**
 * Ridimensiona col mouse un servizio dell'appuntamento (come la "tendina" di WeGest):
 *  - kind "work": cambia i minuti di lavoro dell'operatrice (la posa resta uguale);
 *  - kind "posa": cambia i minuti di posa (il lavoro resta uguale).
 * I servizi successivi slittano di conseguenza; l'orario di fine viene ricalcolato.
 */
export async function resizeAppointmentService(id: string, index: number, kind: "work" | "posa", minutes: number, force = false): Promise<{ ok: true } | { error: string; conflict?: boolean }> {
  await requireSession();
  const a = await prisma.appointment.findUniqueOrThrow({ where: { id }, include: { services: { orderBy: { sortOrder: "asc" } } } });
  const svc = a.services[index];
  if (!svc) return { error: "Servizio non trovato." };
  const snap = Math.max(0, Math.round(minutes / 5) * 5);
  const work0 = Math.min(svc.operatorMin ?? svc.durationMin, svc.durationMin);
  const posa0 = svc.durationMin - work0;
  const work = kind === "work" ? Math.max(5, snap) : work0;
  const posa = kind === "posa" ? snap : posa0;
  const next = a.services.map((x, i) => (i === index ? { ...x, durationMin: work + posa, operatorMin: work } : x));
  const total = next.reduce((t, x) => t + x.durationMin, 0);
  const endAt = addMinutes(a.startAt, Math.max(5, total));
  if (!force && a.operatorId) {
    const conflict = await findConflict(a.operatorId, a.startAt, endAt, busySegments(a.startAt, next), id);
    if (conflict) return { error: conflict, conflict: true };
  }
  await prisma.$transaction([
    prisma.appointmentService.update({ where: { id: svc.id }, data: { durationMin: work + posa, operatorMin: work } }),
    prisma.appointment.update({ where: { id }, data: { endAt } }),
  ]);
  await syncAppointmentToGoogle(id).catch(() => null);
  revalidatePath("/agenda");
  return { ok: true };
}

/** Toglie un singolo servizio da un appuntamento (dalla modifica, anche per le schede separate della stessa cliente); se era l'ultimo, elimina l'appuntamento. */
export async function removeAppointmentService(id: string, index: number): Promise<{ ok: true; deleted?: boolean } | { error: string }> {
  await requireSession();
  const a = await prisma.appointment.findUnique({ where: { id }, include: { services: { orderBy: { sortOrder: "asc" } } } });
  if (!a) return { error: "Appuntamento non trovato" };
  const target = a.services[index];
  if (!target) return { error: "Servizio non trovato" };
  if (a.services.length <= 1) {
    await deleteAppointment(id);
    return { ok: true, deleted: true };
  }
  const remaining = a.services.filter((s) => s.id !== target.id);
  const endAt = addMinutes(a.startAt, remaining.reduce((t, s) => t + s.durationMin, 0));
  await prisma.$transaction([
    prisma.appointmentService.delete({ where: { id: target.id } }),
    ...remaining.map((s, i) => prisma.appointmentService.update({ where: { id: s.id }, data: { sortOrder: i } })),
    prisma.appointment.update({ where: { id }, data: { endAt } }),
  ]);
  if (a.clientId) await rescheduleReminder(id);
  await fireCrmEvent("appointment.updated", id).catch(() => null);
  await syncAppointmentToGoogle(id).catch(() => null);
  revalidatePath("/agenda");
  return { ok: true };
}

export async function setAppointmentStatus(id: string, status: AppointmentStatus) {
  await requireSession();
  await prisma.appointment.update({ where: { id }, data: { status } });
  if (status === "ANNULLATO") {
    await cancelQueued(`appointment:${id}`);
    await deleteGoogleEvent(id).catch(() => null);
  }
  revalidatePath("/agenda");
}

export async function deleteAppointment(id: string) {
  await requireSession();
  await cancelQueued(`appointment:${id}`);
  await deleteGoogleEvent(id).catch(() => null);
  await prisma.appointment.delete({ where: { id } });
  revalidatePath("/agenda");
}
