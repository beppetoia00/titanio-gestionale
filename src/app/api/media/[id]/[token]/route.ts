import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

/** File inviati dalla chat e salvati nel database: pubblici (Twilio li scarica da qui) ma protetti dal token casuale. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string; token: string }> }) {
  const { id, token } = await ctx.params;
  const f = await prisma.mediaFile.findUnique({ where: { id } });
  if (!f || f.token !== token) return new NextResponse("Non trovato", { status: 404 });
  return new NextResponse(new Uint8Array(f.data), {
    headers: {
      "Content-Type": f.mime,
      "Content-Length": String(f.size),
      "Cache-Control": "public, max-age=31536000, immutable",
      "Content-Disposition": `inline; filename="${(f.name ?? "file").replace(/[^\w.\-]/g, "_")}"`,
    },
  });
}

export const HEAD = GET;
