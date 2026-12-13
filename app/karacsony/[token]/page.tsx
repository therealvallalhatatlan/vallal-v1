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

  return (
    <main className="relative isolate flex min-h-screen items-center justify-center overflow-hidden bg-[#080a09] p-5 text-[#eef2eb]">
      <video
        aria-hidden="true"
        className="fixed inset-0 z-0 h-full w-full object-cover"
        src="/videos/video3_vertical.mp4"
        autoPlay
        muted
        loop
        playsInline
        preload="auto"
      />
      <div className="fixed inset-0 z-10 bg-[linear-gradient(180deg,rgba(4,7,5,.48),rgba(4,7,5,.58)_48%,rgba(4,7,5,.78))]" />
      <div className="fixed inset-0 z-10 pointer-events-none bg-[radial-gradient(ellipse_at_center,rgba(14,22,15,.08),rgba(0,0,0,.42))]" />

      <section className="relative z-20 flex min-h-[min(760px,92svh)] w-full max-w-md flex-col justify-between rounded-3xl border border-white/20 bg-[#080b09]/55 p-7 shadow-2xl backdrop-blur-[3px]">
        <header className="pt-4 text-center">
          <div className="text-5xl italic tracking-[-.08em]" style={{ fontFamily: "Georgia,serif" }}>Vállalhatatlan</div>
          <div className="mt-4 text-[10px] tracking-[.35em] text-[#c5d0bf]">KARÁCSONYI HANGÜZENET</div>
        </header>

        <div className="flex flex-1 flex-col justify-center">
          <div
            className="my-8 flex h-56 items-center justify-center overflow-hidden border-y border-white/15 bg-white/[.025]"
            aria-hidden="true"
          >
            <div className="h-full w-full bg-gradient-to-b from-white/[.015] via-transparent to-black/[.10]" />
          </div>

          <div className="text-center text-sm tracking-[.2em] text-[#c5d0bf]">EGY KIS AJÁNDÉK NEKED</div>
          <div className="mt-3 text-center text-xl" style={{ fontFamily: "Georgia,serif" }}>Egy üzenet V.-től.</div>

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

          <div className="mt-10 flex justify-between font-mono text-xs text-[#d3dccf]">
            <span>{time(current)}</span>
            <span>{duration ? time(duration) : "--:--"}</span>
          </div>
          <input
            aria-label="Lejátszás pozíciója"
            className="mt-3 w-full accent-[#dce8d7]"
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

          <div className="mt-8 flex items-center justify-center gap-8">
            <button
              aria-label="15 másodperc vissza"
              className="h-12 w-12 rounded-full border border-white/30 text-sm"
              onClick={() => {
                if (audio.current) audio.current.currentTime = Math.max(0, audio.current.currentTime - 15);
              }}
            >↶ 15</button>
            <button
              aria-label={playing ? "Szünet" : "Lejátszás"}
              className="flex h-20 w-20 items-center justify-center rounded-full border border-[#e7f0e2] text-3xl"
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
              aria-label="15 másodperc előre"
              className="h-12 w-12 rounded-full border border-white/30 text-sm"
              onClick={() => {
                if (audio.current) audio.current.currentTime = Math.min(duration || audio.current.duration || 0, audio.current.currentTime + 15);
              }}
            >15 ↷</button>
          </div>
          {failed && <p className="mt-5 text-center text-sm text-[#e0cfc0]">Ez az üzenet jelenleg nem érhető el.</p>}
        </div>

        <footer className="text-center text-xs tracking-widest text-[#c0cbbc]">V. / 2026</footer>
      </section>
    </main>
  );
}
