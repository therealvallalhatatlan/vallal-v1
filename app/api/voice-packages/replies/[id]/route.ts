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

export async function DELETE(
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

  const db = supabaseAdmin();
  const { data: reply, error: lookupError } = await db
    .from("voice_package_replies")
    .select("id,storage_path")
    .eq("id", id)
    .maybeSingle();

  if (lookupError) {
    console.error("[voice-package-replies] delete lookup failed", lookupError.message);
    return NextResponse.json({ error: "lookup_failed" }, { status: 500 });
  }
  if (!reply) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const { error: storageError } = await db.storage
    .from("voice-package-replies")
    .remove([reply.storage_path]);

  if (storageError) {
    console.error("[voice-package-replies] storage delete failed", storageError.message);
    return NextResponse.json({ error: "storage_delete_failed" }, { status: 502 });
  }

  const { error: deleteError } = await db
    .from("voice_package_replies")
    .delete()
    .eq("id", id);

  if (deleteError) {
    console.error("[voice-package-replies] row delete failed after storage removal", deleteError.message);
    return NextResponse.json({ error: "row_delete_failed" }, { status: 500 });
  }

  return NextResponse.json({ ok: true, deleted: id });
}
