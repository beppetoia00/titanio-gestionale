import { NextResponse } from "next/server";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { getSession } from "@/lib/auth";
import { blobEnabled } from "@/lib/media-store";
import { MEDIA_MAX_BYTES, WA_IMAGE_OK, WA_VIDEO_OK, WA_AUDIO_OK } from "@/lib/messaging/media";

export const dynamic = "force-dynamic";

/** Autorizza il caricamento diretto browser → Vercel Blob (video oltre il limite del server). Solo utenti loggati. */
export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Non autorizzato" }, { status: 401 });
  if (!blobEnabled()) return NextResponse.json({ error: "Storage non configurato" }, { status: 503 });
  const body = (await req.json()) as HandleUploadBody;
  try {
    const r = await handleUpload({
      body,
      request: req,
      onBeforeGenerateToken: async () => ({
        allowedContentTypes: [...WA_IMAGE_OK, ...WA_VIDEO_OK, ...WA_AUDIO_OK, "video/quicktime"],
        maximumSizeInBytes: MEDIA_MAX_BYTES.video,
        addRandomSuffix: true,
        tokenPayload: JSON.stringify({ user: session.name }),
      }),
      onUploadCompleted: async () => {},
    });
    return NextResponse.json(r);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Errore" }, { status: 400 });
  }
}
