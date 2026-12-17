import { NextResponse } from "next/server";
import { randomBytes, createHash } from "node:crypto";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { attachPackageQrUrls, storePackageQrToken } from "@/lib/voicePackageQr";
import { getUserFromToken, isAdminEmail, parseBearerToken } from "@/lib/auth";

export const runtime = "nodejs";
export const maxDuration = 60;

async function requireAdmin(request: Request) {
  const token = parseBearerToken(request.headers);
  if (!token) return null;
  const user = await getUserFromToken(token);
  return user?.email && isAdminEmail(user.email) ? user : null;
}

export async function GET(request: Request) {
  const user = await requireAdmin(request);
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { data, error } = await supabaseAdmin()
    .from("voice_packages")
    .select("id,serial_number,title,status,created_at")
    .order("serial_number", { ascending: true });
  if (error) return NextResponse.json({ error: "database_error" }, { status: 500 });
  try {
    const packages = await attachPackageQrUrls(data || [], new URL(request.url).origin);
    return NextResponse.json({ packages });
  } catch (qrError) {
    console.error("[voice-packages] QR registry lookup failed", qrError instanceof Error ? qrError.message : "unknown error");
    return NextResponse.json({ error: "A QR-kódok listázása nem sikerült." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const user = await requireAdmin(request);
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  try {
    const form = await request.formData();
    const file = form.get("audio");
    const title = String(form.get("title") || "Karácsonyi üzenet").trim().slice(0, 120);
    if (!(file instanceof File) || file.size < 1 || file.size > 50 * 1024 * 1024) {
      return NextResponse.json({ error: "MP3 fájl szükséges, maximum 50 MB." }, { status: 400 });
    }
    const allowed = ["audio/mpeg", "audio/mp3", "audio/mp4", "audio/x-m4a", "audio/aac"];
    if (!allowed.includes(file.type) && !/\.(mp3|m4a|aac)$/i.test(file.name)) {
      return NextResponse.json({ error: "Nem támogatott hangformátum." }, { status: 400 });
    }

    const token = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const ext = /\.m4a$/i.test(file.name) ? "m4a" : /\.aac$/i.test(file.name) ? "aac" : "mp3";
    const pathname = `voice-packages/${Date.now()}-${randomBytes(6).toString("hex")}.${ext}`;
    const blobResponse = await fetch(`https://blob.vercel-storage.com/${pathname}`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${process.env.BLOB_READ_WRITE_TOKEN}`,
        "x-api-version": "7",
        "x-content-type": file.type || "audio/mpeg",
        "x-add-random-suffix": "0",
      },
      body: file,
    });
    if (!blobResponse.ok) {
      const detail = await blobResponse.text();
      console.error("[voice-packages] Blob upload failed", blobResponse.status, detail.slice(0, 500));
      return NextResponse.json({ error: "A hangfájl feltöltése a tárhelyre nem sikerült." }, { status: 502 });
    }
    const blob = await blobResponse.json() as { url: string };

    const { data, error } = await supabaseAdmin()
      .from("voice_packages")
      .insert({ title: title || "Karácsonyi üzenet", token_hash: tokenHash, blob_url: blob.url, content_type: file.type || "audio/mpeg" })
      .select("id,serial_number,title,status,created_at")
      .single();

    if (error) {
      console.error("[voice-packages] database insert failed", error.message);
      return NextResponse.json({ error: "A csomag mentése nem sikerült." }, { status: 500 });
    }

    let qrPersisted = false;
    try {
      await storePackageQrToken(data.id, token);
      qrPersisted = true;
    } catch (qrError) {
      console.error("[voice-packages] QR token persistence failed", qrError instanceof Error ? qrError.message : "unknown error");
    }

    return NextResponse.json({
      package: data,
      token,
      url: new URL(request.url).origin + "/karacsony/" + token + "/",
      qrPersisted,
    }, { status: 201 });
  } catch (error) {
    console.error("[voice-packages] create failed", error);
    return NextResponse.json({ error: "A feltöltés nem sikerült." }, { status: 500 });
  }
}
