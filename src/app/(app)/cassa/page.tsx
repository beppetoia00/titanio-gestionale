import Link from "next/link";
import { startOfDay } from "date-fns";
import { prisma } from "@/lib/db";
import { requireSession } from "@/lib/auth";
import { Cassa } from "@/components/cassa/Cassa";
import { canEditSale } from "@/lib/actions/cassa";
import { redirect } from "next/navigation";
import { num } from "@/lib/money";

export const dynamic = "force-dynamic";

export default async function CassaPage({
  searchParams,
}: {
  searchParams: Promise<{ cliente?: string; appuntamento?: string; modifica?: string }>;
}) {
  const session = await requireSession();
  const { cliente: clienteParam, appuntamento, modifica } = await searchParams;
  // Modifica di un passaggio già chiuso: si riparte dal suo cliente, con righe e pagamenti precompilati
  const editSale = modifica
    ? await prisma.sale.findUnique({ where: { id: modifica }, include: { items: true, payments: true } })
    : null;
  if (modifica && !editSale) redirect("/cassa/storico");
  if (editSale && !(await canEditSale(session, editSale.payments, editSale.status))) redirect("/cassa/storico?errore=modifica");
  const cliente = editSale?.clientId ?? clienteParam;

  const [operators, services, products, inProgress, client, appointment, suspended] = await Promise.all([
    prisma.operator.findMany({ where: { active: true, showInCassa: true }, orderBy: { sortOrder: "asc" } }),
    prisma.service.findMany({ where: { active: true, showInCassa: true }, include: { category: true }, orderBy: [{ category: { name: "asc" } }, { name: "asc" }] }),
    prisma.product.findMany({ where: { active: true, showInCassa: true }, include: { category: true }, orderBy: { name: "asc" } }),
    prisma.appointment.findMany({
      where: { status: { in: ["IN_LAVORAZIONE", "CONFERMATO", "PRENOTATO"] }, startAt: { gte: startOfDay(new Date()) }, sale: null },
      include: { client: true, services: { orderBy: { sortOrder: "asc" } }, operator: true },
      orderBy: { startAt: "asc" },
    }),
    cliente ? prisma.client.findUnique({ where: { id: cliente }, include: { creditMovements: true, subscriptions: { where: { active: true }, include: { plan: { include: { services: true } } } } } }) : null,
    appuntamento ? prisma.appointment.findUnique({ where: { id: appuntamento }, include: { client: { include: { creditMovements: true, subscriptions: { where: { active: true }, include: { plan: { include: { services: true } } } } } }, services: true } }) : null,
    cliente ? prisma.sale.findMany({ where: { clientId: cliente, status: "SOSPESO" }, select: { suspended: true } }) : [],
  ]);

  // Servizi e prodotti con listino a 0 € (come in WeGest): proponi l'ultimo prezzo praticato in cassa
  const zeroS = services.filter((s) => Number(s.price) === 0).map((s) => s.id);
  const zeroP = products.filter((p) => Number(p.salePrice) === 0).map((p) => p.id);
  const [lastS, lastP] = await Promise.all([
    zeroS.length ? prisma.saleItem.findMany({ where: { serviceId: { in: zeroS }, price: { gt: 0 }, quantity: 1 }, orderBy: { sale: { date: "desc" } }, distinct: ["serviceId"], select: { serviceId: true, price: true } }) : [],
    zeroP.length ? prisma.saleItem.findMany({ where: { productId: { in: zeroP }, price: { gt: 0 }, quantity: 1 }, orderBy: { sale: { date: "desc" } }, distinct: ["productId"], select: { productId: true, price: true } }) : [],
  ]);
  const suggS = new Map(lastS.map((x) => [x.serviceId!, Number(x.price)]));
  const suggP = new Map(lastP.map((x) => [x.productId!, Number(x.price)]));

  const c = client ?? appointment?.client ?? null;
  const credit = c ? c.creditMovements.reduce((a, m) => a + num(m.amount), 0) : 0;
  const susp = suspended.reduce((a, s) => a + num(s.suspended), 0);

  const editBlock = editSale
    ? {
        saleId: editSale.id,
        number: editSale.number,
        lines: editSale.items.map((i) => ({
          type: i.type,
          refId: i.serviceId ?? i.productId ?? null,
          name: i.name,
          operatorId: i.operatorId,
          quantity: i.quantity,
          listPrice: num(i.listPrice),
          discountPct: num(i.discountPct),
          price: num(i.price),
          proposal: i.proposal,
        })),
        payments: editSale.payments.map((p) => ({ method: p.method, amount: num(p.amount) })),
        discount: num(editSale.discount),
        documentType: editSale.documentType,
        notes: editSale.notes ?? "",
      }
    : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-4xl">Cassa</h1>
        <div className="flex flex-wrap gap-2">
          <Link href="/cassa/storico" className="btn-outline">
            Documenti emessi
          </Link>
          {session.role === "ADMIN" && (
            <Link href="/cassa/corrispettivi" className="btn-outline">
              Corrispettivi giornalieri
            </Link>
          )}
        </div>
      </div>
      <Cassa
        role={session.role}
        operators={operators.map((o) => ({ id: o.id, name: o.name }))}
        services={services.map((s) => ({ id: s.id, name: s.name, price: Number(s.price) || suggS.get(s.id) || 0, category: s.category?.name ?? "Altro", points: s.pointsEnabled }))}
        products={products.map((p) => ({ id: p.id, name: p.name, price: Number(p.salePrice) || suggP.get(p.id) || 0, category: p.category?.name ?? "Prodotti", stock: p.stock, barcode: p.barcode }))}
        inProgress={inProgress.map((a) => ({
          id: a.id,
          clientId: a.clientId,
          clientName: a.client ? `${a.client.lastName} ${a.client.firstName}` : a.clientName ?? "",
          operatorId: a.operatorId,
          time: a.startAt.toISOString(),
          status: a.status,
          services: a.services.map((s) => ({ id: s.serviceId, name: s.name, price: s.price ? Number(s.price) : 0 })),
        }))}
        initial={
          c
            ? {
                clientId: c.id,
                clientName: `${c.lastName} ${c.firstName}`,
                credit,
                suspended: susp,
                subscriptions: c.subscriptions.map((s) => ({ id: s.id, name: s.plan.name, serviceIds: s.plan.services.map((x) => x.serviceId) })),
                appointmentId: appointment?.id ?? null,
                appointmentTime: appointment?.startAt.toISOString() ?? null,
                operatorId: appointment?.operatorId ?? null,
                services: appointment?.services.map((s) => ({ id: s.serviceId, name: s.name, price: s.price ? Number(s.price) : 0 })) ?? [],
                showNote: c.showNoteInCassa ? c.notes : null,
                edit: editBlock,
              }
            : editSale
              ? { clientId: "", clientName: "Occasionale", credit: 0, suspended: 0, subscriptions: [], appointmentId: null, operatorId: null, services: [], showNote: null, edit: editBlock }
              : null
        }
      />
    </div>
  );
}
