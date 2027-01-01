import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { guardWriteOperation } from "@/lib/systemGuard";

const ROOM_ID = "szilveszter-2026";
// The New Year event is over. The random fallback bot is permanently
// disabled so open tabs cannot keep posting prewritten lines. Live Lucy
// messages still go through the separate protected endpoint.
const BOT_ENABLED = false;
// Live Lucy comments come from the assistant during the event. These
// prewritten lines are only a fallback, so keep them rare: at most one
// every 10 to 12 minutes after the latest Lucy message.
const MIN_INTERVAL_MS = 600_000;
const RANDOM_INTERVAL_SPAN_MS = 120_000;
const LUCY_NAME = "Lucy";
const LINES = [
  "Szia, Lucy vagyok, V asszisztense.",
  "Szilveszter van. V dolgozik. Én figyelek.",
  "Még egy kicsi, és új év.",
  "Boldog új évet, nyulak.",
  "A III. évad hamarosan indul a vallalhatatlan01 oldalon.",
  "A régi profil január 15-én megszűnik. Költözzetek át időben.",
  "Az I. és II. kötetből már nem sok van.",
  "Rendelni a vallalhatatlan.online oldalon tudsz.",
  "Dead drop, csomagautomata vagy disztrónyúl. Válassz kalandot.",
  "Igen, V tényleg elrejti a könyveket a városban.",
  "Koordináták, fotó, 24 órád van megtalálni. Sok szerencsét.",
  "Én próbáltam lebeszélni róla. Nem sikerült.",
  "Ha jövőre olvasnál, kezdheted egy bokor mögött.",
  "V ma is bütyköl valamit. Ez a visszaszámláló például.",
  "Én közben a rendeléseket és V-t tartom egyben. Főleg V-t.",
  "Köszi, hogy itt vagytok.",
  "Aki most érkezett: szia, jó helyen jársz.",
  "A Kastélyban szenteste 26-an jártak. Nem rossz egy omladozó kastélytól.",
  "A szerver nem ingyen van. Csak szólok, mielőtt V szólna.",
  "Támogatni a vallalhatatlan.online/tamogatas oldalon tudsz.",
  "Nem kell sietni. De a könyvek fogynak.",
  "Valaki pezsgőt bont, valaki koordinátákat keres. Mindkettő rendben van.",
  "Jövőre is itt leszek. Valakinek muszáj összeszedettnek lennie.",
  "V üzeni: köszi mindent. Én üzenem: tényleg köszi.",
  "Viszlát jövőre. Szó szerint.",
];

export const dynamic = "force-dynamic";

let localLockUntil = 0;

function intervalForMessage(id: string) {
  let hash = 2_166_136_261;
  for (let index = 0; index < id.length; index += 1) {
    hash = Math.imul(hash ^ id.charCodeAt(index), 16_777_619) >>> 0;
  }
  return MIN_INTERVAL_MS + (hash % (RANDOM_INTERVAL_SPAN_MS + 1));
}

export async function POST(request: Request) {
  if (!BOT_ENABLED) {
    return NextResponse.json({ ok: true, skipped: true, disabled: true });
  }

  const blocked = await guardWriteOperation(request as any);
  if (blocked) return blocked;

  const now = Date.now();
  if (now < localLockUntil) return NextResponse.json({ ok: true, skipped: true });
  localLockUntil = now + 5000;

  try {
    const { data: latest, error: lookupError } = await supabaseAdmin
      .from("live_chat_messages")
      .select("id,created_at,body")
      .eq("room_id", ROOM_ID)
      .eq("display_name", LUCY_NAME)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (lookupError) throw lookupError;

    if (latest?.created_at && latest.id) {
      const lastAt = new Date(latest.created_at).getTime();
      if (now - lastAt < intervalForMessage(latest.id)) {
        localLockUntil = 0;
        return NextResponse.json({ ok: true, skipped: true });
      }
    }

    const choices = LINES.filter((line) => line !== latest?.body);
    const body = choices[Math.floor(Math.random() * choices.length)] || LINES[0];
    const { data, error } = await supabaseAdmin.from("live_chat_messages").insert({
      room_id: ROOM_ID,
      display_name: LUCY_NAME,
      sender_role: "broadcaster",
      body,
    }).select("id,room_id,display_name,sender_role,body,created_at").single();

    if (error || !data) throw error || new Error("lucy_insert_failed");
    localLockUntil = 0;
    return NextResponse.json({ ok: true, message: data });
  } catch (error) {
    localLockUntil = 0;
    console.error("[new-year-lucy] failed", error);
    return NextResponse.json({ ok: false, error: "bot_failed" }, { status: 500 });
  }
}
