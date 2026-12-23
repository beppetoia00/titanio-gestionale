"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireSession } from "@/lib/auth";
import { contactsVisibleTo } from "@/lib/money";
import { fireCrmEvent } from "@/lib/crm";
import { enqueueAutomation } from "@/lib/messaging/automations";

const schema = z.object({
  firstName: z.string().trim().min(1, "Nome obbligatorio"),
  lastName: z.string().trim().min(1, "Cognome obbligatorio"),
  gender: z.enum(["F", "M", "ALTRO"]).optional().or(z.literal("")),
  birthDate: z.string().optional(),
  mobile: z.string().trim().optional(),
  phone: z.string().trim().optional(),
  email: z.string().trim().email().optional().or(z.literal("")),
  address: z.string().optional(),
  city: z.string().optional(),
  province: z.string().optional(),
  cap: z.string().optional(),
  fidelityCard: z.string().optional(),
  notes: z.string().optional(),
  showNoteInCassa: z.coerce.boolean().optional(),
  blacklist: z.coerce.boolean().optional(),
  sourceId: z.string().optional(),
  preferredOperatorId: z.string().optional(),
  privacyAccepted: z.coerce.boolean().optional(),
  privacyMarketing: z.coerce.boolean().optional(),
  privacyProfiling: z.coerce.boolean().optional(),
  privacyHealth: z.coerce.boolean().optional(),
  whatsappOptIn: z.coerce.boolean().optional(),
  companyName: z.string().optional(),
  vat: z.string().optional(),
  fiscalCode: z.string().optional(),
  pec: z.string().optional(),
  sdiCode: z.string().optional(),
});

const nil = (v?: string) => (v && v.trim() !== "" ? v.trim() : null);

function toData(d: z.infer<typeof schema>) {
  return {
    firstName: d.firstName,
    lastName: d.lastName,
    gender: d.gender ? d.gender : null,
    birthDate: d.birthDate ? new Date(d.birthDate) : null,
    mobile: nil(d.mobile)?.replace(/\s+/g, "") ?? null,
    phone: nil(d.phone),
    email: nil(d.email)?.toLowerCase() ?? null,
    address: nil(d.address),
    city: nil(d.city),
    province: nil(d.province),
    cap: nil(d.cap),
    fidelityCard: nil(d.fidelityCard),
    notes: nil(d.notes),
    showNoteInCassa: !!d.showNoteInCassa,
    sourceId: nil(d.sourceId),
    preferredOperatorId: nil(d.preferredOperatorId),
    privacyAccepted: !!d.privacyAccepted,
    privacyMarketing: !!d.privacyMarketing,
    privacyProfiling: !!d.privacyProfiling,
    privacyHealth: !!d.privacyHealth,
    whatsappOptIn: d.whatsappOptIn !== false,
    companyName: nil(d.companyName),
    vat: nil(d.vat),
    fiscalCode: nil(d.fiscalCode),
    pec: nil(d.pec),
    sdiCode: nil(d.sdiCode),
  };
}

export async function createClient(formData: FormData) {
  await requireSession();
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) redirect(`/clienti/nuovo?error=${encodeURIComponent(parsed.error.issues[0].message)}`);
  const data = toData(parsed.data);
  const client = await prisma.client.create({
    data: { ...data, blacklist: !!parsed.data.blacklist, privacyDate: data.privacyAccepted ? new Date() : null },
  });
  await fireCrmEvent("client.created", client.id);
  await enqueueAutomation("BENVENUTO", { clientId: client.id });
  revalidatePath("/clienti");
  redirect(`/clienti/${client.id}`);
}

export async function updateClient(id: string, formData: FormData) {
  const s = await requireSession();
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) redirect(`/clienti/${id}/modifica?error=${encodeURIComponent(parsed.error.issues[0].message)}`);
  const prev = await prisma.client.findUniqueOrThrow({ where: { id } });
  const data = toData(parsed.data);
  // Lo staff non vede né modifica i recapiti: restano quelli già salvati
  if (!contactsVisibleTo(s)) {
    data.mobile = prev.mobile;
    data.phone = prev.phone;
  }
  await prisma.client.update({
    where: { id },
    data: {
      ...data,
      // la blacklist la gestisce solo l'amministratore
      blacklist: !!parsed.data.blacklist,
      privacyDate: data.privacyAccepted ? (prev.privacyDate ?? new Date()) : null,
    },
  });
  await fireCrmEvent("client.updated", id);
  revalidatePath(`/clienti/${id}`);
  redirect(`/clienti/${id}`);
}

export async function deleteClient(id: string) {
  const s = await requireSession();
  if (s.role !== "ADMIN") redirect(`/clienti/${id}?denied=1`);
  await prisma.client.update({ where: { id }, data: { active: false, deletedAt: new Date() } });
  revalidatePath("/clienti");
  redirect("/clienti");
}

export async function addTechnicalNote(clientId: string, formData: FormData) {
  const s = await requireSession();
  const text = String(formData.get("text") ?? "").trim();
  if (!text) return;
  const typeId = String(formData.get("typeId") ?? "") || null;
  await prisma.technicalNote.create({
    data: { clientId, text, typeId, operatorId: s.operatorId },
  });
  revalidatePath(`/clienti/${clientId}`);
}

export async function updateTechnicalNote(id: string, formData: FormData) {
  await requireSession();
  const text = String(formData.get("text") ?? "").trim();
  const n = await prisma.technicalNote.findUnique({ where: { id } });
  if (!n) return;
  if (text) await prisma.technicalNote.update({ where: { id }, data: { text } });
  revalidatePath(`/clienti/${n.clientId}`);
  redirect(`/clienti/${n.clientId}?tab=note`);
}

export async function deleteTechnicalNote(id: string) {
  await requireSession();
  const n = await prisma.technicalNote.findUnique({ where: { id } });
  if (!n) return;
  await prisma.technicalNote.delete({ where: { id } });
  revalidatePath(`/clienti/${n.clientId}`);
}

export async function movePoints(clientId: string, formData: FormData) {
  await requireSession();
  const points = Number(formData.get("points") ?? 0);
  if (!points) return;
  const note = String(formData.get("note") ?? "") || null;
  await prisma.$transaction([
    prisma.pointsMovement.create({ data: { clientId, points, note } }),
    prisma.client.update({ where: { id: clientId }, data: { points: { increment: points } } }),
  ]);
  revalidatePath(`/clienti/${clientId}`);
}

export async function moveCredit(clientId: string, formData: FormData) {
  await requireSession();
  const amount = Number(String(formData.get("amount") ?? "0").replace(",", "."));
  if (!amount) return;
  const kind = String(formData.get("kind") ?? "prepagato");
  const note = String(formData.get("note") ?? "") || null;
  await prisma.creditMovement.create({ data: { clientId, amount, kind, note } });
  revalidatePath(`/clienti/${clientId}`);
}

/** Interruttore rapido blacklist dalla scheda cliente (admin e staff). */
export async function toggleBlacklist(id: string) {
  await requireSession();
  const c = await prisma.client.findUniqueOrThrow({ where: { id }, select: { blacklist: true } });
  await prisma.client.update({ where: { id }, data: { blacklist: !c.blacklist } });
  revalidatePath(`/clienti/${id}`);
  revalidatePath("/agenda");
}
