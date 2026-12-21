import { requireSession } from "@/lib/auth";
import { SubNav } from "@/components/SubNav";

export default async function MarketingLayout({ children }: { children: React.ReactNode }) {
  const session = await requireSession();
  const tabs = [
    { href: "/marketing", label: "Automazioni" },
    { href: "/marketing/modelli", label: "Modelli messaggi" },
    ...(session.role === "ADMIN" ? [{ href: "/marketing/campagne", label: "Campagne" }] : []),
    { href: "/marketing/lead", label: "Lead e contatti" },
  ];
  return (
    <div className="space-y-5">
      <h1 className="text-4xl">Marketing</h1>
      <SubNav tabs={tabs} />
      {children}
    </div>
  );
}
