import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { checkRateLimit, getClientIp } from "@/lib/security/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BUCKET = "castle-avatars";
const MAX_FILE_SIZE = 1024 * 1024;
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

function detectImageType(bytes: Uint8Array): { mime: string; extension: string } | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mime: "image/jpeg", extension: "jpg" };
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) {
    return { mime: "image/png", extension: "png" };
  }
  if (
    bytes.length >= 12 &&
    String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
    String.fromCharCode(...bytes.slice(8, 12)) === "WEBP"
  ) {
    return { mime: "image/webp", extension: "webp" };
  }
  return null;
}

export async function POST(request: NextRequest) {
  const rate = checkRateLimit("castle-avatar-upload:" + getClientIp(request), 6, 10 * 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Túl sok képfeltöltés. Próbáld újra később." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds), "Cache-Control": "no-store" } },
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: "Nem sikerült beolvasni a képet." }, { status: 400 });
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Válassz ki egy képet." }, { status: 400 });
  }
  if (file.size <= 0 || file.size > MAX_FILE_SIZE) {
    return NextResponse.json({ error: "A tömörített kép legfeljebb 1 MB lehet." }, { status: 413 });
  }
  if (!ALLOWED_TYPES.has(file.type.toLowerCase())) {
    return NextResponse.json({ error: "JPG, PNG vagy WebP képet tölthetsz fel." }, { status: 415 });
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const detected = detectImageType(bytes);
  if (!detected || detected.mime !== file.type.toLowerCase()) {
    return NextResponse.json({ error: "A fájl tartalma nem egyezik a képformátummal." }, { status: 415 });
  }

  const db = supabaseAdmin();
  const filename = randomUUID() + "." + detected.extension;
  const deleteToken = randomBytes(32).toString("hex");
  const deleteTokenHash = createHash("sha256").update(deleteToken).digest("hex");
  const { data, error } = await db.storage.from(BUCKET).upload(filename, Buffer.from(bytes), {
    contentType: detected.mime,
    cacheControl: "31536000",
    upsert: false,
  });

  if (error || !data) {
    console.error("[castle/avatar] upload failed", error);
    return NextResponse.json({ error: "A képet nem sikerült feltölteni. Próbáld újra." }, { status: 500 });
  }

  const { error: recordError } = await db.from("castle_avatar_assets").insert({
    filename: data.path,
    delete_token_hash: deleteTokenHash,
  });
  if (recordError) {
    await db.storage.from(BUCKET).remove([data.path]);
    console.error("[castle/avatar] could not store deletion key", recordError);
    return NextResponse.json({ error: "Az avatár mentése nem sikerült. Próbáld újra." }, { status: 500 });
  }

  return NextResponse.json(
    { avatarUrl: "/api/castle/avatar/" + data.path, deleteToken },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}

export async function DELETE(request: NextRequest) {
  const rate = checkRateLimit("castle-avatar-delete:" + getClientIp(request), 12, 10 * 60_000);
  if (!rate.allowed) {
    return NextResponse.json({ error: "Túl sok törlési kérés. Próbáld újra később." }, {
      status: 429,
      headers: { "Retry-After": String(rate.retryAfterSeconds), "Cache-Control": "no-store" },
    });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Érvénytelen kérés." }, { status: 400 });
  }

  const avatarUrl = body && typeof body === "object" && "avatarUrl" in body
    ? (body as { avatarUrl?: unknown }).avatarUrl
    : undefined;
  const deleteToken = body && typeof body === "object" && "deleteToken" in body
    ? (body as { deleteToken?: unknown }).deleteToken
    : undefined;

  if (typeof avatarUrl !== "string" || typeof deleteToken !== "string" || !/^[0-9a-f]{64}$/i.test(deleteToken)) {
    return NextResponse.json({ error: "Hiányzó törlési azonosító." }, { status: 400 });
  }

  const match = avatarUrl.match(/^\/api\/castle\/avatar\/([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(?:jpg|png|webp))$/i);
  if (!match) return NextResponse.json({ error: "Érvénytelen avatárhivatkozás." }, { status: 400 });

  const filename = match[1];
  const db = supabaseAdmin();
  const { data: asset, error: lookupError } = await db
    .from("castle_avatar_assets")
    .select("delete_token_hash")
    .eq("filename", filename)
    .maybeSingle();

  if (lookupError || !asset) {
    return NextResponse.json({ error: "Az avatár már nem található." }, { status: 404 });
  }

  const suppliedHash = createHash("sha256").update(deleteToken).digest();
  const storedHash = Buffer.from(asset.delete_token_hash, "hex");
  if (storedHash.length !== suppliedHash.length || !timingSafeEqual(storedHash, suppliedHash)) {
    return NextResponse.json({ error: "A törlési azonosító nem érvényes." }, { status: 403 });
  }

  const { error: removeError } = await db.storage.from(BUCKET).remove([filename]);
  if (removeError) {
    console.error("[castle/avatar] storage delete failed", removeError);
    return NextResponse.json({ error: "A képfájlt nem sikerült törölni." }, { status: 500 });
  }

  const { error: rowError } = await db.from("castle_avatar_assets").delete().eq("filename", filename);
  if (rowError) console.error("[castle/avatar] deletion record cleanup failed", rowError);

  return NextResponse.json({ success: true }, { headers: { "Cache-Control": "no-store" } });
}
