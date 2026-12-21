import Link from "next/link";
import { format } from "date-fns";
import { prisma } from "@/lib/db";
import { requireSession } from "@/lib/auth";
import { eur } from "@/lib/money";

export const dynamic = "force-dynamic";

export default async function Movimenti() {
  await requireSession();
  const movs = await prisma.stockMovement.findMany({ include: { product: true }, orderBy: { createdAt: "desc" }, take: 300 });
  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="text-4xl">Movimenti magazzino</h1>
        <Link href="/prodotti" className="btn-outline">
          Torna ai prodotti
        </Link>
      </div>
      <div className="card overflow-hidden">
        <table className="table">
          <thead>
            <tr>
              <th>Data</th>
              <th>Prodotto</th>
              <th>Tipo</th>
              <th className="text-right">Quantità</th>
              <th className="text-right">Valore</th>
              <th>Descrizione</th>
            </tr>
          </thead>
          <tbody>
            {movs.map((m) => (
              <tr key={m.id}>
                <td className="whitespace-nowrap">{format(m.createdAt, "d/MM/yyyy HH:mm")}</td>
                <td className="font-medium">{m.product.name}</td>
                <td className="capitalize">{m.type.toLowerCase()}</td>
                <td className={`text-right ${m.quantity < 0 ? "text-danger" : "text-ok"}`}>
                  {m.quantity > 0 ? "+" : ""}
                  {m.quantity}
                </td>
                <td className="text-right">{m.value ? eur(m.value) : "—"}</td>
                <td className="text-grey">{m.description}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
