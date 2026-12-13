import { NextResponse } from "next/server";
import { Resend } from "resend";
import { createHash, randomUUID } from "node:crypto";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { checkRateLimit, getClientIp } from "@/lib/security/rateLimit";

export const runtime = "nodejs";
export const maxDuration = 30;

const BUCKET = "voice-package-replies";
const MAX_FILE_BYTES = 4 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["audio/webm", "audio/mp4", "audio/ogg", "audio/mpeg"]);

const NOTIFICATION_EMAIL = "therealvallalhatatlan@gmail.com";

function escapeEmailHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatDuration(seconds: number) {
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}

function formatFileSize(bytes: number) {
  return bytes >= 1024 * 1024
    ? (bytes / (1024 * 1024)).toFixed(2) + " MB"
    : Math.max(1, Math.round(bytes / 1024)) + " KB";
}

async function getActivePackage(token: string) {
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) return null;
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const { data, error } = await supabaseAdmin()
    .from("voice_packages")
    .select("id,serial_number,title")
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

  let notificationSent = false;
  const resendApiKey = process.env.RESEND_API_KEY;
  const emailFrom = process.env.EMAIL_FROM;

  if (resendApiKey && emailFrom) {
    try {
      const { data: signed, error: signedError } = await db.storage
        .from(BUCKET)
        .createSignedUrl(storagePath, 7 * 24 * 60 * 60);

      if (signedError || !signed?.signedUrl) {
        throw new Error("A privát hangfájlhoz nem sikerült meghallgatási linket készíteni.");
      }

      const receivedAt = new Date(reply.created_at).toLocaleString("hu-HU", {
        timeZone: "Europe/Budapest",
        dateStyle: "long",
        timeStyle: "short",
      });
      const serial = String(packageRow.serial_number).padStart(3, "0");
      const packageTitle = String(packageRow.title || "Karácsonyi üzenet");
      const audioUrl = signed.signedUrl;
      const adminUrl = "https://vallalhatatlan.online/admin/csomagok";
      const giftUrl = "https://vallalhatatlan.online/karacsony/" + encodeURIComponent(token) + "/";
      const durationLabel = formatDuration(durationSeconds);
      const sizeLabel = formatFileSize(file.size);
      const formatLabel = file.type;

      const text = [
        "Új visszaüzenet érkezett V.-nek.",
        "",
        "Ajándék: #" + serial + " · " + packageTitle,
        "Beérkezett: " + receivedAt,
        "Felvétel hossza: " + durationLabel,
        "Fájlméret: " + sizeLabel,
        "Formátum: " + formatLabel,
        "",
        "Meghallgatás (7 napig érvényes privát link):",
        audioUrl,
        "",
        "Admin postaláda:",
        adminUrl,
        "",
        "Eredeti ajándékoldal:",
        giftUrl,
      ].join("\n");

      const html = [
        '<div style="font-family:Arial,sans-serif;color:#181818;line-height:1.55;max-width:640px">',
        '<h1 style="font-size:22px;margin:0 0 18px">Új visszaüzenet érkezett V.-nek.</h1>',
        '<p style="font-size:16px;margin:0 0 20px"><strong>#' + escapeEmailHtml(serial) + '</strong> · ' + escapeEmailHtml(packageTitle) + '</p>',
        '<table style="border-collapse:collapse;width:100%;margin-bottom:24px">',
        '<tr><td style="padding:8px 0;color:#666">Beérkezett</td><td style="padding:8px 0;text-align:right">' + escapeEmailHtml(receivedAt) + '</td></tr>',
        '<tr><td style="padding:8px 0;color:#666;border-top:1px solid #ddd">Felvétel hossza</td><td style="padding:8px 0;text-align:right;border-top:1px solid #ddd">' + escapeEmailHtml(durationLabel) + '</td></tr>',
        '<tr><td style="padding:8px 0;color:#666;border-top:1px solid #ddd">Fájlméret</td><td style="padding:8px 0;text-align:right;border-top:1px solid #ddd">' + escapeEmailHtml(sizeLabel) + '</td></tr>',
        '<tr><td style="padding:8px 0;color:#666;border-top:1px solid #ddd">Formátum</td><td style="padding:8px 0;text-align:right;border-top:1px solid #ddd">' + escapeEmailHtml(formatLabel) + '</td></tr>',
        '</table>',
        '<p style="margin:0 0 18px"><a href="' + escapeEmailHtml(audioUrl) + '" style="display:inline-block;background:#111;color:#fff;text-decoration:none;padding:13px 20px">HANGÜZENET MEGHALLGATÁSA</a></p>',
        '<p style="font-size:12px;color:#666;margin:0 0 24px">A privát meghallgatási link 7 napig érvényes.</p>',
        '<p style="margin:0 0 10px"><a href="' + escapeEmailHtml(adminUrl) + '">Megnyitás az admin postaládában</a></p>',
        '<p style="margin:0"><a href="' + escapeEmailHtml(giftUrl) + '">Eredeti ajándékoldal megnyitása</a></p>',
        '</div>',
      ].join("");

      const { error: emailError } = await new Resend(resendApiKey).emails.send({
        from: emailFrom,
        to: [NOTIFICATION_EMAIL],
        subject: "[Vállalhatatlan] Új hangüzenet · #" + serial,
        text,
        html,
      });

      if (emailError) throw emailError;
      notificationSent = true;
    } catch (emailError) {
      console.error(
        "[voice-package-reply] reply saved, but notification email failed",
        emailError instanceof Error ? emailError.message : "unknown email error",
      );
    }
  } else {
    console.error("[voice-package-reply] reply saved, but RESEND_API_KEY or EMAIL_FROM is missing");
  }

  return NextResponse.json(
    {
      ok: true,
      notificationSent,
      reply: { id: reply.id, created_at: reply.created_at },
    },
    { status: 201, headers: { "Cache-Control": "no-store" } },
  );
}
