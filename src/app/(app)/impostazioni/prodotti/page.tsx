import { prisma } from "@/lib/db";
import { SimpleList } from "@/components/SimpleList";

export const dynamic = "force-dynamic";

export default async function ProdottiImpostazioni() {
  const [cats, sups] = await Promise.all([
    prisma.productCategory.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { products: true } } } }),
    prisma.supplier.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { products: true } } } }),
  ]);
  return (
    <div className="grid gap-5 md:grid-cols-2">
      <SimpleList title="Categorie prodotto" entity="productCategory" placeholder="Nuova categoria" items={cats.map((c) => ({ id: c.id, name: c.name, count: c._count.products }))} />
      <SimpleList
        title="Fornitori"
        entity="supplier"
        placeholder="Nuovo fornitore"
        items={sups.map((s) => ({ id: s.id, name: s.name, sub: [s.email, s.phone].filter(Boolean).join(" · "), count: s._count.products }))}
        extra={
          <>
            <input name="email" placeholder="Email" className="input w-40 py-1.5 text-sm" />
            <input name="phone" placeholder="Telefono" className="input w-32 py-1.5 text-sm" />
          </>
        }
      />
    </div>
  );
}
