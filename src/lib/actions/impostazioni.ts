"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireAdmin, hashPassword } from "@/lib/auth";
import type { CrmProvider, Role, Prisma } from "@/generated/prisma/client";

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const opt = (v: FormDataEntryValue | null) => str(v) || null;
const num = (v: FormDataEntryValue | null, d = 0) => {
  const x = Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(x) ? x : d;
};

const DAYS = ["lunedi", "martedi", "mercoledi", "giovedi", "venerdi", "sabato", "domenica"] as const;

export async function saveSalon(formData: FormData) {
  await requireAdmin();
  const openingHours: Record<string, Prisma.InputJsonValue> = {};
  for (const d of DAYS) {
    const open = formData.get(`${d}_open`) === "on";
    openingHours[d] = open
      ? {
          stato: "aperto",
          f1: { inizio: str(formData.get(`${d}_f1i`)) || "10:00", fine: str(formData.get(`${d}_f1f`)) || "20:00" },
          ...(str(formData.get(`${d}_f2i`)) ? { f2: { inizio: str(formData.get(`${d}_f2i`)), fine: str(formData.get(`${d}_f2f`)) } } : {}),
        }
      : { stato: "chiuso" };
  }
  await prisma.salon.upsert({
    where: { id: "default" },
    update: {
      name: str(formData.get("name")) || "Titanio Parrucchieri",
      address: opt(formData.get("address")),
      city: opt(formData.get("city")),
      province: opt(formData.get("province")),
      cap: opt(formData.get("cap")),
      phone: opt(formData.get("phone")),
      mobile: opt(formData.get("mobile")),
      email: opt(formData.get("email")),
      vat: opt(formData.get("vat")),
      fiscalCode: opt(formData.get("fiscalCode")),
      website: opt(formData.get("website")),
      instagram: opt(formData.get("instagram")),
      agendaStepMin: num(formData.get("agendaStepMin"), 15),
      openingHours,
    },
    create: { id: "default", name: str(formData.get("name")) || "Titanio Parrucchieri", openingHours },
  });
  revalidatePath("/", "layout");
}

export async function saveOperator(id: string | null, formData: FormData) {
  await requireAdmin();
  const shifts: Record<string, Prisma.InputJsonValue> = {};
  for (const d of DAYS) {
    const on = formData.get(`${d}_on`) === "on";
    shifts[d] = on ? { stato: "lavora", inizio: str(formData.get(`${d}_i`)) || "10:00", fine: str(formData.get(`${d}_f`)) || "20:00" } : { stato: "riposo" };
  }
  const data = {
    name: str(formData.get("name")),
    initials: opt(formData.get("initials")),
    color: opt(formData.get("color")),
    showInAgenda: formData.get("showInAgenda") === "on",
    showInCassa: formData.get("showInCassa") === "on",
    coefficient: num(formData.get("coefficient"), 1),
    sortOrder: num(formData.get("sortOrder")),
    active: formData.get("active") !== "off",
    shifts,
  };
  if (!data.name) return;
  if (id) await prisma.operator.update({ where: { id }, data });
  else await prisma.operator.create({ data });
  revalidatePath("/impostazioni/operatori");
  revalidatePath("/agenda");
  redirect("/impostazioni/operatori");
}

export async function toggleOperator(id: string) {
  await requireAdmin();
  const o = await prisma.operator.findUniqueOrThrow({ where: { id } });
  await prisma.operator.update({ where: { id }, data: { active: !o.active } });
  revalidatePath("/impostazioni/operatori");
}

export async function saveUser(id: string | null, formData: FormData) {
  const me = await requireAdmin();
  const email = str(formData.get("email")).toLowerCase();
  const password = str(formData.get("password"));
  const role = (str(formData.get("role")) || "STAFF") as Role;
  const data = {
    email,
    name: str(formData.get("name")),
    role,
    operatorId: opt(formData.get("operatorId")),
    active: formData.get("active") !== "off",
  };
  if (!data.name || !email) return;
  if (id) {
    if (id === me.userId && role !== "ADMIN") return; // non declassarti da solo
    await prisma.user.update({ where: { id }, data: { ...data, ...(password ? { passwordHash: await hashPassword(password) } : {}) } });
  } else {
    if (!password || password.length < 8) redirect("/impostazioni/operatori?error=Password%20minimo%208%20caratteri");
    await prisma.user.create({ data: { ...data, passwordHash: await hashPassword(password) } });
  }
  revalidatePath("/impostazioni/operatori");
  redirect("/impostazioni/operatori");
}

export async function toggleUser(id: string) {
  const me = await requireAdmin();
  if (id === me.userId) return;
  const u = await prisma.user.findUniqueOrThrow({ where: { id } });
  await prisma.user.update({ where: { id }, data: { active: !u.active } });
  revalidatePath("/impostazioni/operatori");
}

export async function saveService(id: string | null, formData: FormData) {
  await requireAdmin();
  const data = {
    name: str(formData.get("name")),
    categoryId: opt(formData.get("categoryId")),
    price: num(formData.get("price")),
    durationClient: num(formData.get("durationClient"), 30),
    durationOperator: num(formData.get("durationOperator"), num(formData.get("durationClient"), 30)),
    color: opt(formData.get("color")),
    showInCassa: formData.get("showInCassa") === "on",
    showInApp: formData.get("showInApp") === "on",
    pointsEnabled: formData.get("pointsEnabled") === "on",
    active: formData.get("active") !== "off",
  };
  if (!data.name) return;
  if (id) await prisma.service.update({ where: { id }, data });
  else await prisma.service.create({ data });
  revalidatePath("/impostazioni/servizi");
  revalidatePath("/cassa");
  revalidatePath("/agenda");
  redirect("/impostazioni/servizi");
}

export async function toggleService(id: string) {
  await requireAdmin();
  const s = await prisma.service.findUniqueOrThrow({ where: { id } });
  await prisma.service.update({ where: { id }, data: { active: !s.active } });
  revalidatePath("/impostazioni/servizi");
}

export async function savePlan(id: string | null, formData: FormData) {
  await requireAdmin();
  const serviceIds = formData.getAll("serviceIds").map(String);
  const data = {
    name: str(formData.get("name")),
    price: num(formData.get("price")),
    value: formData.get("value") ? num(formData.get("value")) : null,
    durationDays: formData.get("durationDays") ? num(formData.get("durationDays")) : null,
    assignable: formData.get("assignable") !== "off",
  };
  if (!data.name) return;
  const plan = id ? await prisma.subscriptionPlan.update({ where: { id }, data }) : await prisma.subscriptionPlan.create({ data });
  await prisma.subscriptionPlanService.deleteMany({ where: { planId: plan.id } });
  if (serviceIds.length)
    await prisma.subscriptionPlanService.createMany({ data: serviceIds.map((serviceId) => ({ planId: plan.id, serviceId, quantity: num(formData.get(`qty_${serviceId}`), 1) })) });
  revalidatePath("/impostazioni/abbonamenti");
  redirect("/impostazioni/abbonamenti");
}

export async function saveVoucher(id: string | null, formData: FormData) {
  await requireAdmin();
  const data = {
    title: str(formData.get("title")),
    text: opt(formData.get("text")),
    buttonText: opt(formData.get("buttonText")),
    durationDays: formData.get("durationDays") ? num(formData.get("durationDays")) : null,
    validFrom: formData.get("validFrom") ? new Date(str(formData.get("validFrom"))) : null,
    validTo: formData.get("validTo") ? new Date(str(formData.get("validTo"))) : null,
    active: formData.get("active") !== "off",
  };
  if (!data.title) return;
  if (id) await prisma.voucher.update({ where: { id }, data });
  else await prisma.voucher.create({ data });
  revalidatePath("/impostazioni/abbonamenti");
  redirect("/impostazioni/abbonamenti");
}

export async function saveCrm(id: string | null, formData: FormData) {
  await requireAdmin();
  const provider = str(formData.get("provider")) as CrmProvider;
  const config: Record<string, string> = {};
  for (const k of ["url", "token", "tokenEnv", "listId", "apiKey", "sheetId", "secret", "portalId", "dc", "audienceId"]) {
    const v = str(formData.get(k));
    if (v) config[k] = v;
  }
  const data = {
    name: str(formData.get("name")) || provider,
    provider,
    active: formData.get("active") === "on",
    config,
    events: formData.getAll("events").map(String),
  };
  if (id) {
    const prev = await prisma.crmIntegration.findUnique({ where: { id } });
    const prevCfg = (prev?.config ?? {}) as Record<string, string>;
    // non sovrascrivere token con vuoto
    for (const k of ["token", "apiKey", "secret"]) if (!config[k] && prevCfg[k]) config[k] = prevCfg[k];
    await prisma.crmIntegration.update({ where: { id }, data });
  } else await prisma.crmIntegration.create({ data });
  revalidatePath("/impostazioni/integrazioni");
  redirect("/impostazioni/integrazioni");
}

export async function deleteCrm(id: string) {
  await requireAdmin();
  await prisma.crmIntegration.delete({ where: { id } });
  revalidatePath("/impostazioni/integrazioni");
}

export async function testCrm(id: string) {
  await requireAdmin();
  const { fireCrmEvent } = await import("@/lib/crm");
  const c = await prisma.client.findFirst({ where: { active: true }, orderBy: { updatedAt: "desc" } });
  if (c) await fireCrmEvent("client.updated", c.id);
  revalidatePath("/impostazioni/integrazioni");
}

export async function disconnectGoogle() {
  await requireAdmin();
  await prisma.googleCalendarConfig.upsert({
    where: { id: "default" },
    update: { active: false, accessToken: null, refreshToken: null, expiresAt: null, lastError: null },
    create: { id: "default", active: false },
  });
  revalidatePath("/impostazioni/integrazioni");
}

export async function saveGoogleCalendarId(formData: FormData) {
  await requireAdmin();
  await prisma.googleCalendarConfig.upsert({
    where: { id: "default" },
    update: { calendarId: str(formData.get("calendarId")) || "primary", inviteClients: formData.get("inviteClients") === "on" },
    create: { id: "default", calendarId: str(formData.get("calendarId")) || "primary", inviteClients: formData.get("inviteClients") === "on" },
  });
  revalidatePath("/impostazioni/integrazioni");
}

/** Svuota il calendario Google da tutti gli eventi creati dal gestionale (nessuna email inviata), poi scollega l'account. */
export async function purgeGoogleCalendar() {
  await requireAdmin();
  const { purgeGoogleEvents } = await import("@/lib/google-calendar");
  const r = await purgeGoogleEvents();
  if (r.error) {
    await prisma.googleCalendarConfig.update({ where: { id: "default" }, data: { lastError: `Pulizia calendario: ${r.error} (rimossi ${r.removed})` } });
    revalidatePath("/impostazioni/integrazioni");
    return;
  }
  if (r.remaining > 0) {
    revalidatePath("/impostazioni/integrazioni");
    redirect(`/impostazioni/integrazioni?purged=${r.removed}&resta=1`);
  }
  await disconnectGoogle();
  redirect(`/impostazioni/integrazioni?purged=${r.removed}`);
}

export async function syncAllToGoogle() {
  await requireAdmin();
  const { syncAppointmentToGoogle } = await import("@/lib/google-calendar");
  const appts = await prisma.appointment.findMany({
    where: { startAt: { gte: new Date() }, status: { notIn: ["ANNULLATO"] }, googleEventId: null },
    select: { id: true },
    take: 60, // a blocchi: il bottone si può ripremere finché non restano appuntamenti da sincronizzare
  });
  for (const a of appts) {
    await syncAppointmentToGoogle(a.id);
    await new Promise((r) => setTimeout(r, 150)); // quota Google per minuto
  }
  revalidatePath("/impostazioni/integrazioni");
}
