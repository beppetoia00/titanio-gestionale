"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Ricarica i dati della pagina a intervalli (nuovi messaggi in arrivo) senza perdere lo stato dei campi. */
export function AutoRefresh({ ms = 10000 }: { ms?: number }) {
  const router = useRouter();
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    const id = setInterval(tick, ms);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [router, ms]);
  return null;
}
