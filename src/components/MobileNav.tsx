"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import { Sidebar } from "./Sidebar";

/** Menu a scomparsa per schermi piccoli (sotto lg): pulsante hamburger + pannello laterale */
export function MobileNav({
  name,
  role,
  unread = 0,
}: {
  name: string;
  role: "ADMIN" | "STAFF";
  unread?: number;
}) {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);
  return (
    <div className="lg:hidden">
      <button
        type="button"
        aria-label="Apri menu"
        onClick={() => setOpen(true)}
        className="btn-ghost -ml-2 px-2.5"
      >
        <Menu size={22} />
      </button>
      {open &&
        createPortal(
          <div className="fixed inset-0 z-50 flex">
            <div className="relative h-full">
              <Sidebar
                unread={unread}
                name={name}
                role={role}
                onNavigate={() => setOpen(false)}
              />
              <button
                type="button"
                aria-label="Chiudi menu"
                onClick={() => setOpen(false)}
                className="absolute right-3 top-3 rounded-full p-1.5 text-sand/80 hover:bg-white/10 hover:text-white"
              >
                <X size={20} />
              </button>
            </div>
            <button
              type="button"
              aria-label="Chiudi menu"
              onClick={() => setOpen(false)}
              className="flex-1 bg-black/50 backdrop-blur-[2px]"
            />
          </div>,
          document.body,
        )}
    </div>
  );
}
