import { prisma } from "@/lib/db";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/actions/clienti";
import { ClientForm } from "@/components/ClientForm";

export const dynamic = "force-dynamic";

export default async function NuovoCliente({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const isAdmin = (await requireSession()).role === "ADMIN";
  const { error } = await searchParams;
  const [operators, sources] = await Promise.all([
    prisma.operator.findMany({ where: { active: true }, orderBy: { sortOrder: "asc" } }),
    prisma.acquisitionSource.findMany({ orderBy: { name: "asc" } }),
  ]);
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <h1 className="text-4xl">Nuovo cliente</h1>
      <ClientForm action={createClient} operators={operators} sources={sources} error={error} submitLabel="Salva cliente" isAdmin={isAdmin} />
    </div>
  );
}
