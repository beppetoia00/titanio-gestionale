"use client";

import { useRef, useTransition } from "react";
import { SendHorizonal } from "lucide-react";

export function ChatComposer({ action, disabled }: { action: (fd: FormData) => Promise<void>; disabled?: boolean }) {
  const ref = useRef<HTMLFormElement>(null);
  const ta = useRef<HTMLTextAreaElement>(null);
  const [pending, start] = useTransition();
  const submit = (fd: FormData) => {
    if (!String(fd.get("body") ?? "").trim()) return;
    start(async () => {
      await action(fd);
      ref.current?.reset();
      ta.current?.focus();
    });
  };
  return (
    <form ref={ref} action={submit} className="mx-auto flex max-w-3xl items-end gap-2">
      <textarea
        ref={ta}
        name="body"
        rows={1}
        required
        disabled={disabled || pending}
        placeholder={disabled ? "Nessun numero WhatsApp per questa cliente" : "Scrivi un messaggio… (Invio per inviare, Maiusc+Invio per andare a capo)"}
        className="input max-h-40 min-h-[2.75rem] flex-1 resize-none rounded-2xl"
        onInput={(e) => {
          const el = e.currentTarget;
          el.style.height = "auto";
          el.style.height = Math.min(el.scrollHeight, 160) + "px";
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            ref.current?.requestSubmit();
          }
        }}
      />
      <button className="btn-wa h-11 w-11 shrink-0 rounded-full px-0" disabled={disabled || pending} aria-label="Invia">
        <SendHorizonal size={18} />
      </button>
    </form>
  );
}
