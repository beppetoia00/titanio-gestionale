import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSession } from "@/lib/auth";
import { exchangeCode } from "@/lib/google-calendar";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const session = await getSession();
  const url = new URL(req.url);
  const back = (msg: string) => NextResponse.redirect(new URL(`/impostazioni/integrazioni?google=${encodeURIComponent(msg)}`, url.origin));
  if (!session || session.role !== "ADMIN") return NextResponse.redirect(new URL("/login", url.origin));
  const err = url.searchParams.get("error");
  if (err) return back(err);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const jar = await cookies();
  if (!code || !state || state !== jar.get("g_state")?.value) return back("stato non valido, riprova");
  jar.delete("g_state");
  try {
    await exchangeCode(code);
    return back("ok");
  } catch (e) {
    return back(String(e instanceof Error ? e.message : e));
  }
}
