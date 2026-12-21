import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { appointmentsWhereFor } from "@/lib/money";
import { hideCashAppointments } from "@/lib/staff-visibility";

/** Ricerca appuntamenti per nome cliente (passati e futuri): usata dal "Cerca appuntamento" in agenda */
export async function GET(req: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json([], { status: 401 });
  const q = new URL(req.url).searchParams.get("q")?.trim() ?? "";
  if (q.length < 2) return NextResponse.json([]);
  const parts = q.split(/\s+/);
  const clientMatch = {
    AND: parts.map((p) => ({ OR: [{ firstName: { contains: p, mode: "insensitive" as const } }, { lastName: { contains: p, mode: "insensitive" as const } }] })),
  };
  const now = new Date();
  const [futuriAll, passatiAll] = await Promise.all([
    prisma.appointment.findMany({
      where: { startAt: { gte: now }, status: { not: "ANNULLATO" }, OR: [{ client: clientMatch }, { clientName: { contains: q, mode: "insensitive" } }], AND: [appointmentsWhereFor(session)] },
      include: { client: { select: { firstName: true, lastName: true, blacklist: true } }, operator: { select: { name: true } }, services: { select: { name: true } } },
      orderBy: { startAt: "asc" },
      take: 10,
    }),
    prisma.appointment.findMany({
      where: { startAt: { lt: now }, status: { not: "ANNULLATO" }, OR: [{ client: clientMatch }, { clientName: { contains: q, mode: "insensitive" } }], AND: [appointmentsWhereFor(session)] },
      include: { client: { select: { firstName: true, lastName: true, blacklist: true } }, operator: { select: { name: true } }, services: { select: { name: true } } },
      orderBy: { startAt: "desc" },
      take: 10,
    }),
  ]);
  const [futuri, passati] = await Promise.all([hideCashAppointments(session, futuriAll), hideCashAppointments(session, passatiAll)]);
  const map = (a: (typeof futuri)[number]) => ({
    id: a.id,
    startAt: a.startAt.toISOString(),
    clientName: a.client ? `${a.client.lastName} ${a.client.firstName}` : a.clientName ?? "",
    operator: a.operator?.name ?? "",
    services: a.services.map((s) => s.name).join(", "),
    status: a.status,
    blacklist: session.role === "ADMIN" && !!a.client?.blacklist,
  });
  return NextResponse.json({ futuri: futuri.map(map), passati: passati.map(map) });
}
