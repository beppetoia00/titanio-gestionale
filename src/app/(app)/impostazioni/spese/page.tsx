import { prisma } from "@/lib/db";
import { SimpleList } from "@/components/SimpleList";

export const dynamic = "force-dynamic";

export default async function SpeseImpostazioni() {
  const [areas, items] = await Promise.all([
    prisma.expenseArea.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { items: true } } } }),
    prisma.expenseItem.findMany({ orderBy: { name: "asc" }, include: { area: true, _count: { select: { expenses: true } } } }),
  ]);
  return (
    <div className="grid gap-5 md:grid-cols-2">
      <SimpleList title="Aree di spesa" hint="Es. Personale, Affitto e utenze, Prodotti, Marketing." entity="expenseArea" placeholder="Nuova area" items={areas.map((a) => ({ id: a.id, name: a.name, count: a._count.items }))} />
      <SimpleList
        title="Voci di spesa"
        hint="Ogni voce appartiene a un'area."
        entity="expenseItem"
        placeholder="Nuova voce"
        items={items.map((i) => ({ id: i.id, name: i.name, sub: i.area?.name, count: i._count.expenses }))}
        extra={
          <select name="areaId" className="input w-40 py-1.5 text-sm">
            <option value="">Area</option>
            {areas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        }
      />
    </div>
  );
}
