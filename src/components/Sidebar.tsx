"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { ClientSearch } from "@/components/ClientSearch";
import {
  LayoutDashboard,
  Users,
  Receipt,
  Megaphone,
  BarChart3,
  CalendarDays,
  Wallet,
  Package,
  Settings,
  LogOut,
  MessageCircle,
  Plus,
} from "lucide-react";

const items = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/agenda", label: "Agenda", icon: CalendarDays },
  { href: "/clienti", label: "Clienti", icon: Users },
  { href: "/cassa", label: "Cassa", icon: Receipt },
  { href: "/prodotti", label: "Prodotti", icon: Package },
  { href: "/marketing", label: "Marketing", icon: Megaphone },
  { href: "/messaggi", label: "WhatsApp", icon: MessageCircle },
  { href: "/spese", label: "Spese", icon: Wallet, admin: true },
  { href: "/statistiche", label: "Statistiche", icon: BarChart3, admin: true },
  { href: "/impostazioni", label: "Impostazioni", icon: Settings, admin: true },
];

type Props = { name: string; role: "ADMIN" | "STAFF"; unread?: number; className?: string; onNavigate?: () => void };

/** Barra laterale: fissa su desktop, usata anche dentro il menu a scomparsa su mobile */
export function Sidebar({ name, role, unread = 0, className = "", onNavigate }: Props) {
  const path = usePathname();
  return (
    <aside className={`no-print flex h-full w-64 shrink-0 flex-col bg-black text-white ${className}`}>
      <div className="px-6 pb-4 pt-7">
        <Image src="/logo-titanio.svg" alt="Titanio" width={190} height={47} priority />
        <p className="mt-2 text-[10px] uppercase tracking-[0.3em] text-gold">Gestionale</p>
      </div>
      {/* ricerca cliente: solo qui, nel menu laterale, per staff e amministratore */}
      <div className="space-y-2 px-3 pb-3" onClick={(e) => e.stopPropagation()}>
        <ClientSearch variant="dark" />
        <Link href="/clienti/nuovo" onClick={onNavigate} className="btn-gold flex w-full items-center justify-center gap-1.5 py-2 text-sm">
          <Plus size={16} /> Nuovo cliente
        </Link>
      </div>
      <nav className="flex-1 space-y-1 overflow-y-auto px-3">
        {items
          .filter((i) => !i.admin || role === "ADMIN")
          .map(({ href, label, icon: Icon }) => {
            const active = href === "/" ? path === "/" : path.startsWith(href);
            return (
              <Link key={href} href={href} onClick={onNavigate} className={`nav-link ${active ? "nav-link-active" : ""}`}>
                <Icon size={18} strokeWidth={1.75} />
                {label}
                {href === "/messaggi" && unread > 0 && <span className="ml-auto rounded-full bg-wa px-2 py-0.5 text-[11px] font-semibold text-white">{unread}</span>}
              </Link>
            );
          })}
      </nav>
      <div className="border-t border-white/10 px-5 py-4 text-sm">
        <p className="font-medium">{name}</p>
        <p className="text-xs text-sand/60">{role === "ADMIN" ? "Amministratore" : "Dipendente"}</p>
        <form action="/api/auth/logout" method="post" className="mt-3">
          <button className="flex items-center gap-2 text-xs text-sand/70 hover:text-white">
            <LogOut size={14} /> Esci
          </button>
        </form>
      </div>
    </aside>
  );
}
