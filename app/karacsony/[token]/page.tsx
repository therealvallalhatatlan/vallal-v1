"use client";

import { useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";

function time(value: number) {
  if (!Number.isFinite(value) || value < 0) return "0:00";
  return Math.floor(value / 60) + ":" + String(Math.floor(value % 60)).padStart(2, "0");
}

export default function KaracsonyTokenPage() {
  const { token } = useParams<{ token: string }>();
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [failed, setFailed] = useState(false);
  const src = useMemo(() => `/api/voice-packages/${encodeURIComponent(token)}`, [token]);

  const seek = (seconds: number) => {
    const player = audio.current;
    if (!player) return;
    player.currentTime = Math.max(0, Math.min(player.duration || duration || 0, player.currentTime + seconds));
    setCurrent(player.currentTime);
  };

  return (
    <main className="relative isolate flex min-h-[100svh] items-center justify-center overflow-hidden bg-[#080a09] px-6 py-10 text-[#f2f4ef]">
      <video
        aria-hidden="true"
        className="fixed inset-0 -z-20 h-full w-full object-cover"
        src="/videos/film2.mp4"
        autoPlay
        muted
        loop
        playsInline
        preload="auto"
      />
      <div aria-hidden="true" className="fixed inset-0 -z-10 bg-black/50" />

      <section className="relative z-10 flex w-full max-w-sm flex-col items-center text-center">
        <div className="mb-9">
          <p className="text-[11px] font-medium tracking-[.25em] text-white/85">EGY KIS AJÁNDÉK NEKED</p>
          <h1 className="mt-4 text-[27px] leading-tight text-white" style={{ fontFamily: "Georgia,serif" }}>
            Egy üzenet V.-től.
          </h1>
        </div>

        <audio
          ref={audio}
          src={src}
          preload="metadata"
          onLoadedMetadata={e => setDuration(e.currentTarget.duration || 0)}
          onTimeUpdate={e => setCurrent(e.currentTarget.currentTime)}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onError={() => setFailed(true)}
        />

        <div className="w-full">
          <div className="mb-3 flex justify-between font-mono text-[11px] text-white/80">
            <span>{time(current)}</span>
            <span>{duration ? time(duration) : "--:--"}</span>
          </div>
          <input
            aria-label="Lejátszás pozíciója"
            className="h-1 w-full cursor-pointer accent-white"
            type="range"
            min="0"
            max={duration || 100}
            step=".1"
            value={Math.min(current, duration || 100)}
            onChange={e => {
              const next = Number(e.target.value);
              if (audio.current) audio.current.currentTime = next;
              setCurrent(next);
            }}
          />
        </div>

        <div className="mt-8 flex items-center justify-center gap-8">
          <button
            type="button"
            aria-label="15 másodperc vissza"
            className="flex h-12 w-12 items-center justify-center rounded-full border border-white/45 bg-black/10 text-sm text-white transition-colors hover:bg-white/15"
            onClick={() => seek(-15)}
          >↶ 15</button>
          <button
            type="button"
            aria-label={playing ? "Szünet" : "Lejátszás"}
            className="flex h-[76px] w-[76px] items-center justify-center rounded-full border border-white/85 bg-black/10 text-[29px] text-white transition-colors hover:bg-white/15"
            onClick={async () => {
              if (!audio.current) return;
              if (playing) audio.current.pause();
              else {
                try {
                  await audio.current.play();
                  setFailed(false);
                } catch {
                  setFailed(true);
                }
              }
            }}
          >{playing ? "Ⅱ" : "▶"}</button>
          <button
            type="button"
            aria-label="15 másodperc előre"
            className="flex h-12 w-12 items-center justify-center rounded-full border border-white/45 bg-black/10 text-sm text-white transition-colors hover:bg-white/15"
            onClick={() => seek(15)}
          >15 ↷</button>
        </div>

        {failed && <p role="status" className="mt-6 text-sm text-white/85">Ez az üzenet jelenleg nem érhető el.</p>}
      </section>
    </main>
  );
}
