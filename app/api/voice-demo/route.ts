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

// Stream audio through our own origin instead of redirecting to Blob.
// The player routes this media element through Web Audio for its waveform.
// Same-origin delivery prevents browsers from muting a cross-origin source.
export async function GET(request: Request) {
  try {
    const { blobs } = await list({ prefix: DEMO_PATH, limit: 10 });
    const blob = blobs.find((item) => item.pathname === DEMO_PATH);
    if (!blob) {
      return NextResponse.json({ error: "demo_audio_not_found" }, {
        status: 404,
        headers: { "Cache-Control": "no-store" },
      });
    }

    const rangeHeaders = new Headers();
    const range = request.headers.get("range");
    const ifRange = request.headers.get("if-range");
    if (range) rangeHeaders.set("Range", range);
    if (ifRange) rangeHeaders.set("If-Range", ifRange);

    const upstream = await fetch(blob.url, {
      cache: "no-store",
      headers: rangeHeaders,
    });

    if ((!upstream.ok && upstream.status !== 206 && upstream.status !== 416) || !upstream.body) {
      return NextResponse.json({ error: "audio_unavailable" }, {
        status: 502,
        headers: { "Cache-Control": "no-store" },
      });
    }

    const headers = new Headers();
    headers.set("Content-Type", upstream.headers.get("content-type") || "audio/mpeg");
    headers.set("Cache-Control", "private, no-store, max-age=0");
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Accept-Ranges", upstream.headers.get("accept-ranges") || "bytes");

    for (const name of ["content-length", "content-range", "etag", "last-modified"]) {
      const value = upstream.headers.get(name);
      if (value) headers.set(name, value);
    }

    return new Response(upstream.body, {
      status: upstream.status,
      headers,
    });
  } catch (error) {
    console.error("[voice-demo] Audio streaming failed", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "demo_audio_unavailable" }, {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    });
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
