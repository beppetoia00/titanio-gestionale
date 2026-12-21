"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireSession, requireAdmin } from "@/lib/auth";
import type { StockMovementType } from "@/generated/prisma/client";

const n = (v: FormDataEntryValue | null, d = 0) => {
  const x = Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(x) ? x : d;
};
const s = (v: FormDataEntryValue | null) => (String(v ?? "").trim() ? String(v).trim() : null);

export async function saveProduct(id: string | null, formData: FormData) {
  await requireSession();
  const data = {
    name: String(formData.get("name") ?? "").trim(),
    barcode: s(formData.get("barcode")),
    sku: s(formData.get("sku")),
    brand: s(formData.get("brand")),
    unit: s(formData.get("unit")),
    categoryId: s(formData.get("categoryId")),
    supplierId: s(formData.get("supplierId")),
    purchasePrice: n(formData.get("purchasePrice")),
    salePrice: n(formData.get("salePrice")),
    vat: n(formData.get("vat"), 22),
    minStock: n(formData.get("minStock")),
    showInCassa: formData.get("showInCassa") === "true",
    active: formData.get("active") !== "false",
  };
  if (!data.name) redirect("/prodotti?error=Nome%20obbligatorio");
  if (id) {
    await prisma.product.update({ where: { id }, data });
  } else {
    const stock = n(formData.get("stock"));
    const p = await prisma.product.create({ data: { ...data, stock } });
    if (stock) await prisma.stockMovement.create({ data: { productId: p.id, type: "CARICO", quantity: stock, description: "Giacenza iniziale" } });
  }
  revalidatePath("/prodotti");
  redirect("/prodotti");
}

/** Elimina definitivamente un prodotto dal listino: via i movimenti di magazzino; le vendite passate restano in storico con il nome del prodotto. */
export async function deleteProduct(id: string) {
  await requireAdmin();
  await prisma.$transaction([
    prisma.saleItem.updateMany({ where: { productId: id }, data: { productId: null } }),
    prisma.stockMovement.deleteMany({ where: { productId: id } }),
    prisma.product.delete({ where: { id } }),
  ]);
  revalidatePath("/prodotti");
  redirect("/prodotti?eliminato=1");
}

export async function moveStock(productId: string, formData: FormData) {
  await requireSession();
  const type = String(formData.get("type") ?? "CARICO") as StockMovementType;
  let qty = Math.abs(Math.round(n(formData.get("quantity"))));
  if (!qty) return;
  const description = s(formData.get("description"));
  if (type === "INVENTARIO") {
    const p = await prisma.product.findUniqueOrThrow({ where: { id: productId } });
    qty = qty - p.stock; // nuova giacenza assoluta
  } else if (type === "SCARICO") qty = -qty;
  await prisma.$transaction([
    prisma.stockMovement.create({ data: { productId, type, quantity: qty, description } }),
    prisma.product.update({ where: { id: productId }, data: { stock: { increment: qty } } }),
  ]);
  revalidatePath("/prodotti");
}

export async function saveSimple(entity: "productCategory" | "supplier" | "serviceCategory" | "acquisitionSource" | "tag" | "expenseItem" | "expenseArea" | "department", id: string | null, formData: FormData) {
  await requireAdmin();
  const name = String(formData.get("name") ?? "").trim();
  if (!name) return;
  const extra: Record<string, string | null> = {};
  for (const k of ["color", "email", "phone", "departmentId", "areaId"]) if (formData.has(k)) extra[k] = s(formData.get(k));
  const data = { name, ...extra };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const model = (prisma as any)[entity] as { update: (a: unknown) => Promise<unknown>; create: (a: unknown) => Promise<unknown> };
  if (id) await model.update({ where: { id }, data });
  else await model.create({ data });
  revalidatePath("/impostazioni");
  revalidatePath("/prodotti");
  revalidatePath("/spese");
}

export async function deleteSimple(entity: "productCategory" | "supplier" | "serviceCategory" | "acquisitionSource" | "tag" | "expenseItem" | "expenseArea" | "department", id: string) {
  await requireAdmin();
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await ((prisma as any)[entity] as { delete: (a: unknown) => Promise<unknown> }).delete({ where: { id } });
  } catch {
    /* in uso: ignora */
  }
  revalidatePath("/impostazioni");
}
