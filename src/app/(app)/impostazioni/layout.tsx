import { requireAdmin } from "@/lib/auth";
import { SubNav } from "@/components/SubNav";

export default async function ImpostazioniLayout({ children }: { children: React.ReactNode }) {
  await requireAdmin();
  const tabs = [
    { href: "/impostazioni", label: "Salone e orari" },
    { href: "/impostazioni/operatori", label: "Operatori e accessi" },
    { href: "/impostazioni/servizi", label: "Servizi" },
    { href: "/impostazioni/prodotti", label: "Categorie e fornitori" },
    { href: "/impostazioni/clienti", label: "Fonti ed etichette" },
    { href: "/impostazioni/abbonamenti", label: "Abbonamenti e voucher" },
    { href: "/impostazioni/spese", label: "Voci di spesa" },
    { href: "/impostazioni/integrazioni", label: "Integrazioni" },
    { href: "/impostazioni/migrazione", label: "Migrazione dati" },
  ];
  return (
    <div className="space-y-5">
      <h1 className="text-4xl">Impostazioni</h1>
      <SubNav tabs={tabs} />
      {children}
    </div>
  );
}
