import { NextResponse } from "next/server";
import { resolveVoicePackageToken } from "@/lib/voicePackageQr";

export const runtime = "nodejs";

export async function GET(request: Request, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  try {
    const data = await resolveVoicePackageToken(token);
    if (!data?.blob_url) {
      return NextResponse.json({ error: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
    }

    const upstream = await fetch(data.blob_url, { cache: "no-store" });
    if (!upstream.ok || !upstream.body) {
      return NextResponse.json({ error: "audio_unavailable" }, { status: 502, headers: { "Cache-Control": "no-store" } });
    }
    const headers = new Headers();
    const contentType = data.content_type || "audio/mpeg";
    headers.set("Content-Type", contentType);
    headers.set("Cache-Control", "private, no-store, max-age=0");
    headers.set("X-Content-Type-Options", "nosniff");
    if (new URL(request.url).searchParams.get("download") === "1") {
      const extension = contentType.includes("mp4") ? "m4a" : contentType.includes("aac") ? "aac" : "mp3";
      headers.set("Content-Disposition", 'attachment; filename="egy-uzenet-v-tol.' + extension + '"');
    }
    const length = upstream.headers.get("content-length");
    if (length) headers.set("Content-Length", length);
    return new Response(upstream.body, { status: 200, headers });
  } catch (error) {
    console.error("[voice-packages] audio lookup failed", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "audio_unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
