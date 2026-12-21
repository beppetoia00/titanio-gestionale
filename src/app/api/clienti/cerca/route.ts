import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { contactsVisibleTo } from "@/lib/money";

export async function GET(req: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json([], { status: 401 });
  const q = new URL(req.url).searchParams.get("q")?.trim() ?? "";
  if (q.length < 2) return NextResponse.json([]);
  const parts = q.split(/\s+/);
  const hits = await prisma.client.findMany({
    where: {
      active: true,
      AND: parts.map((p) => ({
        OR: [
          { firstName: { contains: p, mode: "insensitive" } },
          { lastName: { contains: p, mode: "insensitive" } },
          { mobile: { contains: p } },
          { fidelityCard: { contains: p } },
        ],
      })),
    },
    select: { id: true, firstName: true, lastName: true, mobile: true, blacklist: true },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    take: 12,
  });
  const out = hits.map((h) => ({ ...h, mobile: contactsVisibleTo(session) ? h.mobile : null, blacklist: session.role === "ADMIN" ? h.blacklist : false }));
  return NextResponse.json(out);
}
