import { NextRequest, NextResponse } from "next/server";
import { getUserFromToken, isAdminEmail, parseBearerToken } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { RoomServiceClient } from "livekit-server-sdk";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SESSION_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type Provider = "youtube" | "soundcloud" | "mp3" | "spotify";

function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}

function cleanText(value: unknown, maxLength: number): string {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, maxLength);
}

function isSessionId(value: unknown): value is string {
  return typeof value === "string" && SESSION_ID_PATTERN.test(value);
}

function detectProvider(raw: unknown):
  | { provider: Provider; url: string; normalizedUrl: string; title: string; status: "queued" | "reference" }
  | null {
  if (typeof raw !== "string" || raw.length > 2048) return null;
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) return null;

  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  const cleanPath = parsed.pathname.replace(/\/+$/, "");

  if (host === "youtu.be" || host === "youtube.com" || host === "m.youtube.com" || host === "music.youtube.com") {
    let videoId = "";
    if (host === "youtu.be") videoId = cleanPath.split("/").filter(Boolean)[0] || "";
    else {
      videoId = parsed.searchParams.get("v") || "";
      if (!videoId) {
        const parts = cleanPath.split("/").filter(Boolean);
        if (parts.length >= 2 && ["embed", "shorts", "live", "v"].includes(parts[0])) videoId = parts[1];
      }
    }
    if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return null;
    const canonical = "https://www.youtube.com/watch?v=" + videoId;
    return { provider: "youtube", url: canonical, normalizedUrl: canonical, title: "YouTube-szám", status: "queued" };
  }

  if (host === "soundcloud.com" || host.endsWith(".soundcloud.com")) {
    const parts = cleanPath.split("/").filter(Boolean);
    // Accept a single track, not artist pages or multi-track playlists.
    if (parts.length !== 2 || parts[0].toLowerCase() === "sets") return null;
    const normalized = parsed.toString();
    return { provider: "soundcloud", url: normalized, normalizedUrl: normalized, title: "SoundCloud-szám", status: "queued" };
  }

  if (host === "open.spotify.com") {
    const parts = cleanPath.split("/").filter(Boolean);
    const trackIndex = parts[0]?.startsWith("intl-") ? 1 : 0;
    if (parts.length <= trackIndex + 1 || parts[trackIndex] !== "track" || !/^[A-Za-z0-9]+$/.test(parts[trackIndex + 1])) return null;
    const normalized = "https://open.spotify.com/track/" + parts[trackIndex + 1];
    return { provider: "spotify", url: normalized, normalizedUrl: normalized, title: "Spotify-ajánlás", status: "reference" };
  }

  if (cleanPath.toLowerCase().endsWith(".mp3")) {
    const normalized = parsed.toString();
    const encodedName = cleanPath.split("/").pop() || "MP3-szám";
    let title = encodedName;
    try { title = decodeURIComponent(encodedName); } catch { /* keep the original safe filename */ }
    return { provider: "mp3", url: normalized, normalizedUrl: normalized, title: title.slice(0, 120), status: "queued" };
  }

  return null;
}

async function resolveTrackTitle(
  detected: { provider: Provider; url: string; title: string },
  submittedTitle: string,
): Promise<string> {
  if (submittedTitle) return submittedTitle;
  if (detected.provider !== "youtube" && detected.provider !== "soundcloud") return detected.title;

  const endpoint = detected.provider === "youtube"
    ? "https://www.youtube.com/oembed"
    : "https://soundcloud.com/oembed";
  const metadataUrl = new URL(endpoint);
  metadataUrl.searchParams.set("url", detected.url);
  metadataUrl.searchParams.set("format", "json");

  try {
    const response = await fetch(metadataUrl, {
      method: "GET",
      cache: "no-store",
      signal: AbortSignal.timeout(2500),
      headers: { Accept: "application/json" },
    });
    if (!response.ok) return detected.title;
    const metadata = await response.json();
    const title = cleanText(metadata?.title, 90);
    const author = cleanText(metadata?.author_name, 28);
    if (!title) return detected.title;
    return (author && !title.toLocaleLowerCase().includes(author.toLocaleLowerCase())
      ? author + " · " + title
      : title).slice(0, 120);
  } catch {
    // Metadata lookup is best-effort; the link itself remains usable.
    return detected.title;
  }
}

async function isVerifiedLiveKitBallroomParticipant(userId: string): Promise<boolean> {
  const url = process.env.LIVEKIT_URL;
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  if (!url || !apiKey || !apiSecret) return false;

  try {
    // The browser connects over WSS, while the RoomServiceClient uses HTTPS.
    const serviceUrl = url.replace(/^wss:/i, "https:").replace(/^ws:/i, "http:");
    const service = new RoomServiceClient(serviceUrl, apiKey, apiSecret);
    const participants = await service.listParticipants("castle-foyer");
    const identityPrefix = "castle-" + userId + "-";
    return participants.some((participant) => {
      if (!participant.identity.startsWith(identityPrefix)) return false;
      try {
        const metadata = JSON.parse(participant.metadata || "{}");
        return metadata?.userId === userId && metadata?.room === "ballroom";
      } catch {
        return false;
      }
    });
  } catch (error) {
    console.error("[castle-music] Could not verify LiveKit Ballroom presence", error);
    return false;
  }
}

async function requireBallroomPresence(
  supabase: ReturnType<typeof supabaseAdmin>,
  userId: string,
  sessionId: string,
) {
  const cutoff = new Date(Date.now() - 60_000).toISOString();
  const { data, error } = await supabase
    .from("castle_music_presence")
    .select("user_id")
    .eq("user_id", userId)
    .eq("session_id", sessionId)
    .eq("room", "ballroom")
    .gt("last_seen", cutoff)
    .maybeSingle();

  if (error || !data) return false;
  return isVerifiedLiveKitBallroomParticipant(userId);
}

async function getSnapshot(userId: string) {
  const supabase = supabaseAdmin();
  const [stateResult, tracksResult, presenceResult] = await Promise.all([
    supabase.from("castle_music_state").select("current_track_id, started_at, is_playing, version").eq("room_key", "ballroom").maybeSingle(),
    supabase.from("castle_music_tracks").select("id, source, url, title, submitted_by, submitted_name, status, created_at, played_at").in("status", ["queued", "playing", "reference"]).order("created_at", { ascending: true }).limit(120),
    supabase.from("castle_music_presence").select("user_id").eq("room", "ballroom").gt("last_seen", new Date(Date.now() - 60_000).toISOString()),
  ]);

  if (stateResult.error || tracksResult.error || presenceResult.error) {
    throw new Error("A zenei állapot most nem olvasható.");
  }

  const tracks = tracksResult.data || [];
  const trackIds = tracks.map((track) => track.id);
  const currentTrackId = stateResult.data?.current_track_id || null;
  const [votesResult, skipResult] = await Promise.all([
    trackIds.length
      ? supabase.from("castle_music_votes").select("track_id, user_id, value").in("track_id", trackIds)
      : Promise.resolve({ data: [], error: null } as any),
    currentTrackId
      ? supabase.from("castle_music_skip_votes").select("user_id").eq("track_id", currentTrackId)
      : Promise.resolve({ data: [], error: null } as any),
  ]);

  if (votesResult.error || skipResult.error) {
    throw new Error("A zenei szavazatok most nem olvashatók.");
  }

  const voteRows = votesResult.data || [];
  const scoreByTrack: Record<string, number> = {};
  const myVoteByTrack: Record<string, number> = {};
  voteRows.forEach((vote: { track_id: string; user_id: string; value: number }) => {
    scoreByTrack[vote.track_id] = (scoreByTrack[vote.track_id] || 0) + vote.value;
    if (vote.user_id === userId) myVoteByTrack[vote.track_id] = vote.value;
  });

  const listenerIds = new Set((presenceResult.data || []).map((presence: { user_id: string }) => presence.user_id));
  const listenerCount = listenerIds.size;
  const requiredSkipVotes = Math.max(1, Math.floor(Math.max(listenerCount, 1) / 2) + 1);
  const skipVoteRows = skipResult.data || [];
  const activeSkipVoters = new Set(
    skipVoteRows
      .map((vote: { user_id: string }) => vote.user_id)
      .filter((voterId: string) => listenerIds.has(voterId)),
  );
  const skipVotes = activeSkipVoters.size;
  const hasVotedToSkip = activeSkipVoters.has(userId);

  const rawCurrentTrack = tracks.find((track) => track.id === currentTrackId) || null;
  const currentTrack = rawCurrentTrack
    ? { ...rawCurrentTrack, started_at: stateResult.data?.started_at || null }
    : null;
  const queue = tracks
    .filter((track) => track.status === "queued")
    .map((track) => ({
      ...track,
      vote_score: scoreByTrack[track.id] || 0,
      my_vote: myVoteByTrack[track.id] || 0,
    }))
    .sort((a, b) => b.vote_score - a.vote_score || new Date(a.created_at).getTime() - new Date(b.created_at).getTime());

  const references = tracks
    .filter((track) => track.status === "reference")
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .slice(0, 8);

  return {
    currentTrack,
    queue,
    references,
    listenerCount,
    skipVotes,
    requiredSkipVotes,
    hasVotedToSkip,
    serverNow: new Date().toISOString(),
    version: stateResult.data?.version || 0,
  };
}

export async function GET(request: NextRequest) {
  const bearer = parseBearerToken(request.headers);
  const user = bearer ? await getUserFromToken(bearer) : null;
  if (!user) return jsonError("A közös zenegéphez jelentkezz be újra.", 401);

  try {
    const snapshot = await getSnapshot(user.id);
    return NextResponse.json({ snapshot, isAdmin: isAdminEmail(user.email) }, { headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch (error) {
    console.error("[castle-music] snapshot failed", error);
    return jsonError("A zenei lista most nem érhető el. Próbáld újra.", 503);
  }
}

export async function POST(request: NextRequest) {
  const bearer = parseBearerToken(request.headers);
  const user = bearer ? await getUserFromToken(bearer) : null;
  if (!user) return jsonError("A közös zenegéphez jelentkezz be újra.", 401);

  let body: any;
  try {
    body = await request.json();
  } catch {
    return jsonError("Érvénytelen kérés.", 400);
  }

  const action = typeof body?.action === "string" ? body.action : "";
  const supabase = supabaseAdmin();
  const sessionId = body?.sessionId;

  // This action is authorized by the server-side ADMIN_EMAILS allowlist.
  // It intentionally bypasses listener quorum and room-presence checks.
  if (action === "admin_skip") {
    if (!isAdminEmail(user.email)) {
      return jsonError("Ehhez a művelethez admin jogosultság szükséges.", 403);
    }
    const trackId = typeof body?.trackId === "string" ? body.trackId : "";
    if (!SESSION_ID_PATTERN.test(trackId)) return jsonError("Érvénytelen szám.", 400);

    const { data, error } = await supabase.rpc("castle_music_admin_skip_track", {
      p_track_id: trackId,
    });
    if (error) {
      console.error("[castle-music] admin skip failed", error);
      return jsonError("Az admin átugrás most nem sikerült.", 503);
    }

    try {
      const snapshot = await getSnapshot(user.id);
      return NextResponse.json({ ok: true, result: data, snapshot }, { headers: { "Cache-Control": "no-store, max-age=0" } });
    } catch (snapshotError) {
      console.error("[castle-music] admin skip snapshot failed", snapshotError);
      return NextResponse.json({ ok: true, result: data }, { headers: { "Cache-Control": "no-store" } });
    }
  }

  if (action === "heartbeat") {
    if (!isSessionId(sessionId)) return jsonError("Érvénytelen munkamenet.", 400);
    if (!(await isVerifiedLiveKitBallroomParticipant(user.id))) {
      return jsonError("A zenei jelenléthez ténylegesen a Bálteremben kell tartózkodnod.", 409);
    }
    const displayName = cleanText(body?.displayName, 22);
    if (displayName.length < 2) return jsonError("A becenév legalább két karakter legyen.", 400);
    const { error } = await supabase.from("castle_music_presence").upsert({
      user_id: user.id,
      session_id: sessionId,
      room: "ballroom",
      display_name: displayName,
      last_seen: new Date().toISOString(),
    }, { onConflict: "user_id,session_id" });
    if (error) {
      console.error("[castle-music] heartbeat failed", error);
      return jsonError("A Bálterem jelenlétét nem sikerült frissíteni.", 503);
    }
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  }

  if (action === "leave") {
    if (!isSessionId(sessionId)) return jsonError("Érvénytelen munkamenet.", 400);
    const { error } = await supabase.from("castle_music_presence")
      .delete()
      .eq("user_id", user.id)
      .eq("session_id", sessionId);
    if (error) console.warn("[castle-music] presence cleanup failed", error);
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  }

  if (!isSessionId(sessionId)) return jsonError("Érvénytelen munkamenet. Frissítsd a Báltermet.", 400);
  if (!(await requireBallroomPresence(supabase, user.id, sessionId))) {
    return jsonError("A szavazáshoz és beküldéshez előbb lépj be a Bálterembe.", 409);
  }

  let result: unknown = null;

  if (action === "submit") {
    const detected = detectProvider(body?.url);
    if (!detected) {
      return jsonError("Ezt a linket nem ismerem fel. YouTube-, SoundCloud-, Spotify-track vagy közvetlen HTTPS MP3-linket adj meg.", 400);
    }

    const titleInput = cleanText(body?.title, 120);
    const title = await resolveTrackTitle(detected, titleInput);
    const submittedName = cleanText(body?.displayName, 22) || "Vendég";

    const { count: recentCount, error: recentError } = await supabase
      .from("castle_music_tracks")
      .select("id", { count: "exact", head: true })
      .eq("submitted_by", user.id)
      .gt("created_at", new Date(Date.now() - 5 * 60_000).toISOString());
    if (recentError) return jsonError("A beküldési korlát ellenőrzése most nem sikerült.", 503);
    if ((recentCount || 0) >= 5) return jsonError("Öt percen belül legfeljebb öt zenét küldhetsz be.", 429);

    if (detected.status === "queued") {
      const { count: queuedCount, error: queuedError } = await supabase
        .from("castle_music_tracks")
        .select("id", { count: "exact", head: true })
        .eq("submitted_by", user.id)
        .eq("status", "queued");
      if (queuedError) return jsonError("A várólista ellenőrzése most nem sikerült.", 503);
      if ((queuedCount || 0) >= 3) return jsonError("Egyszerre legfeljebb három zenéd lehet a várólistán.", 429);
    }

    const { data: inserted, error: insertError } = await supabase
      .from("castle_music_tracks")
      .insert({
        source: detected.provider,
        url: detected.url,
        normalized_url: detected.normalizedUrl,
        title,
        submitted_by: user.id,
        submitted_name: submittedName.length >= 2 ? submittedName : "Vendég",
        status: detected.status,
      })
      .select("id, source, status")
      .single();

    if (insertError) {
      if (insertError.code === "23505") return jsonError("Ez a szám már szerepel a közös listában.", 409);
      console.error("[castle-music] track insert failed", insertError);
      return jsonError("A zenét most nem sikerült beküldeni.", 503);
    }

    if (inserted.status === "queued") {
      const { error: startError } = await supabase.rpc("castle_music_start_next");
      if (startError) {
        console.error("[castle-music] start next failed", startError);
        return jsonError("A zenét elmentettük, de a lejátszás indítása most nem sikerült.", 503);
      }
    } else {
      result = { referenceOnly: true, message: "A Spotify-link ajánlásként elmentve. A közös automatikus lejátszásban Spotify-tartalom nem indítható." };
    }
  } else if (action === "vote") {
    const trackId = typeof body?.trackId === "string" ? body.trackId : "";
    const value = Number(body?.value);
    if (!SESSION_ID_PATTERN.test(trackId) || ![-1, 0, 1].includes(value)) return jsonError("Érvénytelen szavazat.", 400);

    const { data: target, error: targetError } = await supabase
      .from("castle_music_tracks")
      .select("id")
      .eq("id", trackId)
      .eq("status", "queued")
      .maybeSingle();
    if (targetError || !target) return jsonError("Ez a szám már nem várakozik a listában.", 409);

    if (value === 0) {
      const { error } = await supabase.from("castle_music_votes").delete().eq("track_id", trackId).eq("user_id", user.id);
      if (error) return jsonError("A szavazatot most nem sikerült visszavonni.", 503);
    } else {
      const { error } = await supabase.from("castle_music_votes").upsert({
        track_id: trackId,
        user_id: user.id,
        value,
        updated_at: new Date().toISOString(),
      }, { onConflict: "track_id,user_id" });
      if (error) return jsonError("A szavazatot most nem sikerült rögzíteni.", 503);
    }
  } else if (action === "skip") {
    const trackId = typeof body?.trackId === "string" ? body.trackId : "";
    if (!SESSION_ID_PATTERN.test(trackId)) return jsonError("Érvénytelen szám.", 400);
    const { data, error } = await supabase.rpc("castle_music_cast_skip_vote", {
      p_track_id: trackId,
      p_user_id: user.id,
      p_session_id: sessionId,
    });
    if (error) {
      if (String(error.message || "").includes("NOT_IN_BALLROOM")) return jsonError("A szavazathoz maradj a Bálteremben.", 409);
      if (String(error.message || "").includes("TRACK_NOT_PLAYING")) return jsonError("Ez a szám már nem szól.", 409);
      if (String(error.message || "").includes("TRACK_NOT_FINISHED")) return jsonError("A szám még nem ért véget.", 409);
      console.error("[castle-music] skip vote failed", error);
      return jsonError("Az átugrási szavazatot most nem sikerült leadni.", 503);
    }
    result = data;
  } else if (action === "advance") {
    const trackId = typeof body?.trackId === "string" ? body.trackId : "";
    if (!SESSION_ID_PATTERN.test(trackId)) return jsonError("Érvénytelen szám.", 400);
    const { data, error } = await supabase.rpc("castle_music_advance_track", {
      p_track_id: trackId,
      p_user_id: user.id,
      p_session_id: sessionId,
    });
    if (error) {
      if (String(error.message || "").includes("NOT_IN_BALLROOM")) return jsonError("A lejátszáshoz maradj a Bálteremben.", 409);
      console.error("[castle-music] advance failed", error);
      return jsonError("A következő szám indítása most nem sikerült.", 503);
    }
    result = data;
  } else {
    return jsonError("Ismeretlen művelet.", 400);
  }

  try {
    const snapshot = await getSnapshot(user.id);
    return NextResponse.json({ ok: true, result, snapshot }, { headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch (error) {
    console.error("[castle-music] post-action snapshot failed", error);
    return NextResponse.json({ ok: true, result }, { headers: { "Cache-Control": "no-store" } });
  }
}
