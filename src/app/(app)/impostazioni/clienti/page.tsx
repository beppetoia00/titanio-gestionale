import { prisma } from "@/lib/db";
import { SimpleList } from "@/components/SimpleList";

export const dynamic = "force-dynamic";

export default async function ClientiImpostazioni() {
  const [sources, tags, prof] = await Promise.all([
    prisma.acquisitionSource.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { clients: true } } } }),
    prisma.tag.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { clients: true } } } }),
    prisma.profession.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { clients: true } } } }),
  ]);
  return (
    <div className="grid gap-5 md:grid-cols-3">
      <SimpleList title="Fonti di acquisizione" hint="Come il cliente ha conosciuto il salone." entity="acquisitionSource" placeholder="Nuova fonte" items={sources.map((c) => ({ id: c.id, name: c.name, count: c._count.clients }))} />
      <SimpleList title="Etichette clienti" hint="Per segmentare le campagne WhatsApp." entity="tag" placeholder="Nuova etichetta" withColor items={tags.map((c) => ({ id: c.id, name: c.name, color: c.color, count: c._count.clients }))} />
      <div className="card p-5">
        <h3 className="text-xl">Professioni</h3>
        <ul className="mt-3 space-y-1 text-sm">
          {prof.map((p) => (
            <li key={p.id} className="flex justify-between rounded-lg px-2 py-1">
              {p.name}
              <span className="text-xs text-grey">{p._count.clients}</span>
            </li>
          ))}
          {prof.length === 0 && <li className="text-grey">Nessuna professione (vengono importate da WeGest).</li>}
        </ul>
      </div>
    </div>
  );
}
