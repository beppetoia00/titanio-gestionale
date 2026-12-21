"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";

export async function saveExpense(id: string | null, formData: FormData) {
  await requireAdmin();
  const amount = Number(String(formData.get("amount") ?? "0").replace(",", "."));
  const date = String(formData.get("date") ?? "");
  if (!amount || !date) redirect("/spese?error=Importo%20e%20data%20obbligatori");
  const data = {
    itemId: String(formData.get("itemId") ?? "") || null,
    description: String(formData.get("description") ?? "") || null,
    amount,
    method: String(formData.get("method") ?? "") || null,
    paid: formData.get("paid") !== "false",
    date: new Date(date),
    dueDate: formData.get("dueDate") ? new Date(String(formData.get("dueDate"))) : null,
    visibleToStaff: formData.get("visibleToStaff") === "true",
  };
  const repeat = Number(formData.get("repeat") ?? 0);
  if (id) await prisma.expense.update({ where: { id }, data });
  else {
    await prisma.expense.create({ data });
    for (let i = 1; i <= repeat; i++) {
      const d = new Date(data.date);
      d.setMonth(d.getMonth() + i);
      await prisma.expense.create({ data: { ...data, date: d, paid: false, dueDate: d, description: `${data.description ?? ""} (rata ${i + 1})`.trim() } });
    }
  }
  revalidatePath("/spese");
  redirect("/spese");
}

export async function toggleExpensePaid(id: string) {
  await requireAdmin();
  const e = await prisma.expense.findUniqueOrThrow({ where: { id } });
  await prisma.expense.update({ where: { id }, data: { paid: !e.paid } });
  revalidatePath("/spese");
}

export async function deleteExpense(id: string) {
  await requireAdmin();
  await prisma.expense.delete({ where: { id } });
  revalidatePath("/spese");
}
