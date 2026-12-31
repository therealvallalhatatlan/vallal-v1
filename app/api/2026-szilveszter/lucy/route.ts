import { NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { guardWriteOperation } from "@/lib/systemGuard";

const ROOM_ID = "szilveszter-2026";
const LUCY_NAME = "Lucy";
const MAX_BODY_LENGTH = 200;

function isAuthorized(request: Request) {
  const secret = process.env.LUCY_CHAT_SECRET;
  const provided = request.headers.get("x-lucy-secret");
  if (!secret || !provided) return false;
  const expected = Buffer.from(secret);
  const actual = Buffer.from(provided);
  if (expected.length !== actual.length) return false;
  return timingSafeEqual(expected, actual);
}

export async function POST(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  const blocked = await guardWriteOperation(request as any);
  if (blocked) return blocked;

  let payload: { action?: unknown; body?: unknown };
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400 });
  }

  try {
    if (payload.action === "cleanup") {
      const { data, error } = await supabaseAdmin
        .from("live_chat_messages")
        .delete()
        .eq("room_id", ROOM_ID)
        .select("id");
      if (error) throw error;
      return NextResponse.json({ ok: true, deleted: data?.length ?? 0 });
    }

    if (payload.action === "message") {
      const body = typeof payload.body === "string" ? payload.body.trim() : "";
      if (!body || body.length > MAX_BODY_LENGTH) {
        return NextResponse.json({ ok: false, error: "invalid_body" }, { status: 400 });
      }
      const { data, error } = await supabaseAdmin
        .from("live_chat_messages")
        .insert({
          room_id: ROOM_ID,
          display_name: LUCY_NAME,
          sender_role: "broadcaster",
          body,
        })
        .select("id,room_id,display_name,sender_role,body,created_at")
        .single();
      if (error || !data) throw error || new Error("lucy_insert_failed");
      return NextResponse.json({ ok: true, message: data });
    }

    return NextResponse.json({ ok: false, error: "unknown_action" }, { status: 400 });
  } catch (error) {
    console.error("[lucy-live] failed", error);
    return NextResponse.json({ ok: false, error: "lucy_failed" }, { status: 500 });
  }
}
