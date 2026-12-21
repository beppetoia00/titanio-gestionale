import { requireSession } from "@/lib/auth";
import { Sidebar } from "@/components/Sidebar";
import { ClientSearch } from "@/components/ClientSearch";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await requireSession();
  return (
    <div className="flex min-h-screen">
      <Sidebar name={session.name} role={session.role} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-20 flex items-center justify-between gap-4 border-b border-sand/60 bg-cream/90 px-6 py-3 backdrop-blur">
          <ClientSearch />
          <a href="/clienti/nuovo" className="btn-gold">
            Nuovo cliente
          </a>
        </header>
        <main className="flex-1 p-6">{children}</main>
      </div>
    </div>
  );
}
