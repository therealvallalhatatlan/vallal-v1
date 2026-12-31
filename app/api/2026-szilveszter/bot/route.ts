import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { guardWriteOperation } from "@/lib/systemGuard";

const ROOM_ID = "szilveszter-2026";
const MIN_INTERVAL_MS = 32_000;
const LINES = [
  { name: "nyul_404", body: "A rendszer újraindításra kész. Ne aggódj, most sem lesz jobb." },
  { name: "v_core", body: "Emlékeztető: az előző évet sem értetted, ez sem lesz másképp." },
  { name: "isu.bot", body: "Isu itt. Még egy kör? A valóság már úgyis szét van csúszva." },
  { name: "megfigyelo", body: "Érdekes. Mindenki új évet akar, de senki nem kérdezte meg az időt." },
  { name: "rendszer", body: "FIGYELEM: a remény automatikus megújítása sikertelen." },
  { name: "nyul_404", body: "A múlt mentése nem sikerült. A hibát nem tekintjük hibának." },
  { name: "v_core", body: "Aki még ébren van, az már hivatalosan is a rendszer része." },
  { name: "isu.bot", body: "Boldog új évet majd akkor, ha tényleg megérkezett." },
  { name: "megfigyelo", body: "A visszaszámlálás alatt mindenki egy kicsit pontosabbnak tűnik." },
];
let localLockUntil = 0;

export async function POST(request: Request) {
  const blocked = await guardWriteOperation(request as any);
  if (blocked) return blocked;
  const now = Date.now();
  if (now < localLockUntil) return NextResponse.json({ ok: true, skipped: true });
  localLockUntil = now + 5000;
  try {
    const { data: latest, error: lookupError } = await supabaseAdmin
      .from("live_chat_messages")
      .select("display_name,created_at")
      .eq("room_id", ROOM_ID)
      .in("display_name", LINES.map((line) => line.name))
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (lookupError) throw lookupError;
    const lastAt = latest?.created_at ? new Date(latest.created_at).getTime() : 0;
    if (lastAt && now - lastAt < MIN_INTERVAL_MS) {
      localLockUntil = 0;
      return NextResponse.json({ ok: true, skipped: true });
    }
    const choices = LINES.filter((line) => line.name !== latest?.display_name);
    const selected = choices[Math.floor(Math.random() * choices.length)] || LINES[0];
    const { data, error } = await supabaseAdmin.from("live_chat_messages").insert({
      room_id: ROOM_ID,
      display_name: selected.name,
      sender_role: "broadcaster",
      body: selected.body,
    }).select("id,room_id,display_name,sender_role,body,created_at").single();
    if (error || !data) throw error || new Error("bot_insert_failed");
    localLockUntil = 0;
    return NextResponse.json({ ok: true, message: data });
  } catch (error) {
    localLockUntil = 0;
    console.error("[new-year-bot] failed", error);
    return NextResponse.json({ ok: false, error: "bot_failed" }, { status: 500 });
  }
}
