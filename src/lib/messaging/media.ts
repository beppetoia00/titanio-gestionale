/** Allegati WhatsApp: etichette, tipi accettati e limiti (condiviso tra client e server). */
export type MediaKind = "image" | "audio" | "video" | "file";

export const MEDIA_LABEL: Record<MediaKind, string> = {
  image: "📷 Foto",
  audio: "🎤 Messaggio vocale",
  video: "🎬 Video",
  file: "📎 Allegato",
};

/** Limiti WhatsApp (via Twilio): immagini 5 MB, audio/video 16 MB. */
export const MEDIA_MAX_BYTES: Record<MediaKind, number> = { image: 5 * 1024 * 1024, audio: 16 * 1024 * 1024, video: 16 * 1024 * 1024, file: 16 * 1024 * 1024 };

/** Sopra questa soglia il file viene caricato direttamente dal browser allo storage (limite del server Vercel: 4,5 MB a richiesta). */
export const SERVER_UPLOAD_MAX = 4 * 1024 * 1024;

export const kindOf = (mime: string): MediaKind => (mime.startsWith("image/") ? "image" : mime.startsWith("audio/") ? "audio" : mime.startsWith("video/") ? "video" : "file");

/** Formati che WhatsApp consegna senza conversione. */
export const WA_AUDIO_OK = ["audio/ogg", "audio/mpeg", "audio/mp4", "audio/aac", "audio/amr"];
export const WA_IMAGE_OK = ["image/jpeg", "image/png", "image/webp"];
export const WA_VIDEO_OK = ["video/mp4", "video/3gpp"];

/** Il corpo del messaggio con allegato è "<etichetta>" oppure "<etichetta>\n<didascalia>". */
export function mediaBody(kind: MediaKind, caption?: string) {
  const c = (caption ?? "").trim();
  return c ? `${MEDIA_LABEL[kind]}\n${c}` : MEDIA_LABEL[kind];
}

export function splitMediaBody(body: string): { kind: MediaKind | null; caption: string } {
  for (const k of Object.keys(MEDIA_LABEL) as MediaKind[]) {
    const l = MEDIA_LABEL[k];
    if (body === l) return { kind: k, caption: "" };
    if (body.startsWith(l + "\n")) return { kind: k, caption: body.slice(l.length + 1) };
  }
  return { kind: null, caption: body };
}
