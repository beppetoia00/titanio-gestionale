import { requireAdmin } from "@/lib/auth";
import { counts } from "@/lib/import/wegest";
import { prisma } from "@/lib/db";
import { MigrationUploader } from "@/components/MigrationUploader";

export const dynamic = "force-dynamic";

export default async function MigrazionePage() {
  await requireAdmin();
  const c = await counts(prisma);
  return (
    <div className="space-y-5">
      <div className="card p-5">
        <h2 className="text-2xl">Importa i dati da WeGest</h2>
        <p className="mt-1 text-sm text-grey">
          Carica il pacchetto <code>titanio-dati-wegest.json.gz</code>: il caricamento avviene direttamente dal tuo browser al database del
          gestionale, a blocchi. Può essere ripetuto senza creare doppioni.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-4">
          {[
            ["Clienti", c.clienti],
            ["Vendite", c.vendite],
            ["Appuntamenti", c.appuntamenti],
            ["Prodotti", c.prodotti],
          ].map(([l, v]) => (
            <div key={String(l)} className="kpi rounded-xl bg-cream px-4 py-3">
              <p className="kpi-label">{l} nel gestionale</p>
              <p className="kpi-value">{v}</p>
            </div>
          ))}
        </div>
      </div>
      <MigrationUploader />
    </div>
  );
}
