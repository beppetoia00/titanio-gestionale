import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";

/**
 * Dove finiscono i file inviati dalla chat.
 *  - Vercel Blob (BLOB_READ_WRITE_TOKEN): URL pubblico stabile, nessun limite di dimensione lato server
 *  - altrimenti database (tabella MediaFile) servito da /api/media/<id>/<token>
 * In entrambi i casi l'URL è pubblico ma non indovinabile: Twilio deve poterlo scaricare senza login.
 */
export const blobEnabled = () => !!process.env.BLOB_READ_WRITE_TOKEN;

export async function putMedia(buf: Buffer, mime: string, name: string): Promise<string> {
  if (blobEnabled()) {
    const { put } = await import("@vercel/blob");
    const r = await put(`whatsapp/${Date.now()}-${name}`, buf, { access: "public", contentType: mime, addRandomSuffix: true });
    return r.url;
  }
  const token = randomBytes(16).toString("hex");
  const f = await prisma.mediaFile.create({ data: { token, mime, size: buf.length, name, data: new Uint8Array(buf) }, select: { id: true } });
  const base = (process.env.APP_URL ?? "").replace(/\/$/, "");
  return `${base}/api/media/${f.id}/${token}`;
}

/** URL dei nostri file (Blob o database): si aprono direttamente, senza passare dal proxy Twilio. */
export function isOwnMediaUrl(url: string) {
  if (/\.blob\.vercel-storage\.com\//.test(url)) return true;
  const base = (process.env.APP_URL ?? "").replace(/\/$/, "");
  return !!base && url.startsWith(`${base}/api/media/`);
}
