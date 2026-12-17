import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { attachPackageQrUrls, ensurePackageQrToken } from "@/lib/voicePackageQr";
import { getUserFromToken, isAdminEmail, parseBearerToken } from "@/lib/auth";

export const runtime = "nodejs";
export const maxDuration = 60;

async function requireAdmin(request: Request) {
  const token = parseBearerToken(request.headers);
  if (!token) return null;
  const user = await getUserFromToken(token);
  return user?.email && isAdminEmail(user.email) ? user : null;
}

export async function POST(request: Request) {
  const user = await requireAdmin(request);
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  try {
    const db = supabaseAdmin();
    const { data, error } = await db
      .from("voice_packages")
      .select("id,serial_number,title,status,created_at")
      .eq("status", "active")
      .order("serial_number", { ascending: true });

    if (error) {
      console.error("[voice-packages/qr] package lookup failed", error.message);
      return NextResponse.json({ error: "A csomaglista nem tölthető be." }, { status: 500 });
    }

    for (const item of data || []) {
      await ensurePackageQrToken(item.id);
    }

    const packages = await attachPackageQrUrls(data || [], new URL(request.url).origin);
    return NextResponse.json({ packages });
  } catch (error) {
    console.error("[voice-packages/qr] ensure failed", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "A QR-kódok előkészítése nem sikerült." }, { status: 500 });
  }
}
