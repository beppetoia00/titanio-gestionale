import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/auth";
import { sendChatMedia, sendChatMediaUrl } from "@/lib/messaging/send-media";
import { kindOf, MEDIA_MAX_BYTES, SERVER_UPLOAD_MAX } from "@/lib/messaging/media";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Invio di un allegato dalla chat.
 *  - multipart/form-data { key, file, caption }: il file passa dal server (foto compresse, vocali, video piccoli)
 *  - application/json { key, url, mime, caption }: file già caricato dal browser su Vercel Blob (video grandi)
 */
export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Non autorizzato" }, { status: 401 });
  try {
    const ct = req.headers.get("content-type") ?? "";
    let id: string;
    let key: string;
    if (ct.includes("application/json")) {
      const j = (await req.json()) as { key?: string; url?: string; mime?: string; caption?: string };
      if (!j.key || !j.url || !j.mime) return NextResponse.json({ error: "Dati mancanti" }, { status: 400 });
      if (!/^https:\/\/[\w.-]+\.public\.blob\.vercel-storage\.com\//.test(j.url)) return NextResponse.json({ error: "URL non consentito" }, { status: 400 });
      key = j.key;
      id = await sendChatMediaUrl(session, key, j.url, j.mime, j.caption);
    } else {
      const fd = await req.formData();
      const file = fd.get("file");
      key = String(fd.get("key") ?? "");
      if (!(file instanceof File) || !key) return NextResponse.json({ error: "Dati mancanti" }, { status: 400 });
      const mime = file.type || "application/octet-stream";
      const max = Math.min(MEDIA_MAX_BYTES[kindOf(mime)], SERVER_UPLOAD_MAX);
      if (file.size > max) return NextResponse.json({ error: `File troppo grande (max ${Math.round(max / 1024 / 1024)} MB)` }, { status: 413 });
      id = await sendChatMedia(session, key, { buf: Buffer.from(await file.arrayBuffer()), mime, name: file.name || "file" }, String(fd.get("caption") ?? ""));
    }
    revalidatePath(`/messaggi/chat/${key}`);
    revalidatePath("/messaggi");
    return NextResponse.json({ ok: true, id });
  } catch (e) {
    console.error("[media-send]", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Invio non riuscito" }, { status: 500 });
  }
}
