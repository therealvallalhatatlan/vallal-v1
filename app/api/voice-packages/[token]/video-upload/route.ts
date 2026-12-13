import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;

  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  const tokenHash = createHash("sha256").update(token).digest("hex");
  const { data: packageRow, error: packageError } = await supabaseAdmin()
    .from("voice_packages")
    .select("id")
    .eq("token_hash", tokenHash)
    .eq("status", "active")
    .maybeSingle();

  if (packageError || !packageRow) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  try {
    const body = (await request.json()) as HandleUploadBody;
    const allowedPathnames = new Set([
      `voice-package-shares/${token}/gift-video.mp4`,
      `voice-package-shares/${token}/gift-video.webm`,
    ]);

    const response = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        if (!allowedPathnames.has(pathname)) {
          throw new Error("Invalid video upload path.");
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
    console.error(
      "[voice-packages/video-upload] upload token error",
      error instanceof Error ? error.message : "unknown error",
    );
    return NextResponse.json(
      { error: "A videó feltöltéséhez nem sikerült hozzáférést kérni." },
      { status: 400 },
    );
  }
}
