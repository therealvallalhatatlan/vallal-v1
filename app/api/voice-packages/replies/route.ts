import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { getUserFromToken, isAdminEmail, parseBearerToken } from "@/lib/auth";

export const dynamic = "force-dynamic";
const BUCKET = "voice-package-replies";

async function requireAdmin(request: Request) {
  const token = parseBearerToken(request.headers);
  if (!token) return null;
  const user = await getUserFromToken(token);
  return user?.email && isAdminEmail(user.email) ? user : null;
}

export async function GET(request: Request) {
  const user = await requireAdmin(request);
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const db = supabaseAdmin();
  const { data: replies, error } = await db
    .from("voice_package_replies")
    .select("id,package_id,storage_path,content_type,duration_seconds,file_size_bytes,status,created_at,listened_at")
    .order("created_at", { ascending: false });

  if (error) {
    console.error("[voice-package-replies] list failed", error.message);
    return NextResponse.json({ error: "database_error" }, { status: 500 });
  }

  const packageIds = [...new Set((replies || []).map(reply => reply.package_id))];
  const packageMap = new Map<string, { serial_number: number; title: string }>();

  if (packageIds.length) {
    const { data: packages, error: packageError } = await db
      .from("voice_packages")
      .select("id,serial_number,title")
      .in("id", packageIds);
    if (packageError) {
      console.error("[voice-package-replies] package lookup failed", packageError.message);
      return NextResponse.json({ error: "database_error" }, { status: 500 });
    }
    for (const item of packages || []) {
      packageMap.set(item.id, { serial_number: item.serial_number, title: item.title });
    }
  }

  const result = await Promise.all((replies || []).map(async reply => {
    const { data: signed, error: signedError } = await db.storage
      .from(BUCKET)
      .createSignedUrl(reply.storage_path, 60 * 60);
    if (signedError) {
      console.error("[voice-package-replies] signing failed", signedError.message);
    }
    return {
      ...reply,
      package: packageMap.get(reply.package_id) || null,
      audio_url: signed?.signedUrl || null,
    };
  }));

  return NextResponse.json({ replies: result }, { headers: { "Cache-Control": "no-store" } });
}
