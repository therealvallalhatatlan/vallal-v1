import { list, put } from "@vercel/blob";
import { NextResponse } from "next/server";
import { getUserFromToken, isAdminEmail, parseBearerToken } from "@/lib/auth";

export const runtime = "nodejs";
export const maxDuration = 60;

const DEMO_PATH = "voice-package-demo/reklam-uzenet.mp3";

async function requireAdmin(request: Request) {
  const token = parseBearerToken(request.headers);
  if (!token) return null;
  const user = await getUserFromToken(token);
  return user?.email && isAdminEmail(user.email) ? user : null;
}

// Public playback endpoint. It redirects directly to the public Blob URL,
// so the browser can stream and seek the audio without a package record.
export async function GET() {
  try {
    const { blobs } = await list({ prefix: DEMO_PATH, limit: 10 });
    const blob = blobs.find((item) => item.pathname === DEMO_PATH);
    if (!blob) {
      return NextResponse.json({ error: "demo_audio_not_found" }, {
        status: 404,
        headers: { "Cache-Control": "no-store" },
      });
    }
    return NextResponse.redirect(blob.url, {
      status: 307,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("[voice-demo] Blob lookup failed", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "demo_audio_unavailable" }, { status: 503 });
  }
}

// Admin-only upload. Replaces the same public Blob pathname, keeping the
// public demo URL stable and never creating a voice_packages row.
export async function POST(request: Request) {
  const user = await requireAdmin(request);
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  try {
    const form = await request.formData();
    const file = form.get("audio");
    if (!(file instanceof File) || file.size < 1 || file.size > 50 * 1024 * 1024) {
      return NextResponse.json({ error: "MP3 fájl szükséges, maximum 50 MB." }, { status: 400 });
    }
    if (file.type !== "audio/mpeg" && !/\.mp3$/i.test(file.name)) {
      return NextResponse.json({ error: "Csak MP3 formátum tölthető fel." }, { status: 400 });
    }

    const blob = await put(DEMO_PATH, file, {
      access: "public",
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: "audio/mpeg",
      cacheControlMaxAge: 60,
    });

    return NextResponse.json({ url: blob.url, pathname: blob.pathname });
  } catch (error) {
    console.error("[voice-demo] Upload failed", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "A bemutatóhang feltöltése nem sikerült." }, { status: 500 });
  }
}
