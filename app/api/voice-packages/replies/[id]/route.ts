import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { getUserFromToken, isAdminEmail, parseBearerToken } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const token = parseBearerToken(request.headers);
  if (!token) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const user = await getUserFromToken(token);
  if (!user?.email || !isAdminEmail(user.email)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  const { data, error } = await supabaseAdmin()
    .from("voice_package_replies")
    .update({ status: "listened", listened_at: new Date().toISOString() })
    .eq("id", id)
    .select("id,status,listened_at")
    .maybeSingle();

  if (error) {
    console.error("[voice-package-replies] mark listened failed", error.message);
    return NextResponse.json({ error: "update_failed" }, { status: 500 });
  }
  if (!data) return NextResponse.json({ error: "not_found" }, { status: 404 });

  return NextResponse.json({ ok: true, reply: data });
}
