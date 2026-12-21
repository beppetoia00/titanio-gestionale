import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { prisma } from "@/lib/db";
import type { Session } from "@/lib/auth";
import { chatRecipient } from "@/lib/actions/chat";
import { flushQueue } from "./automations";
import { kindOf, mediaBody, WA_AUDIO_OK, type MediaKind } from "./media";
import { putMedia } from "@/lib/media-store";

const run = promisify(execFile);

/** Percorso di ffmpeg: quello di sistema se c'è, altrimenti il binario del pacchetto (Vercel). */
async function ffmpegPath() {
  try {
    await run("ffmpeg", ["-version"]);
    return "ffmpeg";
  } catch {
    const m = (await import("@ffmpeg-installer/ffmpeg")) as { path?: string; default?: { path: string } };
    return m.path ?? m.default?.path ?? "ffmpeg";
  }
}

/** I vocali registrati dal browser (webm/opus su Chrome e Android) vengono convertiti in ogg/opus, il formato dei vocali WhatsApp. */
export async function normalizeAudio(buf: Buffer, mime: string): Promise<{ buf: Buffer; mime: string; ext: string }> {
  const base = mime.split(";")[0].trim().toLowerCase();
  if (WA_AUDIO_OK.includes(base)) return { buf, mime: base, ext: base === "audio/mp4" ? "m4a" : base === "audio/mpeg" ? "mp3" : base === "audio/aac" ? "aac" : base === "audio/amr" ? "amr" : "ogg" };
  const dir = await mkdtemp(join(tmpdir(), "wa-"));
  try {
    const inp = join(dir, "in" + (base.includes("webm") ? ".webm" : base.includes("wav") ? ".wav" : ".bin"));
    const out = join(dir, "out.ogg");
    await writeFile(inp, buf);
    await run(await ffmpegPath(), ["-y", "-i", inp, "-vn", "-c:a", "libopus", "-b:a", "32k", "-ar", "48000", "-ac", "1", "-application", "voip", out], { timeout: 60_000 });
    return { buf: await readFile(out), mime: "audio/ogg", ext: "ogg" };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Carica il file e crea il messaggio in coda; ritorna l'id del messaggio. */
export async function sendChatMedia(session: Session, key: string, file: { buf: Buffer; mime: string; name: string }, caption?: string) {
  const to = await chatRecipient(key);
  if (!to) throw new Error("Nessun numero WhatsApp per questa conversazione");
  let { buf, mime } = file;
  let name = file.name;
  const kind = kindOf(mime);
  if (kind === "audio") {
    const n = await normalizeAudio(buf, mime);
    buf = n.buf;
    mime = n.mime;
    name = `vocale.${n.ext}`;
  }
  const url = await putMedia(buf, mime, name);
  return enqueueMedia(session, to, kind, url, caption);
}

/** File già caricato dal browser (Vercel Blob): crea solo il messaggio. */
export async function sendChatMediaUrl(session: Session, key: string, url: string, mime: string, caption?: string) {
  const to = await chatRecipient(key);
  if (!to) throw new Error("Nessun numero WhatsApp per questa conversazione");
  return enqueueMedia(session, to, kindOf(mime), url, caption);
}

async function enqueueMedia(session: Session, to: { clientId: string | null; to: string }, kind: MediaKind, url: string, caption?: string) {
  const m = await prisma.messageLog.create({
    data: {
      clientId: to.clientId,
      to: to.to,
      channel: "WHATSAPP",
      body: mediaBody(kind, caption),
      mediaUrl: url,
      status: "IN_CODA",
      scheduledFor: new Date(),
      relatedEntity: to.clientId ? `chat:${to.clientId}` : `chat:${to.to}`,
      fromName: session.name,
    },
    select: { id: true },
  });
  await flushQueue(5);
  return m.id;
}
