import { startOfDay, endOfDay, parseISO, isValid } from "date-fns";
import { prisma } from "@/lib/db";
import { requireSession } from "@/lib/auth";
import { contactsVisibleTo, appointmentsWhereFor } from "@/lib/money";
import { hideCashAppointments } from "@/lib/staff-visibility";
import { AgendaBoard } from "@/components/agenda/AgendaBoard";

export const dynamic = "force-dynamic";

export default async function AgendaPage({
  searchParams,
}: {
  searchParams: Promise<{ d?: string; cliente?: string; apri?: string }>;
}) {
  const session = await requireSession();
  const showContacts = contactsVisibleTo(session);
  const { d, cliente, apri } = await searchParams;
  const parsed = d ? parseISO(d) : new Date();
  const day = isValid(parsed) ? parsed : new Date();

  const [salon, operators, services, appointmentsAll, preselected] = await Promise.all([
    prisma.salon.findUnique({ where: { id: "default" } }),
    prisma.operator.findMany({ where: { active: true, showInAgenda: true }, orderBy: { sortOrder: "asc" } }),
    prisma.service.findMany({ where: { active: true }, include: { category: true }, orderBy: [{ category: { name: "asc" } }, { name: "asc" }] }),
    prisma.appointment.findMany({
      where: { startAt: { gte: startOfDay(day), lte: endOfDay(day) }, ...appointmentsWhereFor(session) },
      include: { client: { select: { id: true, firstName: true, lastName: true, mobile: true, notes: true, showNoteInCassa: true, blacklist: true } }, services: true, operator: true },
      orderBy: { startAt: "asc" },
    }),
    cliente ? prisma.client.findUnique({ where: { id: cliente }, select: { id: true, firstName: true, lastName: true, mobile: true } }) : null,
  ]);

  // Clienti "nuovi": nessuna vendita né appuntamento prima di questa giornata → segno accanto al nome
  const appointments = await hideCashAppointments(session, appointmentsAll);
  const clientIds = [...new Set(appointments.map((a) => a.clientId).filter((x): x is string => !!x))];
  const [conVendite, conAppuntamenti] = clientIds.length
    ? await Promise.all([
        prisma.sale.findMany({ where: { clientId: { in: clientIds }, date: { lt: startOfDay(day) }, status: { not: "ANNULLATO" } }, select: { clientId: true }, distinct: ["clientId"] }),
        prisma.appointment.findMany({ where: { clientId: { in: clientIds }, startAt: { lt: startOfDay(day) }, status: { not: "ANNULLATO" } }, select: { clientId: true }, distinct: ["clientId"] }),
      ])
    : [[], []];
  const conStorico = new Set([...conVendite, ...conAppuntamenti].map((x) => x.clientId));

  const step = salon?.agendaStepMin ?? 15;
  return (
    <AgendaBoard
      openId={apri ?? null}
      day={day.toISOString()}
      step={step}
      openingHours={(salon?.openingHours as Record<string, { stato: string; f1?: { inizio: string; fine: string }; f2?: { inizio: string; fine: string } }>) ?? {}}
      operators={operators.map((o) => ({ id: o.id, name: o.name, color: o.color, shifts: o.shifts as Record<string, { stato: string; f1?: { inizio: string; fine: string } }> | null }))}
      services={services.map((s) => ({ id: s.id, name: s.name, duration: s.durationClient, operatorMin: Math.min(s.durationOperator || s.durationClient, s.durationClient), price: Number(s.price), color: s.color, category: s.category?.name ?? "Altro" }))}
      appointments={appointments.map((a) => ({
        id: a.id,
        clientId: a.clientId,
        clientName: a.client ? `${a.client.lastName} ${a.client.firstName}` : a.clientName ?? "",
        clientMobile: showContacts ? a.client?.mobile ?? null : null,
        isNew: !!a.clientId && !conStorico.has(a.clientId),
        clientNote: a.client?.showNoteInCassa ? a.client.notes : null,
        blacklist: session.role === "ADMIN" && !!a.client?.blacklist,
        operatorId: a.operatorId,
        startAt: a.startAt.toISOString(),
        endAt: a.endAt.toISOString(),
        status: a.status,
        notes: a.notes,
        color: a.color,
        reminderSentAt: a.reminderSentAt?.toISOString() ?? null,
        services: a.services.map((s) => ({ id: s.serviceId, name: s.name, duration: s.durationMin, operatorMin: Math.min(s.operatorMin ?? s.durationMin, s.durationMin) })),
      }))}
      preselected={preselected ? { id: preselected.id, name: `${preselected.lastName} ${preselected.firstName}`, mobile: showContacts ? preselected.mobile : null } : null}
    />
  );
}
