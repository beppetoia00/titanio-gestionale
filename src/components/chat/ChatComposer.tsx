"use client";

import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Camera, Mic, Paperclip, SendHorizonal, Square, Trash2, X } from "lucide-react";
import { kindOf, MEDIA_MAX_BYTES, SERVER_UPLOAD_MAX, type MediaKind } from "@/lib/messaging/media";

type Attach = { blob: Blob; name: string; kind: MediaKind; url: string };

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** Le foto vengono ridotte nel browser (max 1600 px, JPEG) così l'invio è rapido anche da mobile. */
async function compressImage(file: File): Promise<Blob> {
  if (file.size < 600 * 1024 && /^image\/(jpeg|png|webp)$/.test(file.type)) return file;
  try {
    const bmp = await createImageBitmap(file);
    const max = 1600;
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    const out = await new Promise<Blob | null>((res) => c.toBlob(res, "image/jpeg", 0.85));
    return out ?? file;
  } catch {
    return file;
  }
}

function pickMime() {
  if (typeof MediaRecorder === "undefined") return "";
  for (const m of ["audio/ogg;codecs=opus", "audio/webm;codecs=opus", "audio/webm", "audio/mp4"]) if (MediaRecorder.isTypeSupported(m)) return m;
  return "";
}

export function ChatComposer({ action, chatKey, disabled, directUpload }: { action: (fd: FormData) => Promise<void>; chatKey: string; disabled?: boolean; directUpload: boolean }) {
  const router = useRouter();
  const ref = useRef<HTMLFormElement>(null);
  const ta = useRef<HTMLTextAreaElement>(null);
  const fileIn = useRef<HTMLInputElement>(null);
  const camIn = useRef<HTMLInputElement>(null);
  const [pending, start] = useTransition();
  const [text, setText] = useState("");
  const [attach, setAttach] = useState<Attach | null>(null);
  const [caption, setCaption] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  // registrazione vocale
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const [recording, setRecording] = useState(false);
  const [secs, setSecs] = useState(0);
  // deciso dopo il montaggio (lato server non esiste il microfono): evita differenze tra HTML del server e del browser
  const canRecord = useSyncExternalStore(
    () => () => {},
    () => !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined",
    () => false,
  );

  useEffect(() => {
    if (!recording) return;
    const t = setInterval(() => setSecs((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [recording]);
  useEffect(() => {
    return () => {
      if (attach) URL.revokeObjectURL(attach.url);
    };
  }, [attach]);

  const submitText = (fd: FormData) => {
    if (!String(fd.get("body") ?? "").trim()) return;
    start(async () => {
      await action(fd);
      ref.current?.reset();
      setText("");
      if (ta.current) ta.current.style.height = "auto";
      ta.current?.focus();
    });
  };

  const choose = async (f: File | null | undefined) => {
    if (!f) return;
    setErr(null);
    const kind = kindOf(f.type);
    if (kind === "file") return setErr("Puoi inviare foto, video o vocali.");
    let blob: Blob = f;
    if (kind === "image") blob = await compressImage(f);
    if (blob.size > MEDIA_MAX_BYTES[kind]) return setErr(`File troppo grande: WhatsApp accetta al massimo ${Math.round(MEDIA_MAX_BYTES[kind] / 1024 / 1024)} MB.`);
    if (blob.size > SERVER_UPLOAD_MAX && !directUpload) return setErr(`File troppo grande (max ${Math.round(SERVER_UPLOAD_MAX / 1024 / 1024)} MB).`);
    setAttach({ blob, name: f.name || (kind === "image" ? "foto.jpg" : "video.mp4"), kind, url: URL.createObjectURL(blob) });
    setCaption("");
  };

  const sendAttach = async () => {
    if (!attach) return;
    setErr(null);
    try {
      let r: Response;
      if (attach.blob.size > SERVER_UPLOAD_MAX) {
        setBusy("Caricamento 0%");
        const { upload } = await import("@vercel/blob/client");
        const put = await upload(attach.name, attach.blob, {
          access: "public",
          handleUploadUrl: "/api/whatsapp/media-token",
          contentType: attach.blob.type,
          onUploadProgress: (p) => setBusy(`Caricamento ${Math.round(p.percentage)}%`),
        });
        setBusy("Invio…");
        r = await fetch("/api/whatsapp/media-send", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: chatKey, url: put.url, mime: attach.blob.type, caption }) });
      } else {
        setBusy(attach.kind === "audio" ? "Invio vocale…" : "Invio…");
        const fd = new FormData();
        fd.set("key", chatKey);
        fd.set("caption", caption);
        fd.set("file", new File([attach.blob], attach.name, { type: attach.blob.type }));
        r = await fetch("/api/whatsapp/media-send", { method: "POST", body: fd });
      }
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) throw new Error(j.error ?? `Errore ${r.status}`);
      setAttach(null);
      setCaption("");
      router.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Invio non riuscito");
    } finally {
      setBusy(null);
    }
  };

  const startRec = async () => {
    setErr(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = pickMime();
      const mr = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 48_000 } : undefined);
      chunks.current = [];
      mr.ondataavailable = (e) => { if (e.data.size) chunks.current.push(e.data); };
      mr.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const type = mr.mimeType || mime || "audio/webm";
        const blob = new Blob(chunks.current, { type });
        setRecording(false);
        if (blob.size < 500) return;
        setAttach({ blob, name: `vocale.${type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm"}`, kind: "audio", url: URL.createObjectURL(blob) });
        setCaption("");
      };
      rec.current = mr;
      mr.start(250);
      setSecs(0);
      setRecording(true);
    } catch {
      setErr("Microfono non disponibile: controlla i permessi del browser.");
    }
  };
  const stopRec = () => rec.current?.state !== "inactive" && rec.current?.stop();
  const cancelRec = () => {
    if (rec.current) {
      rec.current.onstop = () => rec.current?.stream.getTracks().forEach((t) => t.stop());
      rec.current.stop();
    }
    setRecording(false);
  };

  const off = disabled || pending || !!busy;

  return (
    <div className="mx-auto max-w-3xl">
      {err && (
        <p className="mb-2 flex items-center justify-between gap-2 rounded-lg bg-danger/10 px-3 py-1.5 text-xs text-danger">
          {err}
          <button type="button" onClick={() => setErr(null)} aria-label="Chiudi"><X size={14} /></button>
        </p>
      )}

      {attach && (
        <div className="mb-2 rounded-2xl border border-sand bg-ivory p-3">
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              {attach.kind === "image" && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={attach.url} alt="Anteprima" className="max-h-56 rounded-xl object-contain" />
              )}
              {attach.kind === "video" && <video src={attach.url} controls playsInline className="max-h-56 w-full rounded-xl" />}
              {attach.kind === "audio" && (
                <div>
                  <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-grey">Messaggio vocale · {fmt(secs)}</p>
                  <audio src={attach.url} controls className="h-9 w-full" />
                </div>
              )}
              <p className="mt-1 text-[11px] text-grey">{(attach.blob.size / 1024 / 1024).toFixed(2)} MB</p>
            </div>
            <button type="button" className="btn-ghost shrink-0 px-2" onClick={() => setAttach(null)} aria-label="Rimuovi allegato" disabled={!!busy}>
              <Trash2 size={18} />
            </button>
          </div>
          <div className="mt-2 flex items-end gap-2">
            {attach.kind !== "audio" && (
              <input value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="Didascalia (facoltativa)" className="input min-h-[2.5rem] flex-1 rounded-xl" disabled={!!busy}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void sendAttach(); } }} />
            )}
            <button type="button" className="btn-wa ml-auto h-10 rounded-full px-4" onClick={() => void sendAttach()} disabled={!!busy}>
              {busy ?? (<><SendHorizonal size={16} /> Invia</>)}
            </button>
          </div>
        </div>
      )}

      {recording ? (
        <div className="flex items-center gap-3 rounded-2xl border border-danger/30 bg-white px-3 py-2">
          <span className="h-3 w-3 animate-pulse rounded-full bg-danger" />
          <span className="font-mono text-sm tabular-nums">{fmt(secs)}</span>
          <span className="flex-1 truncate text-xs text-grey">Registrazione… ■ per fermare</span>
          <button type="button" className="btn-ghost px-2" onClick={cancelRec} aria-label="Annulla registrazione"><Trash2 size={18} /></button>
          <button type="button" className="btn-wa h-11 w-11 rounded-full px-0" onClick={stopRec} aria-label="Ferma registrazione"><Square size={16} /></button>
        </div>
      ) : (
        <form ref={ref} action={submitText} className="flex items-end gap-1.5 sm:gap-2">
          <input ref={fileIn} type="file" accept="image/*,video/*" className="hidden" onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = ""; }} />
          <input ref={camIn} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = ""; }} />
          <button type="button" className="btn-ghost h-11 w-10 shrink-0 px-0" onClick={() => fileIn.current?.click()} disabled={off || !!attach} aria-label="Allega foto o video" title="Foto o video">
            <Paperclip size={20} />
          </button>
          <button type="button" className="btn-ghost h-11 w-10 shrink-0 px-0 sm:hidden" onClick={() => camIn.current?.click()} disabled={off || !!attach} aria-label="Scatta una foto" title="Fotocamera">
            <Camera size={20} />
          </button>
          <textarea
            ref={ta}
            name="body"
            rows={1}
            value={text}
            disabled={off}
            placeholder={disabled ? "Nessun numero WhatsApp per questa cliente" : "Scrivi un messaggio…"}
            className="input max-h-40 min-h-[2.75rem] min-w-0 flex-1 resize-none rounded-2xl"
            onChange={(e) => setText(e.target.value)}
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
          {text.trim() || !canRecord ? (
            <button className="btn-wa h-11 w-11 shrink-0 rounded-full px-0" disabled={off} aria-label="Invia">
              <SendHorizonal size={18} />
            </button>
          ) : (
            <button type="button" className="btn-wa h-11 w-11 shrink-0 rounded-full px-0" disabled={off || !!attach} onClick={() => void startRec()} aria-label="Registra un messaggio vocale" title="Messaggio vocale">
              <Mic size={18} />
            </button>
          )}
        </form>
      )}
    </div>
  );
}
