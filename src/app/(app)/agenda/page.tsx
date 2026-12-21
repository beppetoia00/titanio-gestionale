import { startOfDay, endOfDay, parseISO, isValid } from "date-fns";
import { prisma } from "@/lib/db";
import { requireSession } from "@/lib/auth";
import { contactsVisibleTo } from "@/lib/money";
import { AgendaBoard } from "@/components/agenda/AgendaBoard";

export const dynamic = "force-dynamic";

export default async function AgendaPage({
  searchParams,
}: {
  searchParams: Promise<{ d?: string; cliente?: string }>;
}) {
  const session = await requireSession();
  const showContacts = contactsVisibleTo(session);
  const { d, cliente } = await searchParams;
  const parsed = d ? parseISO(d) : new Date();
  const day = isValid(parsed) ? parsed : new Date();

  const [salon, operators, services, appointments, preselected] = await Promise.all([
    prisma.salon.findUnique({ where: { id: "default" } }),
    prisma.operator.findMany({ where: { active: true, showInAgenda: true }, orderBy: { sortOrder: "asc" } }),
    prisma.service.findMany({ where: { active: true }, include: { category: true }, orderBy: [{ category: { name: "asc" } }, { name: "asc" }] }),
    prisma.appointment.findMany({
      where: { startAt: { gte: startOfDay(day), lte: endOfDay(day) } },
      include: { client: { select: { id: true, firstName: true, lastName: true, mobile: true, notes: true, showNoteInCassa: true } }, services: true, operator: true },
      orderBy: { startAt: "asc" },
    }),
    cliente ? prisma.client.findUnique({ where: { id: cliente }, select: { id: true, firstName: true, lastName: true, mobile: true } }) : null,
  ]);

  const step = salon?.agendaStepMin ?? 15;
  return (
    <AgendaBoard
      day={day.toISOString()}
      step={step}
      openingHours={(salon?.openingHours as Record<string, { stato: string; f1?: { inizio: string; fine: string }; f2?: { inizio: string; fine: string } }>) ?? {}}
      operators={operators.map((o) => ({ id: o.id, name: o.name, color: o.color, shifts: o.shifts as Record<string, { stato: string; f1?: { inizio: string; fine: string } }> | null }))}
      services={services.map((s) => ({ id: s.id, name: s.name, duration: s.durationClient, price: Number(s.price), color: s.color, category: s.category?.name ?? "Altro" }))}
      appointments={appointments.map((a) => ({
        id: a.id,
        clientId: a.clientId,
        clientName: a.client ? `${a.client.lastName} ${a.client.firstName}` : a.clientName ?? "",
        clientMobile: showContacts ? a.client?.mobile ?? null : null,
        clientNote: a.client?.showNoteInCassa ? a.client.notes : null,
        operatorId: a.operatorId,
        startAt: a.startAt.toISOString(),
        endAt: a.endAt.toISOString(),
        status: a.status,
        notes: a.notes,
        color: a.color,
        reminderSentAt: a.reminderSentAt?.toISOString() ?? null,
        services: a.services.map((s) => ({ id: s.serviceId, name: s.name, duration: s.durationMin })),
      }))}
      preselected={preselected ? { id: preselected.id, name: `${preselected.lastName} ${preselected.firstName}`, mobile: showContacts ? preselected.mobile : null } : null}
    />
  );
}
