import { prisma } from "@/lib/db";
import type { Session } from "@/lib/auth";

/**
 * Regola staff: chi paga in contanti sparisce. Oltre al passaggio collegato all'appuntamento (filtro Prisma
 * appointmentsWhereFor), nasconde anche gli appuntamenti della cliente nel giorno in cui ha un passaggio in contanti
 * non collegato (es. chiuso dalla Cassa senza passare dall'agenda).
 */
export async function hideCashAppointments<T extends { id: string; clientId: string | null; startAt: Date }>(session: Session | null, appts: T[]): Promise<T[]> {
  if (session?.role === "ADMIN" || appts.length === 0) return appts;
  const clientIds = [...new Set(appts.map((a) => a.clientId).filter((x): x is string => !!x))];
  if (clientIds.length === 0) return appts;
  const times = appts.map((a) => a.startAt.getTime());
  const from = new Date(Math.min(...times) - 36 * 3600_000);
  const to = new Date(Math.max(...times) + 36 * 3600_000);
  const cash = await prisma.sale.findMany({
    where: { clientId: { in: clientIds }, status: "COMPLETATO", date: { gte: from, lte: to }, payments: { some: { method: "CONTANTI" } } },
    select: { clientId: true, date: true, appointmentId: true },
  });
  if (cash.length === 0) return appts;
  const romeDay = (d: Date) => d.toLocaleDateString("it-IT", { timeZone: "Europe/Rome" });
  const hiddenDays = new Set(cash.map((s) => `${s.clientId}|${romeDay(s.date)}`));
  const hiddenAppts = new Set(cash.map((s) => s.appointmentId).filter(Boolean));
  return appts.filter((a) => !hiddenAppts.has(a.id) && !(a.clientId && hiddenDays.has(`${a.clientId}|${romeDay(a.startAt)}`)));
}
