import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const origin = request.headers.get("origin");
  if (origin) {
    const allowed =
      origin === "https://vallalhatatlan.online" ||
      origin === "https://www.vallalhatatlan.online" ||
      /^https:\/\/v0-vallal-v1-[a-z0-9-]+-vallalhatatlans-projects\.vercel\.app$/.test(origin);
    if (!allowed) return NextResponse.json({ error: "origin_not_allowed" }, { status: 403 });
  }

  try {
    const body = (await request.json()) as HandleUploadBody;
    const allowedPathnames = new Set([
      `voice-package-individual-shares/${token}/gift-video.mp4`,
      `voice-package-individual-shares/${token}/gift-video.webm`,
    ]);
    const response = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        if (!allowedPathnames.has(pathname)) throw new Error("Invalid individual video upload path.");
        return {
          allowedContentTypes: ["video/mp4", "video/webm"],
          maximumSizeInBytes: 120 * 1024 * 1024,
          addRandomSuffix: true,
          cacheControlMaxAge: 60 * 60 * 24 * 30,
        };
      },
    });
    return NextResponse.json(response);
  } catch (error) {
    console.error("[individual-voice/video-upload] token error", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "A videó feltöltéséhez nem sikerült hozzáférést kérni." }, { status: 400 });
  }
}
