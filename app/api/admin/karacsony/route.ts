import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { getUserFromToken, parseBearerToken, isAdminEmail } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const token = parseBearerToken(request.headers);
  if (!token) return NextResponse.json({ error: "Nincs hozzáférés." }, { status: 401 });

  const user = await getUserFromToken(token);
  if (!user || !isAdminEmail(user.email)) {
    return NextResponse.json({ error: "Ez az oldal admin hozzáférést igényel." }, { status: 403 });
  }

  const db = supabaseAdmin();
  const [countResult, rowsResult] = await Promise.all([
    db.from("event_registrations")
      .select("id", { count: "exact", head: true })
      .eq("event_slug", "karacsony-2026")
      .eq("status", "registered"),
    db.from("event_registrations")
      .select("id,nickname,email,interests,arrival_mode,party_size,public_name,status,invite_code,created_at,confirmation_sent_at,notification_sent_at")
      .eq("event_slug", "karacsony-2026")
      .order("created_at", { ascending: false })
      .limit(1000),
  ]);

  if (rowsResult.error) {
    console.error("[admin/karacsony] registration query failed", rowsResult.error);
    return NextResponse.json({ error: "Nem sikerült lekérni a jelentkezéseket." }, { status: 500 });
  }

  return NextResponse.json({
    count: countResult.count ?? 0,
    registrations: rowsResult.data ?? [],
  }, { headers: { "Cache-Control": "no-store" } });
}
