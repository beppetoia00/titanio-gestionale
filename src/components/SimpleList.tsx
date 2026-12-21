import { saveSimple, deleteSimple } from "@/lib/actions/prodotti";

type Entity = Parameters<typeof saveSimple>[0];

export function SimpleList({
  title,
  entity,
  items,
  placeholder,
  withColor,
  extra,
  hint,
}: {
  title: string;
  entity: Entity;
  items: { id: string; name: string; color?: string | null; sub?: string | null; count?: number }[];
  placeholder: string;
  withColor?: boolean;
  extra?: React.ReactNode;
  hint?: string;
}) {
  return (
    <div className="card p-5">
      <h3 className="text-xl">{title}</h3>
      {hint && <p className="mb-2 text-xs text-grey">{hint}</p>}
      <ul className="mt-3 space-y-1 text-sm">
        {items.map((i) => (
          <li key={i.id} className="flex items-center justify-between rounded-lg px-2 py-1 hover:bg-ivory">
            <span>
              {withColor && <span className="mr-2 inline-block h-2.5 w-2.5 rounded-full" style={{ background: i.color ?? "#D9CFBF" }} />}
              {i.name}
              {i.sub && <span className="ml-2 text-xs text-grey">{i.sub}</span>}
            </span>
            <span className="flex items-center gap-2">
              {i.count !== undefined && <span className="text-xs text-grey">{i.count}</span>}
              <form action={deleteSimple.bind(null, entity, i.id)}>
                <button className="text-xs text-grey hover:text-danger" title="Elimina">
                  ×
                </button>
              </form>
            </span>
          </li>
        ))}
        {items.length === 0 && <li className="text-grey">Nessun elemento.</li>}
      </ul>
      <form action={saveSimple.bind(null, entity, null)} className="mt-3 flex flex-wrap gap-2">
        <input name="name" placeholder={placeholder} required className="input flex-1 py-1.5 text-sm" />
        {withColor && <input type="color" name="color" defaultValue="#D9CFBF" className="input h-9 w-14 p-1" />}
        {extra}
        <button className="btn-outline py-1.5 text-xs">Aggiungi</button>
      </form>
    </div>
  );
}
