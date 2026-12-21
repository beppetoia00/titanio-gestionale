"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Video } from "lucide-react";
import { startVideoCall } from "@/lib/actions/chat";

/** Avvia una videochiamata Google Meet: il link parte su WhatsApp alla cliente e si apre subito qui. */
export function VideoCallButton({ chatKey, disabled }: { chatKey: string; disabled?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="relative">
      <button
        type="button"
        className="btn-outline flex items-center gap-1.5 px-2.5 py-1.5 text-xs sm:px-3"
        disabled={disabled || pending}
        title="Videochiamata (Google Meet)"
        aria-label="Videochiamata"
        onClick={() => {
          if (!confirm("Avviare una videochiamata? Alla cliente arriva su WhatsApp il link della stanza Google Meet.")) return;
          setErr(null);
          // la finestra va aperta subito (dentro il click) altrimenti il browser la blocca; poi riceve l'indirizzo
          const w = window.open("about:blank", "_blank");
          start(async () => {
            const r = await startVideoCall(chatKey);
            if (r.url) {
              if (w) w.location.href = r.url;
              else window.open(r.url, "_blank");
              router.refresh();
            } else {
              w?.close();
              setErr(r.error ?? "Videochiamata non avviata");
            }
          });
        }}
      >
        <Video size={16} />
        <span className="hidden sm:inline">{pending ? "Creo la stanza…" : "Videochiamata"}</span>
      </button>
      {err && (
        <p className="absolute right-0 top-full z-10 mt-1 w-72 rounded-lg bg-danger px-3 py-2 text-xs text-white shadow-lg" onClick={() => setErr(null)}>
          {err}
        </p>
      )}
    </div>
  );
}
