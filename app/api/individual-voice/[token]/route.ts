import { list, put } from "@vercel/blob";
import { NextResponse } from "next/server";
import { getUserFromToken, isAdminEmail, parseBearerToken } from "@/lib/auth";

export const runtime = "nodejs";
export const maxDuration = 60;

const REGISTRY_PREFIX = "voice-package-individual/records/";

async function requireAdmin(request: Request) {
  const token = parseBearerToken(request.headers);
  if (!token) return null;
  const user = await getUserFromToken(token);
  return user?.email && isAdminEmail(user.email) ? user : null;
}

type IndividualRecord = {
  token: string;
  recipientName: string;
  createdAt: string;
  audioUrl?: string;
  contentType?: string;
};

async function readRecord(token: string): Promise<IndividualRecord | null> {
  const pathname = REGISTRY_PREFIX + token + ".json";
  const { blobs } = await list({ prefix: pathname, limit: 5 });
  const blob = blobs.find((item) => item.pathname === pathname);
  if (!blob) return null;
  const response = await fetch(blob.url, { cache: "no-store" });
  if (!response.ok) return null;
  const value = await response.json() as IndividualRecord;
  return value.token === token ? value : null;
}

export async function GET(request: Request, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) {
    return NextResponse.json({ error: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }

  try {
    const record = await readRecord(token);
    if (!record) return NextResponse.json({ error: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });

    if (new URL(request.url).searchParams.get("status") === "1") {
      return NextResponse.json({ ready: !!record.audioUrl }, { headers: { "Cache-Control": "no-store" } });
    }
    if (!record.audioUrl) {
      return NextResponse.json({ error: "message_not_ready" }, { status: 404, headers: { "Cache-Control": "no-store" } });
    }

    const rangeHeaders = new Headers();
    const range = request.headers.get("range");
    const ifRange = request.headers.get("if-range");
    if (range) rangeHeaders.set("Range", range);
    if (ifRange) rangeHeaders.set("If-Range", ifRange);

    const upstream = await fetch(record.audioUrl, { cache: "no-store", headers: rangeHeaders });
    if ((!upstream.ok && upstream.status !== 206 && upstream.status !== 416) || !upstream.body) {
      return NextResponse.json({ error: "audio_unavailable" }, { status: 502, headers: { "Cache-Control": "no-store" } });
    }

    const headers = new Headers();
    headers.set("Content-Type", record.contentType || "audio/mpeg");
    headers.set("Cache-Control", "private, no-store, max-age=0");
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Accept-Ranges", upstream.headers.get("accept-ranges") || "bytes");
    for (const name of ["content-length", "content-range", "etag", "last-modified"]) {
      const value = upstream.headers.get(name);
      if (value) headers.set(name, value);
    }
    return new Response(upstream.body, { status: upstream.status, headers });
  } catch (error) {
    console.error("[individual-voice] stream failed", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "audio_unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

export async function POST(request: Request, context: { params: Promise<{ token: string }> }) {
  const user = await requireAdmin(request);
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { token } = await context.params;
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  try {
    const record = await readRecord(token);
    if (!record) return NextResponse.json({ error: "not_found" }, { status: 404 });

    const form = await request.formData();
    const file = form.get("audio");
    if (!(file instanceof File) || file.size < 1 || file.size > 50 * 1024 * 1024) {
      return NextResponse.json({ error: "MP3, M4A vagy AAC hangfájl szükséges, maximum 50 MB." }, { status: 400 });
    }
    const ext = /\.m4a$/i.test(file.name) || file.type === "audio/mp4" || file.type === "audio/x-m4a"
      ? "m4a"
      : /\.aac$/i.test(file.name) || file.type === "audio/aac"
        ? "aac"
        : "mp3";
    const allowed = ["audio/mpeg", "audio/mp3", "audio/mp4", "audio/x-m4a", "audio/aac"];
    if (!allowed.includes(file.type) && !/\.(mp3|m4a|aac)$/i.test(file.name)) {
      return NextResponse.json({ error: "Nem támogatott hangformátum." }, { status: 400 });
    }

    const blob = await put(`voice-package-individual/audio/${token}.${ext}`, file, {
      access: "public",
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: file.type || "audio/mpeg",
      cacheControlMaxAge: 60,
    });

    const updated: IndividualRecord = {
      ...record,
      audioUrl: blob.url,
      contentType: file.type || "audio/mpeg",
    };
    const registryPath = REGISTRY_PREFIX + token + ".json";
    await put(registryPath, JSON.stringify(updated), {
      access: "public",
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: "application/json",
      cacheControlMaxAge: 60,
    });

    return NextResponse.json({
      message: {
        token,
        recipientName: updated.recipientName,
        url: new URL("/uzenet/" + token, request.url).toString(),
        createdAt: updated.createdAt,
        audioReady: true,
      },
    });
  } catch (error) {
    console.error("[individual-voice] upload failed", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "A hangüzenet feltöltése nem sikerült." }, { status: 500 });
  }
}
