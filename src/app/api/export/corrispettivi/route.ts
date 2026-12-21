import { NextResponse } from "next/server";
import { format, parseISO, isValid, startOfDay, endOfDay, startOfMonth, endOfMonth, eachDayOfInterval } from "date-fns";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { num } from "@/lib/money";

export const dynamic = "force-dynamic";

/** Esporta i corrispettivi giornalieri del mese in CSV (solo admin). */
export async function GET(req: Request) {
  const session = await getSession();
  if (!session || session.role !== "ADMIN") return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const m = new URL(req.url).searchParams.get("m");
  const month = m && isValid(parseISO(m + "-01")) ? parseISO(m + "-01") : new Date();
  const from = startOfMonth(month);
  const to = endOfMonth(month);
  const payments = await prisma.payment.findMany({
    where: { sale: { date: { gte: startOfDay(from), lte: endOfDay(to) }, status: { not: "ANNULLATO" } } },
    include: { sale: { select: { date: true } } },
  });
  const lines = ["Data;Contanti;Elettronico;Altro;Totale;N. documenti"];
  for (const d of eachDayOfInterval({ start: from, end: to })) {
    const k = format(d, "yyyy-MM-dd");
    const ps = payments.filter((p) => format(p.sale.date, "yyyy-MM-dd") === k);
    const by = (ms: string[]) => ps.filter((p) => ms.includes(p.method)).reduce((a, p) => a + num(p.amount), 0);
    const f = (v: number) => v.toFixed(2).replace(".", ",");
    lines.push([format(d, "dd/MM/yyyy"), f(by(["CONTANTI"])), f(by(["BANCOMAT", "CARTA"])), f(by(["ALTRO", "CREDITO", "ABBONAMENTO"])), f(ps.reduce((a, p) => a + num(p.amount), 0)), new Set(ps.map((p) => p.saleId)).size].join(";"));
  }
  return new NextResponse("\uFEFF" + lines.join("\n"), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="corrispettivi-${format(from, "yyyy-MM")}.csv"`,
    },
  });
}
