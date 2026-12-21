import { NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { cookies } from "next/headers";
import { getSession } from "@/lib/auth";
import { googleAuthUrl } from "@/lib/google-calendar";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const session = await getSession();
  if (!session || session.role !== "ADMIN") return NextResponse.redirect(new URL("/login", req.url));
  if (!process.env.GOOGLE_CLIENT_ID) return NextResponse.redirect(new URL("/impostazioni/integrazioni?google=GOOGLE_CLIENT_ID%20mancante", req.url));
  const state = randomBytes(16).toString("hex");
  (await cookies()).set("g_state", state, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 600, path: "/" });
  return NextResponse.redirect(googleAuthUrl(state));
}
