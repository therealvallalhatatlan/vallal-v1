import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 60;

// Public demo visitors may create a personal video link. Uploads are public,
// isolated from numbered packages, and receive a random suffix in Blob.
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin) {
    const allowed =
      origin === "https://vallalhatatlan.online" ||
      origin === "https://www.vallalhatatlan.online" ||
      /^https:\/\/v0-vallal-v1-[a-z0-9-]+-vallalhatatlans-projects\.vercel\.app$/.test(origin);
    if (!allowed) {
      return NextResponse.json({ error: "origin_not_allowed" }, { status: 403 });
    }
  }

  try {
    const body = (await request.json()) as HandleUploadBody;
    const allowedPathnames = new Set([
      "voice-package-demo-shares/demo/gift-video.mp4",
      "voice-package-demo-shares/demo/gift-video.webm",
    ]);

    const response = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        if (!allowedPathnames.has(pathname)) {
          throw new Error("Invalid demo video upload path.");
        }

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
    console.error("[voice-demo/video-upload] upload token error", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json(
      { error: "A bemutatóvideó feltöltéséhez nem sikerült hozzáférést kérni." },
      { status: 400 },
    );
  }
}
