import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireSession } from "@/lib/auth";
import { contactsVisibleTo } from "@/lib/money";
import { updateClient } from "@/lib/actions/clienti";
import { ClientForm } from "@/components/ClientForm";

export const dynamic = "force-dynamic";

export default async function ModificaCliente({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const session = await requireSession();
  const { id } = await params;
  const { error } = await searchParams;
  const [client, operators, sources] = await Promise.all([
    prisma.client.findUnique({ where: { id } }),
    prisma.operator.findMany({ where: { active: true }, orderBy: { sortOrder: "asc" } }),
    prisma.acquisitionSource.findMany({ orderBy: { name: "asc" } }),
  ]);
  if (!client) notFound();
  const action = updateClient.bind(null, id);
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <h1 className="text-4xl capitalize">
        Modifica: {client.lastName} {client.firstName}
      </h1>
      <ClientForm action={action} client={client} operators={operators} sources={sources} error={error} submitLabel="Aggiorna profilo" canEditContacts={contactsVisibleTo(session)} isAdmin={session.role === "ADMIN"} />
    </div>
  );
}
