"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function SubNav({ tabs }: { tabs: { href: string; label: string }[] }) {
  const path = usePathname();
  return (
    <nav className="no-print flex flex-wrap gap-1 border-b border-sand/60">
      {tabs.map((t) => {
        const active = t.href === path || (t.href.split("/").length > 2 && path.startsWith(t.href + "/"));
        return (
          <Link key={t.href} href={t.href} className={`tab ${active ? "tab-active" : ""}`}>
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
