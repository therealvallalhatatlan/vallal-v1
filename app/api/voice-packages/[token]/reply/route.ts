import { NextResponse } from "next/server";
import { createHash, randomUUID } from "node:crypto";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { checkRateLimit, getClientIp } from "@/lib/security/rateLimit";

export const runtime = "nodejs";
export const maxDuration = 30;

const BUCKET = "voice-package-replies";
const MAX_FILE_BYTES = 4 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["audio/webm", "audio/mp4", "audio/ogg", "audio/mpeg"]);

async function getActivePackage(token: string) {
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) return null;
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const { data, error } = await supabaseAdmin()
    .from("voice_packages")
    .select("id")
    .eq("token_hash", tokenHash)
    .eq("status", "active")
    .maybeSingle();
  if (error || !data) return null;
  return { ...data, tokenHash };
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  const packageRow = await getActivePackage(token);
  if (!packageRow) {
    return NextResponse.json({ error: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }

  const { data, error } = await supabaseAdmin()
    .from("voice_package_replies")
    .select("id")
    .eq("package_id", packageRow.id)
    .maybeSingle();

  if (error) {
    console.error("[voice-package-reply] status lookup failed", error.message);
    return NextResponse.json({ error: "status_unavailable" }, { status: 500 });
  }

  return NextResponse.json(
    { hasReply: Boolean(data) },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  const packageRow = await getActivePackage(token);
  if (!packageRow) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  const ip = getClientIp(request);
  const rate = checkRateLimit(
    "voice-package-reply:" + packageRow.tokenHash + ":" + ip,
    5,
    60 * 60 * 1000,
  );
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "rate_limited", retryAfterSeconds: rate.retryAfterSeconds },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds), "Cache-Control": "no-store" } },
    );
  }

  const db = supabaseAdmin();
  const { data: existing, error: existingError } = await db
    .from("voice_package_replies")
    .select("id")
    .eq("package_id", packageRow.id)
    .maybeSingle();

  if (existingError) {
    console.error("[voice-package-reply] existing reply lookup failed", existingError.message);
    return NextResponse.json({ error: "reply_check_failed" }, { status: 500 });
  }
  if (existing) {
    return NextResponse.json({ error: "already_replied" }, { status: 409 });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "invalid_form" }, { status: 400 });
  }

  const file = form.get("audio");
  const durationSeconds = Number(form.get("durationSeconds"));

  if (!(file instanceof File) || file.size < 1 || file.size > MAX_FILE_BYTES) {
    return NextResponse.json({ error: "invalid_file", maxBytes: MAX_FILE_BYTES }, { status: 413 });
  }
  if (!ALLOWED_TYPES.has(file.type)) {
    return NextResponse.json({ error: "invalid_audio_type" }, { status: 415 });
  }
  if (!Number.isInteger(durationSeconds) || durationSeconds < 1 || durationSeconds > 90) {
    return NextResponse.json({ error: "invalid_duration" }, { status: 400 });
  }

  const extension = file.type === "audio/mp4" ? "m4a"
    : file.type === "audio/ogg" ? "ogg"
    : file.type === "audio/mpeg" ? "mp3" : "webm";
  const storagePath = packageRow.id + "/" + randomUUID() + "." + extension;

  const { error: uploadError } = await db.storage
    .from(BUCKET)
    .upload(storagePath, Buffer.from(await file.arrayBuffer()), {
      contentType: file.type,
      cacheControl: "3600",
      upsert: false,
    });

  if (uploadError) {
    console.error("[voice-package-reply] storage upload failed", uploadError.message);
    return NextResponse.json({ error: "upload_failed" }, { status: 502 });
  }

  const { data: reply, error: insertError } = await db
    .from("voice_package_replies")
    .insert({
      package_id: packageRow.id,
      storage_path: storagePath,
      content_type: file.type,
      duration_seconds: durationSeconds,
      file_size_bytes: file.size,
      status: "new",
    })
    .select("id,created_at")
    .single();

  if (insertError) {
    await db.storage.from(BUCKET).remove([storagePath]);
    if (insertError.code === "23505") {
      return NextResponse.json({ error: "already_replied" }, { status: 409 });
    }
    console.error("[voice-package-reply] database insert failed", insertError.message);
    return NextResponse.json({ error: "save_failed" }, { status: 500 });
  }

  return NextResponse.json(
    { ok: true, reply: { id: reply.id, created_at: reply.created_at } },
    { status: 201, headers: { "Cache-Control": "no-store" } },
  );
}
