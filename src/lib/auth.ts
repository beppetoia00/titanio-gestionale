import { cookies } from "next/headers";
import { SignJWT, jwtVerify } from "jose";
import bcrypt from "bcryptjs";
import { cache } from "react";
import { redirect } from "next/navigation";
import { prisma } from "./db";
import type { Role } from "@/generated/prisma/client";

const COOKIE = "titanio_session";
const secret = () => new TextEncoder().encode(process.env.AUTH_SECRET ?? "dev-secret");

export type Session = {
  userId: string;
  name: string;
  email: string;
  role: Role;
  operatorId: string | null;
};

export async function createSession(s: Session) {
  const token = await new SignJWT(s)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("12h")
    .sign(secret());
  const jar = await cookies();
  jar.set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 12,
  });
}

export async function destroySession() {
  const jar = await cookies();
  jar.delete(COOKIE);
}

export const getSession = cache(async (): Promise<Session | null> => {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret());
    return payload as unknown as Session;
  } catch {
    return null;
  }
});

export async function requireSession(): Promise<Session> {
  const s = await getSession();
  if (!s) redirect("/login");
  return s;
}

export async function requireAdmin(): Promise<Session> {
  const s = await requireSession();
  if (s.role !== "ADMIN") redirect("/?denied=1");
  return s;
}

export const isAdmin = (s: Session | null) => s?.role === "ADMIN";

export async function login(email: string, password: string) {
  // Primo avvio: database vuoto → crea salone, utenti base e modelli messaggi,
  // così il titolare può entrare subito con le credenziali iniziali.
  if ((await prisma.user.count()) === 0) {
    const { runSeed } = await import("./seed");
    await runSeed(prisma);
  }
  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase().trim() } });
  if (!user || !user.active) return null;
  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) return null;
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  const s: Session = {
    userId: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    operatorId: user.operatorId,
  };
  await createSession(s);
  return s;
}

export const hashPassword = (pw: string) => bcrypt.hash(pw, 10);
