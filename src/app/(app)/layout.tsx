import { Plus } from "lucide-react";
import { requireSession } from "@/lib/auth";
import { Sidebar } from "@/components/Sidebar";
import { MobileNav } from "@/components/MobileNav";
import { ClientSearch } from "@/components/ClientSearch";
import { unreadCount } from "@/lib/messaging/chat";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await requireSession();
  const unread = await unreadCount().catch(() => 0);
  return (
    <div className="flex min-h-dvh">
      <Sidebar name={session.name} role={session.role} unread={unread} className="sticky top-0 hidden h-dvh lg:flex" />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-20 flex items-center gap-2 border-b border-sand/60 bg-cream/90 px-3 py-2 backdrop-blur sm:gap-4 sm:px-6 sm:py-3">
          <MobileNav name={session.name} role={session.role} unread={unread} />
          <div className="min-w-0 flex-1">
            <ClientSearch />
          </div>
          <a href="/clienti/nuovo" className="btn-gold shrink-0 px-3 sm:px-5" title="Nuovo cliente">
            <Plus size={18} className="sm:hidden" />
            <span className="hidden sm:inline">Nuovo cliente</span>
          </a>
        </header>
        <main className="min-w-0 flex-1 p-3 sm:p-4 lg:p-6">{children}</main>
      </div>
    </div>
  );
}
