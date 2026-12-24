import { randomUUID } from "node:crypto";
import { AccessToken, TrackSource } from "livekit-server-sdk";
import { NextRequest, NextResponse } from "next/server";
import { getUserFromToken, parseBearerToken } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CASTLE_ROOM = "castle-foyer";
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT = 18;
const requestsByIp = new Map<string, { count: number; resetAt: number }>();

function cleanName(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u001f<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 22);
}

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const current = requestsByIp.get(ip);
  if (!current || current.resetAt <= now) {
    requestsByIp.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return false;
  }
  current.count += 1;
  return current.count > RATE_LIMIT;
}

export async function POST(request: NextRequest) {
  const bearer = parseBearerToken(request.headers);
  const user = bearer ? await getUserFromToken(bearer) : null;
  if (!user) {
    return NextResponse.json({ error: "A kastélyba való belépéshez jelentkezz be." }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Érvénytelen kérés." }, { status: 400 });
  }

  const displayName = cleanName(
    body && typeof body === "object" && "displayName" in body
      ? (body as { displayName?: unknown }).displayName
      : "",
  );

  if (displayName.length < 2) {
    return NextResponse.json({ error: "Adj meg legalább két karakteres becenevet." }, { status: 400 });
  }

  const forwardedFor = request.headers.get("x-forwarded-for");
  const ip = request.headers.get("x-real-ip") || forwardedFor?.split(",")[0]?.trim() || "unknown";
  if (isRateLimited(ip)) {
    return NextResponse.json({ error: "Túl sok csatlakozási kérés. Próbáld újra egy perc múlva." }, { status: 429 });
  }

  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  const wsUrl = process.env.LIVEKIT_URL;

  if (!apiKey || !apiSecret || !wsUrl) {
    console.error("[castle] LiveKit environment is not configured.");
    return NextResponse.json({ error: "A közös kastélykapcsolat nincs konfigurálva." }, { status: 503 });
  }

  try {
    // Bind the ephemeral LiveKit identity to the authenticated Supabase user.
    // The suffix keeps concurrent browser sessions unique; the prefix lets
    // server-side music endpoints verify an actual, connected Ballroom guest.
    const identity = "castle-" + user.id + "-" + randomUUID();
    const accessToken = new AccessToken(apiKey, apiSecret, {
      identity,
      name: displayName,
      ttl: "4h",
      metadata: JSON.stringify({ userId: user.id, room: "foyer" }),
    });

    accessToken.addGrant({
      roomJoin: true,
      room: CASTLE_ROOM,
      canSubscribe: true,
      canPublish: true,
      canPublishSources: [TrackSource.MICROPHONE],
      canPublishData: true,
      canUpdateOwnMetadata: true,
    });

    const token = await accessToken.toJwt();
    return NextResponse.json(
      { token, wsUrl, room: CASTLE_ROOM, identity, displayName },
      { headers: { "Cache-Control": "no-store, max-age=0" } },
    );
  } catch (error) {
    console.error("[castle] Could not issue LiveKit guest token.", error);
    return NextResponse.json({ error: "A vendégkapcsolat előkészítése nem sikerült." }, { status: 500 });
  }
}
