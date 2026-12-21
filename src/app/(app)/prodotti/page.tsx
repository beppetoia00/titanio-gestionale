import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireSession } from "@/lib/auth";
import { eur, num } from "@/lib/money";
import { saveProduct, moveStock, deleteProduct } from "@/lib/actions/prodotti";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { Field } from "@/components/ClientForm";

export const dynamic = "force-dynamic";

export default async function ProdottiPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; cat?: string; forn?: string; edit?: string; nuovo?: string; sotto?: string; error?: string; eliminato?: string }>;
}) {
  const session = await requireSession();
  const sp = await searchParams;
  const q = sp.q?.trim() ?? "";
  const [products, categories, suppliers, editing] = await Promise.all([
    prisma.product.findMany({
      where: {
        active: true,
        ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { barcode: { contains: q } }, { sku: { contains: q, mode: "insensitive" } }] } : {}),
        ...(sp.cat ? { categoryId: sp.cat } : {}),
        ...(sp.forn ? { supplierId: sp.forn } : {}),
      },
      include: { category: true, supplier: true },
      orderBy: { name: "asc" },
    }),
    prisma.productCategory.findMany({ orderBy: { name: "asc" } }),
    prisma.supplier.findMany({ orderBy: { name: "asc" } }),
    sp.edit ? prisma.product.findUnique({ where: { id: sp.edit } }) : null,
  ]);
  const list = sp.sotto ? products.filter((p) => p.stock <= p.minStock) : products;
  const valore = products.reduce((a, p) => a + p.stock * num(p.purchasePrice), 0);
  const sottoscorta = products.filter((p) => p.stock <= p.minStock && p.minStock > 0).length;
  const showForm = !!sp.nuovo || !!editing;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-4xl">
            Prodotti <span className="text-lg text-grey">({products.length})</span>
          </h1>
          {session.role === "ADMIN" && (
            <p className="text-sm text-grey">
              Valore magazzino (costo) {eur(valore)} · {sottoscorta} sottoscorta
            </p>
          )}
        </div>
        <div className="flex gap-2">
          <Link href="/prodotti/movimenti" className="btn-outline">
            Movimenti magazzino
          </Link>
          <Link href="/prodotti?nuovo=1" className="btn-primary">
            Aggiungi prodotto
          </Link>
        </div>
      </div>

      {showForm && (
        <form action={saveProduct.bind(null, editing?.id ?? null)} className="card space-y-4 p-5">
          <h2 className="text-xl">{editing ? `Modifica: ${editing.name}` : "Nuovo prodotto"}</h2>
          {sp.error && <p className="text-sm text-danger">{sp.error}</p>}
          <div className="grid gap-4 md:grid-cols-4">
            <div className="md:col-span-2">
              <Field label="Nome prodotto *">
                <input name="name" required defaultValue={editing?.name} className="input" />
              </Field>
            </div>
            <Field label="Codice a barre">
              <input name="barcode" defaultValue={editing?.barcode ?? ""} className="input" />
            </Field>
            <Field label="SKU / codice fornitore">
              <input name="sku" defaultValue={editing?.sku ?? ""} className="input" />
            </Field>
            <Field label="Categoria">
              <select name="categoryId" defaultValue={editing?.categoryId ?? ""} className="input">
                <option value="">—</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Fornitore">
              <select name="supplierId" defaultValue={editing?.supplierId ?? ""} className="input">
                <option value="">—</option>
                {suppliers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Marchio">
              <input name="brand" defaultValue={editing?.brand ?? ""} className="input" />
            </Field>
            <Field label="Unità (es. 250 ml)">
              <input name="unit" defaultValue={editing?.unit ?? ""} className="input" />
            </Field>
            <Field label="Prezzo vendita (iva incl.)">
              <input name="salePrice" defaultValue={editing ? num(editing.salePrice) : ""} className="input" />
            </Field>
            <Field label="Prezzo acquisto (iva escl.)">
              <input name="purchasePrice" defaultValue={editing ? num(editing.purchasePrice) : ""} className="input" />
            </Field>
            <Field label="IVA %">
              <input name="vat" defaultValue={editing?.vat ?? 22} className="input" />
            </Field>
            <Field label="Sottoscorta (min.)">
              <input name="minStock" defaultValue={editing?.minStock ?? 0} className="input" />
            </Field>
            {!editing && (
              <Field label="Giacenza iniziale">
                <input name="stock" defaultValue={0} className="input" />
              </Field>
            )}
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="showInCassa" value="true" defaultChecked={editing ? editing.showInCassa : true} /> Mostra in cassa
          </label>
          <div className="flex justify-end gap-2">
            <Link href="/prodotti" className="btn-ghost">
              Annulla
            </Link>
            <button className="btn-primary">{editing ? "Aggiorna prodotto" : "Aggiungi prodotto"}</button>
          </div>
        </form>
      )}
      {editing && session.role === "ADMIN" && (
        <form action={deleteProduct.bind(null, editing.id)} className="card flex flex-wrap items-center justify-between gap-3 border-danger/30 p-4">
          <div>
            <p className="font-medium text-danger">Elimina prodotto</p>
            <p className="text-xs text-grey">Lo toglie definitivamente dal listino e dal magazzino. Le vendite già registrate restano nello storico.</p>
          </div>
          <ConfirmButton message={`Eliminare definitivamente "${editing.name}" dal listino? L'operazione non si può annullare.`} className="btn-outline border-danger text-danger hover:bg-danger/10">
            Elimina prodotto
          </ConfirmButton>
        </form>
      )}

      <form className="card flex flex-wrap gap-3 p-4">
        <input name="q" defaultValue={q} placeholder="Cerca prodotto, barcode o SKU" className="input flex-1" />
        <select name="cat" defaultValue={sp.cat ?? ""} className="input w-48">
          <option value="">Tutte le categorie</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select name="forn" defaultValue={sp.forn ?? ""} className="input w-48">
          <option value="">Tutti i fornitori</option>
          {suppliers.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="sotto" value="1" defaultChecked={!!sp.sotto} /> Solo sottoscorta
        </label>
        <button className="btn-primary">Filtra</button>
      </form>

      <div className="card overflow-hidden">
      {sp.eliminato && <p className="rounded-md bg-ok/10 px-3 py-2 text-sm text-ok">Prodotto eliminato dal listino.</p>}
        <table className="table">
          <thead>
            <tr>
              <th>Prodotto</th>
              <th>Categoria</th>
              <th>Fornitore</th>
              <th className="text-right">Prezzo</th>
              {session.role === "ADMIN" && <th className="text-right">Costo</th>}
              <th className="text-right">Giacenza</th>
              <th>Movimenta</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {list.map((p) => (
              <tr key={p.id}>
                <td>
                  <p className="font-medium">{p.name}</p>
                  <p className="text-xs text-grey">{[p.brand, p.unit, p.barcode].filter(Boolean).join(" · ")}</p>
                </td>
                <td>{p.category?.name ?? "—"}</td>
                <td>{p.supplier?.name ?? "—"}</td>
                <td className="text-right">{eur(p.salePrice)}</td>
                {session.role === "ADMIN" && <td className="text-right text-grey">{eur(p.purchasePrice)}</td>}
                <td className="text-right">
                  <span className={`badge ${p.stock <= 0 ? "bg-danger/10 text-danger" : p.stock <= p.minStock && p.minStock > 0 ? "bg-warn/15 text-warn" : "bg-ivory text-stone"}`}>{p.stock}</span>
                </td>
                <td>
                  <form action={moveStock.bind(null, p.id)} className="flex items-center gap-1">
                    <select name="type" className="input w-28 py-1 text-xs">
                      <option value="CARICO">Carico</option>
                      <option value="SCARICO">Scarico</option>
                      <option value="INVENTARIO">Inventario</option>
                    </select>
                    <input name="quantity" placeholder="q.tà" className="input w-16 py-1 text-xs" />
                    <button className="btn-outline py-1 text-xs">OK</button>
                  </form>
                </td>
                <td className="text-right">
                  <div className="flex items-center justify-end gap-3">
                    <Link href={`/prodotti?edit=${p.id}`} className="text-xs text-gold-dark hover:underline">
                      Modifica
                    </Link>
                    {session.role === "ADMIN" && (
                      <form action={deleteProduct.bind(null, p.id)}>
                        <ConfirmButton message={`Eliminare definitivamente "${p.name}" dal listino?`} className="text-xs text-danger hover:underline">
                          Elimina
                        </ConfirmButton>
                      </form>
                    )}
                  </div>
                </td>
              </tr>
            ))}
            {list.length === 0 && (
              <tr>
                <td colSpan={8} className="py-12 text-center text-grey">
                  Nessun prodotto.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
