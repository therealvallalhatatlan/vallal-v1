"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";

function time(value: number) {
  if (!Number.isFinite(value) || value < 0) return "0:00";
  return Math.floor(value / 60) + ":" + String(Math.floor(value % 60)).padStart(2, "0");
}

export default function KaracsonyTokenPage() {
  const { token } = useParams<{ token: string }>();
  const audio = useRef<HTMLAudioElement>(null);
  const audioFile = useRef<File | null>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [failed, setFailed] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [shareFileReady, setShareFileReady] = useState(false);
  const [shareFileLoading, setShareFileLoading] = useState(false);
  const [notice, setNotice] = useState("");
  const [manualLink, setManualLink] = useState("");
  const src = useMemo(() => "/api/voice-packages/" + encodeURIComponent(token), [token]);
  const downloadSrc = src + "?download=1";

  useEffect(() => {
    if (!completed) return;
    let active = true;

    const prepareAudioFile = async () => {
      setShareFileLoading(true);
      try {
        const response = await fetch(downloadSrc, { cache: "no-store" });
        if (!response.ok) throw new Error("A hangfájl nem tölthető le.");
        const blob = await response.blob();
        const contentType = response.headers.get("Content-Type") || blob.type || "audio/mpeg";
        const extension = contentType.includes("mp4") ? "m4a" : contentType.includes("aac") ? "aac" : "mp3";
        const file = new File([blob], "egy-uzenet-v-tol." + extension, { type: contentType });
        if (active) {
          audioFile.current = file;
          setShareFileReady(true);
        }
      } catch {
        if (active) setNotice("A hangfájlt most nem sikerült előkészíteni. A letöltés gomb továbbra is használható.");
      } finally {
        if (active) setShareFileLoading(false);
      }
    };

    void prepareAudioFile();
    return () => { active = false; };
  }, [completed, downloadSrc]);

  const shareAudioFile = async () => {
    const file = audioFile.current;
    if (!file) {
      setNotice("A hangfájl még nem készült elő. Próbáld újra egy pillanat múlva, vagy töltsd le.");
      return;
    }

    const shareData = {
      files: [file],
      title: "Egy üzenet V.-től.",
      text: "Egy kis ajándék neked.",
    };

    if (typeof navigator.share === "function" &&
        typeof navigator.canShare === "function" &&
        navigator.canShare({ files: [file] })) {
      try {
        await navigator.share(shareData);
        setNotice("");
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;
        setNotice("A megosztás nem sikerült. A Hangfájl mentése gombbal le tudod tölteni, és csatolmányként elküldeni.");
      }
      return;
    }

    setNotice("Ezen az eszközön a hangfájl közvetlen megosztása nem támogatott. Töltsd le a fájlt, majd csatold az üzenethez.");
  };

  const seek = (seconds: number) => {
    const player = audio.current;
    if (!player) return;
    player.currentTime = Math.max(0, Math.min(player.duration || duration || 0, player.currentTime + seconds));
    setCurrent(player.currentTime);
  };

  const copyLink = async () => {
    const url = window.location.href;

    // Prefer the modern Clipboard API, then fall back for embedded browsers.
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        setManualLink("");
        setNotice("A link a vágólapra került.");
        return;
      }
    } catch {
      // Continue with the legacy browser fallback below.
    }

    try {
      const field = document.createElement("textarea");
      field.value = url;
      field.setAttribute("readonly", "");
      field.style.position = "fixed";
      field.style.opacity = "0";
      field.style.pointerEvents = "none";
      document.body.appendChild(field);
      field.select();
      field.setSelectionRange(0, field.value.length);
      const copied = document.execCommand("copy");
      document.body.removeChild(field);

      if (copied) {
        setManualLink("");
        setNotice("A link a vágólapra került.");
      } else {
        setManualLink(url);
        setNotice("A böngésző nem engedte a másolást. Jelöld ki és másold ki a linket.");
      }
    } catch {
      setManualLink(url);
      setNotice("Jelöld ki és másold ki a linket.");
    }
  };

  const share = async () => {
    const shareData = {
      title: "Egy üzenet V.-től.",
      text: "Egy kis ajándék neked.",
      url: window.location.href,
    };
    if (navigator.share) {
      try {
        await navigator.share(shareData);
        setNotice("");
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;
        await copyLink();
      }
    } else {
      await copyLink();
    }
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
          onEnded={() => { setPlaying(false); setCompleted(true); }}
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

        {completed && !failed && (
          <div className="mt-10 w-full border-t border-white/25 pt-7">
            <p className="mb-5 text-[10px] tracking-[.24em] text-white/75">TARTSD MEG VAGY ADD TOVÁBB</p>

            <div className="grid grid-cols-2 gap-3">
              <a
                href={downloadSrc}
                download="egy-uzenet-v-tol.mp3"
                className="flex min-h-12 items-center justify-center gap-2 border border-white/65 px-3 py-3 text-[10px] tracking-[.12em] text-white transition-colors hover:bg-white/10"
              >
                <span aria-hidden="true" className="text-base">↓</span>
                HANGFÁJL MENTÉSE
              </a>
              <button
                type="button"
                onClick={shareAudioFile}
                disabled={!shareFileReady}
                className="flex min-h-12 items-center justify-center gap-2 border border-white/65 px-3 py-3 text-[10px] tracking-[.12em] text-white transition-colors hover:bg-white/10 disabled:cursor-wait disabled:opacity-50"
              >
                <span aria-hidden="true" className="text-base">{shareFileReady ? "↗" : "…"}</span>
                {shareFileLoading ? "HANG ELŐKÉSZÍTÉSE" : "HANGÜZENET KÜLDÉSE"}
              </button>
            </div>

            <div className="mt-5 flex items-center justify-center gap-6 text-[11px] text-white/75">
              <button type="button" onClick={copyLink} className="underline underline-offset-4 decoration-white/40 hover:text-white">
                Link másolása
              </button>
              <a
                href={"https://www.facebook.com/sharer/sharer.php?u=" + encodeURIComponent("https://vallalhatatlan.online/karacsony/" + encodeURIComponent(token) + "/")}
                target="_blank"
                rel="noopener noreferrer"
                className="underline underline-offset-4 decoration-white/40 hover:text-white"
              >
                Facebook
              </a>
            </div>
            <p className="mt-4 text-[10px] leading-relaxed text-white/60">
              A hangüzenet fájlként kerül a megosztópanelre. Az elérhető alkalmazások eszközönként eltérhetnek. A link külön is másolható.
            </p>
            {notice && <p role="status" aria-live="polite" className="mt-3 text-xs text-white/90">{notice}</p>}
            {manualLink && (
              <input
                aria-label="Megosztható link"
                readOnly
                value={manualLink}
                onFocus={event => event.currentTarget.select()}
                className="mt-3 w-full border-b border-white/40 bg-transparent px-1 py-2 text-center text-xs text-white/90 outline-none"
              />
            )}
          </div>
        )}
      </section>
    </main>
  );
}
