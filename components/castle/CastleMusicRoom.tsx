"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowDown,
  ArrowUp,
  ExternalLink,
  Link2,
  ListMusic,
  Music2,
  Plus,
  Radio,
  SkipForward,
  Volume2,
} from "lucide-react";
import { createClient } from "@/lib/browser";
import "./CastleLobby.css";

type TrackSource = "youtube" | "soundcloud" | "mp3" | "spotify";
type MusicTrack = {
  id: string;
  source: TrackSource;
  url: string;
  title: string;
  submitted_by: string;
  submitted_name: string;
  status: "queued" | "playing" | "played" | "skipped" | "reference";
  created_at: string;
  played_at?: string | null;
  vote_score?: number;
  my_vote?: number;
  started_at?: string | null;
};
type MusicSnapshot = {
  currentTrack: MusicTrack | null;
  queue: MusicTrack[];
  references: MusicTrack[];
  listenerCount: number;
  skipVotes: number;
  requiredSkipVotes: number;
  hasVotedToSkip: boolean;
  serverNow: string;
  version: number;
};
type Props = {
  nickname: string;
  audioEnabled: boolean;
  ambienceVolume: number;
  onVolumeChange: (value: number) => void;
  onNotice: (message: string, kind?: "info" | "error" | "success") => void;
};

declare global {
  interface Window {
    YT?: any;
    onYouTubeIframeAPIReady?: () => void;
    SC?: any;
  }
}

const supabase = createClient();
let youtubeApiPromise: Promise<void> | null = null;
let soundCloudApiPromise: Promise<void> | null = null;

function loadScript(src: string) {
  return new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[src="' + src + '"]');
    if (existing) {
      if (src.includes("youtube") && window.YT?.Player) return resolve();
      if (src.includes("soundcloud") && window.SC?.Widget) return resolve();
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error("A zenei lejátszó nem töltődött be.")), { once: true });
      window.setTimeout(() => {
        if ((src.includes("youtube") && window.YT?.Player) || (src.includes("soundcloud") && window.SC?.Widget)) resolve();
      }, 12000);
      return;
    }
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("A zenei lejátszó nem töltődött be."));
    document.head.appendChild(script);
    window.setTimeout(() => {
      if ((src.includes("youtube") && window.YT?.Player) || (src.includes("soundcloud") && window.SC?.Widget)) resolve();
    }, 12000);
  });
}

function ensureYouTubeApi() {
  if (window.YT?.Player) return Promise.resolve();
  if (youtubeApiPromise) return youtubeApiPromise;
  youtubeApiPromise = new Promise<void>((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (previous) previous();
      if (window.YT?.Player) resolve();
      else reject(new Error("A YouTube-lejátszó nem indult el."));
    };
    void loadScript("https://www.youtube.com/iframe_api").catch(reject);
  });
  return youtubeApiPromise;
}

function ensureSoundCloudApi() {
  if (window.SC?.Widget) return Promise.resolve();
  if (soundCloudApiPromise) return soundCloudApiPromise;
  soundCloudApiPromise = loadScript("https://w.soundcloud.com/player/api.js");
  return soundCloudApiPromise;
}

function getSessionId() {
  const key = "vh_castle_music_session";
  try {
    const saved = window.sessionStorage.getItem(key);
    if (saved && /^[0-9a-f-]{36}$/i.test(saved)) return saved;
    const next = window.crypto.randomUUID();
    window.sessionStorage.setItem(key, next);
    return next;
  } catch {
    return window.crypto.randomUUID();
  }
}

function youtubeVideoId(rawUrl: string) {
  try {
    const url = new URL(rawUrl);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (host === "youtu.be") return url.pathname.split("/").filter(Boolean)[0] || "";
    const v = url.searchParams.get("v");
    if (v) return v;
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts.length >= 2 && ["embed", "shorts", "live", "v"].includes(parts[0])) return parts[1];
  } catch {
    return "";
  }
  return "";
}

function expectedPosition(startedAt?: string | null, serverOffsetMs = 0) {
  if (!startedAt) return 0;
  const startedAtMs = new Date(startedAt).getTime();
  const elapsed = (Date.now() + serverOffsetMs - startedAtMs) / 1000;
  return Number.isFinite(elapsed) ? Math.max(0, elapsed) : 0;
}

function sourceLabel(source: TrackSource) {
  if (source === "youtube") return "YOUTUBE";
  if (source === "soundcloud") return "SOUNDCLOUD";
  if (source === "spotify") return "KÜLSŐ AJÁNLÁS";
  return "KÖZVETLEN MP3";
}

function formatTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  return Math.floor(total / 60) + ":" + String(total % 60).padStart(2, "0");
}

function detectHint(value: string) {
  try {
    const host = new URL(value).hostname.toLowerCase();
    if (host.includes("spotify")) return "Ez a hivatkozás külső zenejavaslatként kerül a listába.";
    if (host.includes("youtube") || host.includes("youtu.be")) return "YouTube-videóként kerül a közös lejátszási sorba.";
    if (host.includes("soundcloud")) return "SoundCloud-számként kerül a közös lejátszási sorba.";
    if (value.toLowerCase().split("?")[0].endsWith(".mp3")) return "Közvetlen MP3-hivatkozásként kerül a közös sorba.";
  } catch {
    return "";
  }
  return "";
}

async function apiRequest(method: "GET" | "POST", body?: Record<string, unknown>) {
  const { data, error } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (error || !token) throw new Error("A közös zenegéphez jelentkezz be újra.");
  const response = await fetch("/api/castle/music", {
    method,
    headers: {
      Authorization: "Bearer " + token,
      ...(method === "POST" ? { "Content-Type": "application/json" } : {}),
    },
    cache: "no-store",
    ...(method === "POST" ? { body: JSON.stringify(body || {}) } : {}),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof result.error === "string" ? result.error : "A zenei művelet most nem sikerült.");
  return result;
}

export default function CastleMusicRoom({ nickname, audioEnabled, ambienceVolume, onVolumeChange, onNotice }: Props) {
  const [snapshot, setSnapshot] = useState<MusicSnapshot | null>(null);
  const [sessionId, setSessionId] = useState("");
  const [presenceReady, setPresenceReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [urlInput, setUrlInput] = useState("");
  const [titleInput, setTitleInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [votingTrackId, setVotingTrackId] = useState("");
  const [votingSkip, setVotingSkip] = useState(false);
  const [playerError, setPlayerError] = useState("");
  const [needsPlayClick, setNeedsPlayClick] = useState(false);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState("");
  const [musicDialog, setMusicDialog] = useState<"submit" | "queue" | null>(null);
  const youtubePlayerRef = useRef<any>(null);
  const soundCloudWidgetRef = useRef<any>(null);
  const directAudioRef = useRef<HTMLAudioElement | null>(null);
  const soundCloudFrameRef = useRef<HTMLIFrameElement | null>(null);
  const advancedForTrackRef = useRef<string | null>(null);
  const sessionIdRef = useRef("");
  const serverClockOffsetRef = useRef(0);
  const nicknameRef = useRef(nickname);
  const ambienceVolumeRef = useRef(ambienceVolume);
  nicknameRef.current = nickname;
  ambienceVolumeRef.current = ambienceVolume;

  const currentTrack = snapshot?.currentTrack || null;
  const queue = snapshot?.queue || [];
  const references = snapshot?.references || [];
  const activeCount = snapshot?.listenerCount || 0;
  const skipRequired = snapshot?.requiredSkipVotes || 1;
  const acceptSnapshot = useCallback((value: unknown) => {
    if (!value || typeof value !== "object") return;
    const next = value as MusicSnapshot;
    if (next.serverNow) {
      const serverTime = new Date(next.serverNow).getTime();
      if (Number.isFinite(serverTime)) serverClockOffsetRef.current = serverTime - Date.now();
    }
    setSnapshot(next);
  }, []);

  const refresh = useCallback(async () => {
    const result = await apiRequest("GET");
    if (result.snapshot) acceptSnapshot(result.snapshot);
    setIsAdmin(result.isAdmin === true);
    setPageError("");
  }, [acceptSnapshot]);

  const runAction = useCallback(async (body: Record<string, unknown>) => {
    const result = await apiRequest("POST", { ...body, sessionId: sessionIdRef.current, displayName: nicknameRef.current });
    if (result.snapshot) acceptSnapshot(result.snapshot);
    return result;
  }, [acceptSnapshot]);

  useEffect(() => {
    const currentSessionId = getSessionId();
    sessionIdRef.current = currentSessionId;
    setSessionId(currentSessionId);
    let active = true;
    let refreshTimer: number | null = null;
    const refreshSoon = () => {
      if (refreshTimer !== null) window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => {
        if (active) void refresh().catch(() => undefined);
      }, 180);
    };

    const heartbeat = async () => {
      try {
        await runAction({ action: "heartbeat" });
        if (active) {
          setPresenceReady(true);
          setPageError("");
        }
      } catch (error) {
        if (active) {
          setPresenceReady(false);
          setPageError(error instanceof Error ? error.message : "A Bálterem-kapcsolat nem frissült.");
        }
      }
    };
    const load = async () => {
      try {
        await heartbeat();
        if (active) await refresh();
      } catch (error) {
        if (active) setPageError(error instanceof Error ? error.message : "A zenei lista nem érhető el.");
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();
    const heartbeatTimer = window.setInterval(() => void heartbeat(), 15000);
    const pollTimer = window.setInterval(() => void refresh().catch(() => undefined), 9000);
    const channel = supabase
      .channel("castle-music-ballroom-" + currentSessionId)
      .on("postgres_changes", { event: "*", schema: "public", table: "castle_music_tracks" }, refreshSoon)
      .on("postgres_changes", { event: "*", schema: "public", table: "castle_music_votes" }, refreshSoon)
      .on("postgres_changes", { event: "*", schema: "public", table: "castle_music_skip_votes" }, refreshSoon)
      .on("postgres_changes", { event: "*", schema: "public", table: "castle_music_presence" }, refreshSoon)
      .on("postgres_changes", { event: "*", schema: "public", table: "castle_music_state" }, refreshSoon)
      .subscribe();

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void heartbeat();
        void refresh().catch(() => undefined);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      active = false;
      if (refreshTimer !== null) window.clearTimeout(refreshTimer);
      window.clearInterval(heartbeatTimer);
      window.clearInterval(pollTimer);
      document.removeEventListener("visibilitychange", onVisibility);
      void supabase.removeChannel(channel);
      void apiRequest("POST", { action: "leave", sessionId: currentSessionId, displayName: nicknameRef.current }).catch(() => undefined);
    };
  }, [refresh, runAction]);

  useEffect(() => {
    advancedForTrackRef.current = null;
    setPlayerError("");
    setNeedsPlayClick(false);
  }, [currentTrack?.id]);

  const advanceTrack = useCallback(async (trackId: string) => {
    if (advancedForTrackRef.current === trackId || !sessionIdRef.current) return;
    advancedForTrackRef.current = trackId;
    try {
      await runAction({ action: "advance", trackId });
      await refresh();
    } catch (error) {
      advancedForTrackRef.current = null;
      setPlayerError(error instanceof Error ? error.message : "A következő szám nem indult el.");
    }
  }, [refresh, runAction]);

  useEffect(() => {
    if (!currentTrack || currentTrack.source !== "youtube") return;
    let disposed = false;
    let player: any = null;
    let autoplayTimer: number | null = null;
    const videoId = youtubeVideoId(currentTrack.url);
    if (!videoId) {
      setPlayerError("Ez a YouTube-link nem tartalmaz lejátszható videót.");
      return;
    }

    void ensureYouTubeApi().then(() => {
      if (disposed) return;
      const mountId = "castle-youtube-" + currentTrack.id.replace(/-/g, "");
      player = new window.YT.Player(mountId, {
        width: "100%",
        height: "100%",
        videoId,
        playerVars: {
          autoplay: audioEnabled ? 1 : 0,
          controls: 0,
          disablekb: 1,
          playsinline: 1,
          rel: 0,
          modestbranding: 1,
          origin: window.location.origin,
          start: Math.floor(expectedPosition(currentTrack.started_at, serverClockOffsetRef.current)),
        },
        events: {
          onReady: (event: any) => {
            const offset = expectedPosition(currentTrack.started_at, serverClockOffsetRef.current);
            if (offset > 1) event.target.seekTo(offset, true);
            event.target.setVolume(audioEnabled ? Math.round(ambienceVolumeRef.current * 100) : 0);
            if (audioEnabled) {
              setNeedsPlayClick(true);
              event.target.playVideo();
              autoplayTimer = window.setTimeout(() => {
                if (!disposed && event.target.getPlayerState?.() !== 1) setNeedsPlayClick(true);
              }, 1800);
            } else {
              event.target.pauseVideo();
            }
          },
          onStateChange: (event: any) => {
            if (event.data === 1) setNeedsPlayClick(false);
            if (event.data === 0) void advanceTrack(currentTrack.id);
          },
          onAutoplayBlocked: () => setNeedsPlayClick(true),
          onError: () => setPlayerError("A YouTube nem engedte lejátszani ezt a videót. Szavazzatok az átugrásáról."),
        },
      });
      youtubePlayerRef.current = player;
    }).catch((error: unknown) => {
      if (!disposed) setPlayerError(error instanceof Error ? error.message : "A YouTube-lejátszó nem töltődött be.");
    });

    return () => {
      disposed = true;
      if (autoplayTimer !== null) window.clearTimeout(autoplayTimer);
      if (player) {
        try { player.destroy(); } catch { /* player may not have finished initialising */ }
      }
      if (youtubePlayerRef.current === player) youtubePlayerRef.current = null;
    };
  }, [currentTrack?.id, currentTrack?.url, currentTrack?.started_at, audioEnabled, advanceTrack]);

  useEffect(() => {
    if (!currentTrack || currentTrack.source !== "soundcloud") return;
    let disposed = false;
    let widget: any = null;
    void ensureSoundCloudApi().then(() => {
      if (disposed || !soundCloudFrameRef.current || !window.SC?.Widget) return;
      widget = window.SC.Widget(soundCloudFrameRef.current);
      soundCloudWidgetRef.current = widget;
      widget.bind(window.SC.Widget.Events.READY, () => {
        if (disposed) return;
        const offsetMs = expectedPosition(currentTrack.started_at, serverClockOffsetRef.current) * 1000;
        if (offsetMs > 1000) widget.seekTo(offsetMs);
        widget.setVolume(audioEnabled ? Math.round(ambienceVolumeRef.current * 100) : 0);
        if (audioEnabled) {
          setNeedsPlayClick(true);
          widget.play();
        } else {
          widget.pause();
        }
      });
      widget.bind(window.SC.Widget.Events.PLAY, () => setNeedsPlayClick(false));
      widget.bind(window.SC.Widget.Events.FINISH, () => void advanceTrack(currentTrack.id));
      widget.bind(window.SC.Widget.Events.ERROR, () => setPlayerError("A SoundCloud nem tudta betölteni ezt a számot."));
    }).catch((error: unknown) => {
      if (!disposed) setPlayerError(error instanceof Error ? error.message : "A SoundCloud-lejátszó nem töltődött be.");
    });
    return () => {
      disposed = true;
      soundCloudWidgetRef.current = null;
    };
  }, [currentTrack?.id, currentTrack?.url, currentTrack?.started_at, audioEnabled, advanceTrack]);

  useEffect(() => {
    const audio = directAudioRef.current;
    if (!currentTrack || currentTrack.source !== "mp3" || !audio) return;
    let disposed = false;
    const onMetadata = () => {
      if (disposed) return;
      const offset = expectedPosition(currentTrack.started_at, serverClockOffsetRef.current);
      if (Number.isFinite(audio.duration) && offset >= audio.duration - 1) {
        void advanceTrack(currentTrack.id);
        return;
      }
      try { audio.currentTime = offset; } catch { /* some streams do not expose seeking */ }
      audio.volume = audioEnabled ? ambienceVolumeRef.current : 0;
      if (audioEnabled) {
        void audio.play().then(() => setNeedsPlayClick(false)).catch(() => setNeedsPlayClick(true));
      } else {
        audio.pause();
      }
    };
    const onEnded = () => { if (!disposed) void advanceTrack(currentTrack.id); };
    const onError = () => { if (!disposed) setPlayerError("A közvetlen MP3-link nem érhető el vagy nem támogatja a lejátszást."); };
    audio.addEventListener("loadedmetadata", onMetadata);
    audio.addEventListener("ended", onEnded);
    audio.addEventListener("error", onError);
    if (audio.readyState >= 1) onMetadata();
    return () => {
      disposed = true;
      audio.removeEventListener("loadedmetadata", onMetadata);
      audio.removeEventListener("ended", onEnded);
      audio.removeEventListener("error", onError);
      audio.pause();
    };
  }, [currentTrack?.id, currentTrack?.url, currentTrack?.started_at, audioEnabled, advanceTrack]);

  useEffect(() => {
    const syncTimer = window.setInterval(() => {
      // Without a server start timestamp, expectedPosition() falls back to zero.
      // Seeking to that fallback on every sync tick makes a healthy track restart.
      if (!currentTrack?.started_at || !Number.isFinite(Date.parse(currentTrack.started_at)) || !audioEnabled) return;
      const expected = expectedPosition(currentTrack.started_at, serverClockOffsetRef.current);
      if (currentTrack.source === "youtube" && youtubePlayerRef.current?.getCurrentTime) {
        const player = youtubePlayerRef.current;
        // Never wake a paused/autoplay-blocked player just to correct its position.
        if (player.getPlayerState?.() !== 1) return;
        const actual = player.getCurrentTime();
        if (Number.isFinite(actual) && actual > 0 && Math.abs(actual - expected) > 3) {
          player.seekTo(expected, true);
        }
      } else if (currentTrack.source === "soundcloud" && soundCloudWidgetRef.current?.getPosition) {
        soundCloudWidgetRef.current.getPosition((actualMs: number) => {
          if (Number.isFinite(actualMs) && actualMs > 0 && Math.abs(actualMs / 1000 - expected) > 3) {
            soundCloudWidgetRef.current?.seekTo(expected * 1000);
          }
        });
      } else if (currentTrack.source === "mp3" && directAudioRef.current) {
        const audio = directAudioRef.current;
        if (!audio.paused && audio.readyState >= 1 && audio.currentTime > 0 && Math.abs(audio.currentTime - expected) > 3) {
          try { audio.currentTime = expected; } catch { /* stream does not support seeking */ }
        }
      }
    }, 12000);
    return () => window.clearInterval(syncTimer);
  }, [currentTrack?.id, currentTrack?.started_at, currentTrack?.source, audioEnabled]);

  useEffect(() => {
    const outputVolume = audioEnabled ? Math.max(0, Math.min(1, ambienceVolume)) : 0;
    if (youtubePlayerRef.current?.setVolume) youtubePlayerRef.current.setVolume(Math.round(outputVolume * 100));
    if (soundCloudWidgetRef.current?.setVolume) soundCloudWidgetRef.current.setVolume(Math.round(outputVolume * 100));
    if (directAudioRef.current) directAudioRef.current.volume = outputVolume;
  }, [audioEnabled, ambienceVolume]);

  const submitTrack = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!urlInput.trim() || submitting) return;
    setSubmitting(true);
    try {
      const result = await runAction({ action: "submit", url: urlInput.trim(), title: titleInput.trim(), displayName: nickname });
      setUrlInput("");
      setTitleInput("");
      const message = result.result?.referenceOnly
        ? "A hivatkozás külső zenejavaslatként bekerült. A közös műsorba YouTube, SoundCloud vagy MP3 kerülhet."
        : "A zenéd bekerült a közös várólistába.";
      onNotice(message, "success");
      await refresh();
    } catch (error) {
      onNotice(error instanceof Error ? error.message : "A zenét nem sikerült beküldeni.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const vote = async (track: MusicTrack, direction: 1 | -1) => {
    if (votingTrackId) return;
    const nextValue = track.my_vote === direction ? 0 : direction;
    setVotingTrackId(track.id);
    try {
      await runAction({ action: "vote", trackId: track.id, value: nextValue });
      await refresh();
    } catch (error) {
      onNotice(error instanceof Error ? error.message : "A szavazatot nem sikerült rögzíteni.", "error");
    } finally {
      setVotingTrackId("");
    }
  };

  const voteToSkip = async () => {
    if (!currentTrack || votingSkip || snapshot?.hasVotedToSkip) return;
    setVotingSkip(true);
    try {
      const result = await runAction({ action: "skip", trackId: currentTrack.id });
      await refresh();
      if (result.result?.skipped) onNotice("A közösség megszavazta az átugrást. Jön a következő szám.", "success");
      else onNotice("Az átugrási szavazatod rögzítettük.", "info");
    } catch (error) {
      onNotice(error instanceof Error ? error.message : "A szavazatot nem sikerült leadni.", "error");
    } finally {
      setVotingSkip(false);
    }
  };

  const adminSkipTrack = async () => {
    if (!isAdmin || !currentTrack || votingSkip) return;
    const trackId = currentTrack.id;
    setVotingSkip(true);
    try {
      const result = await runAction({ action: "admin_skip", trackId });
      await refresh();
      if (result.result?.changed) {
        onNotice("Adminisztrátorként átugrottad a számot. Jön a következő.", "success");
      } else {
        onNotice("A szám közben már megváltozott, a lejátszó frissült.", "info");
      }
    } catch (error) {
      onNotice(error instanceof Error ? error.message : "Az admin átugrás nem sikerült.", "error");
    } finally {
      setVotingSkip(false);
    }
  };

  const hint = useMemo(() => detectHint(urlInput), [urlInput]);

  useEffect(() => {
    if (!musicDialog) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMusicDialog(null);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [musicDialog]);

  return (
    <section className="castle-music-room" aria-label="Bálterem közös zenegép">
      <div className="castle-music-mini">
        <div className="castle-music-mini-brand">
          <span className={currentTrack ? "castle-music-mini-pulse active" : "castle-music-mini-pulse"} />
          <span>CASTLE RADIO</span>
        </div>

        <div className="castle-music-mini-track">
          <small>MOST SZÓL</small>
          <div
            className="castle-music-marquee"
            title={currentTrack?.title || "Még nincs zene"}
            aria-label={currentTrack?.title || "Még nincs zene"}
          >
            <div className={currentTrack ? "castle-music-marquee-track is-moving" : "castle-music-marquee-track"}>
              <span>{currentTrack?.title || "Még nincs zene a jukeboxban"}</span>
            </div>
          </div>
          <span>{currentTrack ? sourceLabel(currentTrack.source) + " · beküldte: " + currentTrack.submitted_name : "Küldd be az első számot."}</span>
        </div>

        <div className="castle-music-mini-actions">
          <span className="castle-music-mini-listeners" title="Kastély hallgatói" aria-label={activeCount + " hallgató"}>
            <Radio size={13} /> {activeCount}
          </span>

          <div className="castle-radio-volume" role="group" aria-label="Közös zene hangereje" title={"Hangerő: " + Math.round(ambienceVolume * 100) + "%"}>
            <Volume2 size={13} aria-hidden="true" />
            <div className="castle-radio-volume-bars">
              {Array.from({ length: 12 }, (_, index) => {
                const value = index / 11;
                const active = ambienceVolume > 0 && value <= ambienceVolume + 0.045;
                return (
                  <button
                    key={index}
                    type="button"
                    className={active ? "active" : ""}
                    style={{ height: (5 + index * 1.8) + "px" }}
                    onClick={() => onVolumeChange(value)}
                    aria-label={"Hangerő " + Math.round(value * 100) + "%"}
                    aria-pressed={Math.abs(ambienceVolume - value) < 0.046}
                  />
                );
              })}
            </div>
            <span>{Math.round(ambienceVolume * 100)}%</span>
          </div>

          {currentTrack ? (
            isAdmin ? (
              <button
                type="button"
                className="castle-music-mini-skip"
                onClick={() => void adminSkipTrack()}
                disabled={votingSkip}
                aria-label="Adminisztrátori átugrás, következő szám indítása"
                title="Admin vezérlés · azonnal a következő számra lép"
                style={{ borderColor: "rgba(224,175,104,.62)", color: "rgba(255,218,162,.96)" }}
              >
                <SkipForward size={15} />
                <span>{votingSkip ? "UGRÁS..." : "KÖVETKEZŐ"}</span>
                <b>ADMIN</b>
              </button>
            ) : (
              <button
                type="button"
                className={snapshot?.hasVotedToSkip ? "castle-music-mini-skip voted" : "castle-music-mini-skip"}
                onClick={() => void voteToSkip()}
                disabled={!presenceReady || votingSkip || Boolean(snapshot?.hasVotedToSkip)}
                aria-label={snapshot?.hasVotedToSkip
                  ? "Már leadtad az átugrási szavazatodat"
                  : "Az aktuális szám átugrásának megszavazása"}
                title={snapshot?.hasVotedToSkip
                  ? "Az átugrási szavazatodat már leadtad."
                  : "Átugrás megszavazása · " + (snapshot?.skipVotes || 0) + " / " + skipRequired + " szavazat"}
              >
                <SkipForward size={15} />
                <span>{snapshot?.hasVotedToSkip ? "SZAVAZTÁL" : votingSkip ? "SZAVAZAT..." : "ÁTUGRÁS"}</span>
                <b>{snapshot?.skipVotes || 0}/{skipRequired}</b>
              </button>
            )
          ) : null}
          <button
            type="button"
            className="castle-music-mini-queue"
            onClick={() => setMusicDialog("queue")}
            aria-label={"Lejátszási lista megnyitása, " + queue.length + " várakozó szám"}
            title="Lejátszási lista"
          >
            <ListMusic size={17} />
            <b>{queue.length}</b>
          </button>
          <button
            type="button"
            className="castle-music-mini-submit"
            onClick={() => setMusicDialog("submit")}
            aria-label="Zene hozzáadása"
            title="Zene hozzáadása"
          >
            <Plus size={16} />
            <span>ZENE HOZZÁADÁSA</span>
          </button>
        </div>
      </div>

      {pageError ? <div className="castle-music-mini-error" role="status">{pageError}</div> : null}
      {needsPlayClick && audioEnabled ? (
        <button
          className="castle-music-mini-resume"
          type="button"
          onClick={() => {
            setNeedsPlayClick(false);
            if (currentTrack?.source === "youtube") youtubePlayerRef.current?.playVideo?.();
            if (currentTrack?.source === "soundcloud") soundCloudWidgetRef.current?.play?.();
            if (currentTrack?.source === "mp3" && directAudioRef.current) {
              void directAudioRef.current.play().catch(() => setNeedsPlayClick(true));
            }
          }}
        >
          <Volume2 size={13} /> HANG INDÍTÁSA
        </button>
      ) : null}

      <div className="castle-music-engine" aria-hidden="true">
        {currentTrack?.source === "youtube" ? (
          <div className="castle-music-youtube-host" id={"castle-youtube-" + currentTrack.id.replace(/-/g, "")} />
        ) : currentTrack?.source === "soundcloud" ? (
          <iframe
            key={currentTrack.id}
            ref={soundCloudFrameRef}
            title="SoundCloud közös lejátszó"
            src={"https://w.soundcloud.com/player/?url=" + encodeURIComponent(currentTrack.url) + "&auto_play=false&hide_related=true&show_comments=false&show_user=true&visual=false&show_reposts=false"}
            allow="autoplay"
            loading="eager"
          />
        ) : currentTrack?.source === "mp3" ? (
          <audio ref={directAudioRef} src={currentTrack.url} preload="auto" />
        ) : null}
      </div>

      {musicDialog ? createPortal(
        <div
          className="castle-music-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setMusicDialog(null);
          }}
        >
          <section
            className="castle-music-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="castle-music-modal-title"
          >
            <header className="castle-music-modal-header">
              <div>
                <span>CASTLE RADIO / BÁLTEREM</span>
                <h2 id="castle-music-modal-title">
                  {musicDialog === "submit" ? "Dobj be egy számot." : "Közös lejátszási lista"}
                </h2>
              </div>
              <button type="button" onClick={() => setMusicDialog(null)} aria-label="Ablak bezárása">×</button>
            </header>

            {musicDialog === "submit" ? (
              <form className="castle-music-modal-form" onSubmit={submitTrack}>
                <label htmlFor="castle-music-url">ZENE LINKJE</label>
                <input
                  id="castle-music-url"
                  type="url"
                  inputMode="url"
                  autoComplete="url"
                  autoFocus
                  placeholder="https://youtube.com/..."
                  value={urlInput}
                  onChange={(event) => setUrlInput(event.target.value)}
                  required
                  maxLength={2048}
                />
                {hint ? <small>{hint}</small> : <small>YouTube, SoundCloud vagy közvetlen MP3-hivatkozás.</small>}
                <label htmlFor="castle-music-title">CÍM / ELŐADÓ (OPCIONÁLIS)</label>
                <input
                  id="castle-music-title"
                  type="text"
                  placeholder="Előadó – szám címe"
                  value={titleInput}
                  onChange={(event) => setTitleInput(event.target.value)}
                  maxLength={120}
                />
                <div className="castle-music-modal-note">
                  Egy vendégnek egyszerre legfeljebb három várakozó száma lehet. A beküldött zene automatikusan bekerül a közös sorba.
                </div>
                <footer>
                  <button type="button" className="secondary" onClick={() => setMusicDialog(null)}>MÉGSE</button>
                  <button type="submit" disabled={submitting || !sessionId || !presenceReady || !urlInput.trim()}>
                    <Link2 size={15} /> {submitting ? "BEKÜLDÉS..." : "BEKÜLDÉS A LISTÁBA"}
                  </button>
                </footer>
              </form>
            ) : (
              <div className="castle-music-modal-queue">
                <div className="castle-music-modal-current">
                  <small>MOST SZÓL</small>
                  <strong>{currentTrack?.title || "Még nincs zene a jukeboxban"}</strong>
                  <span>{currentTrack ? "Beküldte: " + currentTrack.submitted_name : "Küldd be az első számot."}</span>
                  {currentTrack ? (
                    <div className="castle-music-modal-skip">
                      <span>{snapshot?.skipVotes || 0} / {skipRequired} átugrási szavazat · {activeCount} jelenlévő</span>
                      <button type="button" onClick={() => void voteToSkip()} disabled={!presenceReady || votingSkip || Boolean(snapshot?.hasVotedToSkip)}>
                        <SkipForward size={14} /> {snapshot?.hasVotedToSkip ? "SZAVAZTÁL" : votingSkip ? "SZAVAZAT..." : "ÁTUGRÁS"}
                      </button>
                    </div>
                  ) : null}
                </div>

                <div className="castle-music-modal-list-heading">
                  <span>KÖVETKEZIK</span><b>{queue.length} szám</b>
                </div>
                {queue.length === 0 ? (
                  <div className="castle-music-modal-empty">A várólista üres. Legyen valaki az első.</div>
                ) : (
                  <div className="castle-music-modal-list">
                    {queue.map((track, index) => (
                      <div className="castle-music-modal-row" key={track.id}>
                        <span className="position">{String(index + 1).padStart(2, "0")}</span>
                        <div className="track">
                          <strong>{track.title}</strong>
                          <small>{sourceLabel(track.source)} · {track.submitted_name}</small>
                        </div>
                        <div className="votes">
                          <button type="button" aria-label="Fel szavazat" aria-pressed={track.my_vote === 1} className={track.my_vote === 1 ? "active" : ""} onClick={() => void vote(track, 1)} disabled={Boolean(votingTrackId)}>
                            <ArrowUp size={14} />
                          </button>
                          <b>{track.vote_score || 0}</b>
                          <button type="button" aria-label="Le szavazat" aria-pressed={track.my_vote === -1} className={track.my_vote === -1 ? "active" : ""} onClick={() => void vote(track, -1)} disabled={Boolean(votingTrackId)}>
                            <ArrowDown size={14} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {references.length > 0 ? (
                  <div className="castle-music-modal-references">
                    <small>KÜLSŐ ZENEJAVASLATOK · NEM RÉSZE A KÖZÖS LEJÁTSZÁSNAK</small>
                    {references.map((track) => (
                      <a key={track.id} href={track.url} target="_blank" rel="noopener noreferrer">
                        <span><strong>{track.title}</strong><small>Ajánlotta: {track.submitted_name}</small></span>
                        <ExternalLink size={14} />
                      </a>
                    ))}
                  </div>
                ) : null}

                {playerError ? <div className="castle-music-modal-error">{playerError}</div> : null}
                {pageError ? <div className="castle-music-modal-error">{pageError}</div> : null}
              </div>
            )}
          </section>
        </div>,
        document.body
      ) : null}
    </section>
  );
}
