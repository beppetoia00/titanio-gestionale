"use server";

import { revalidatePath } from "next/cache";
import { addMinutes } from "date-fns";
import { prisma } from "@/lib/db";
import { requireSession } from "@/lib/auth";
import { enqueueAutomation, rescheduleReminder, cancelQueued } from "@/lib/messaging/automations";
import { fireCrmEvent } from "@/lib/crm";
import { syncAppointmentToGoogle, deleteGoogleEvent } from "@/lib/google-calendar";
import type { AppointmentStatus } from "@/generated/prisma/client";

export type AppointmentInput = {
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
};

export async function saveAppointment(input: AppointmentInput) {
  await requireSession();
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
    price: s.price,
    sortOrder: i,
  }));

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

export async function moveAppointment(id: string, startAt: string, operatorId?: string) {
  await requireSession();
  const a = await prisma.appointment.findUniqueOrThrow({ where: { id } });
  const dur = (a.endAt.getTime() - a.startAt.getTime()) / 60000;
  const s = new Date(startAt);
  await prisma.appointment.update({
    where: { id },
    data: { startAt: s, endAt: addMinutes(s, dur), ...(operatorId ? { operatorId } : {}) },
  });
  if (a.clientId) await rescheduleReminder(id);
  await syncAppointmentToGoogle(id).catch(() => null);
  revalidatePath("/agenda");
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
