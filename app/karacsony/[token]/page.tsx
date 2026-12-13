"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";

function time(value: number) {
  if (!Number.isFinite(value) || value < 0) return "0:00";
  return Math.floor(value / 60) + ":" + String(Math.floor(value % 60)).padStart(2, "0");
}

type VideoState = "idle" | "rendering" | "ready" | "error";

export default function KaracsonyTokenPage() {
  const { token } = useParams<{ token: string }>();
  const audio = useRef<HTMLAudioElement>(null);
  const backgroundVideo = useRef<HTMLVideoElement>(null);
  const renderCanvas = useRef<HTMLCanvasElement>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const audioSourceRef = useRef<MediaElementAudioSourceNode | null>(null);
  const audioDestinationRef = useRef<MediaStreamAudioDestinationNode | null>(null);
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
  const [videoState, setVideoState] = useState<VideoState>("idle");
  const [videoProgress, setVideoProgress] = useState(0);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoObjectUrl, setVideoObjectUrl] = useState("");
  const [videoFormat, setVideoFormat] = useState<"mp4" | "webm" | "">("");
  const [videoNotice, setVideoNotice] = useState("");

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

  useEffect(() => {
    return () => {
      if (videoObjectUrl) URL.revokeObjectURL(videoObjectUrl);
    };
  }, [videoObjectUrl]);

  const seek = (seconds: number) => {
    const player = audio.current;
    if (!player) return;
    player.currentTime = Math.max(0, Math.min(player.duration || duration || 0, player.currentTime + seconds));
    setCurrent(player.currentTime);
  };

  const copyLink = async () => {
    const url = window.location.href;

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

  const createShareVideo = async () => {
    const player = audio.current;
    const background = backgroundVideo.current;
    const canvas = renderCanvas.current;

    if (!player || !background || !canvas) return;
    if (typeof MediaRecorder === "undefined" || typeof canvas.captureStream !== "function") {
      setVideoState("error");
      setVideoNotice("Ez a böngésző nem támogatja a videó készítését. A hangfájlt ettől még le tudod menteni.");
      return;
    }

    const mp4Types = [
      'video/mp4;codecs="avc1.42E01E,mp4a.40.2"',
      "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
      "video/mp4",
    ];
    const webmTypes = [
      'video/webm;codecs="vp9,opus"',
      "video/webm;codecs=vp8,opus",
      "video/webm",
    ];
    const mimeType =
      mp4Types.find(type => MediaRecorder.isTypeSupported(type)) ||
      webmTypes.find(type => MediaRecorder.isTypeSupported(type));

    if (!mimeType) {
      setVideoState("error");
      setVideoNotice("Ezen a böngészőn nem érhető el támogatott videóformátum.");
      return;
    }

    const format = mimeType.startsWith("video/mp4") ? "mp4" : "webm";
    setVideoState("rendering");
    setVideoProgress(0);
    setVideoFile(null);
    setVideoFormat("");
    setVideoNotice(format === "mp4" ? "MP4 készítése folyamatban. Ez az üzenet hosszától függően eltarthat egy ideig." : "Ez a böngésző nem támogatja az MP4-rögzítést, ezért kompatibilis WebM-videó készül.");

    let recorder: MediaRecorder | null = null;
    let animationFrame = 0;
    let canvasStream: MediaStream | null = null;
    let combinedStream: MediaStream | null = null;
    let stopOnEnded: (() => void) | null = null;

    try {
      await background.play();
      if (background.readyState < 2 || !background.videoWidth || !background.videoHeight) {
        await new Promise<void>((resolve, reject) => {
          const timeout = window.setTimeout(() => reject(new Error("A háttérvideó nem töltődött be.")), 12000);
          background.addEventListener("loadeddata", () => {
            window.clearTimeout(timeout);
            resolve();
          }, { once: true });
        });
      }

      const width = 720;
      const height = 1280;
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("A videó vászna nem érhető el.");

      const drawFrame = () => {
        const sourceWidth = background.videoWidth;
        const sourceHeight = background.videoHeight;
        if (sourceWidth && sourceHeight) {
          const sourceRatio = sourceWidth / sourceHeight;
          const targetRatio = width / height;
          let sx = 0;
          let sy = 0;
          let sw = sourceWidth;
          let sh = sourceHeight;

          if (sourceRatio > targetRatio) {
            sw = sourceHeight * targetRatio;
            sx = (sourceWidth - sw) / 2;
          } else {
            sh = sourceWidth / targetRatio;
            sy = (sourceHeight - sh) / 2;
          }

          context.drawImage(background, sx, sy, sw, sh, 0, 0, width, height);
        } else {
          context.fillStyle = "#080a09";
          context.fillRect(0, 0, width, height);
        }

        const shade = context.createLinearGradient(0, 0, 0, height);
        shade.addColorStop(0, "rgba(0,0,0,0.36)");
        shade.addColorStop(0.48, "rgba(0,0,0,0.22)");
        shade.addColorStop(1, "rgba(0,0,0,0.52)");
        context.fillStyle = shade;
        context.fillRect(0, 0, width, height);

        context.textAlign = "center";
        context.textBaseline = "middle";
        context.shadowColor = "rgba(0,0,0,0.55)";
        context.shadowBlur = 18;
        context.fillStyle = "rgba(255,255,255,0.94)";
        context.font = "500 22px Arial, Helvetica, sans-serif";
        context.fillText("EGY KIS AJÁNDÉK NEKED", width / 2, height * 0.455);
        context.font = "italic 47px Georgia, serif";
        context.fillText("Egy üzenet V.-től.", width / 2, height * 0.505);
        context.shadowBlur = 0;
        context.fillStyle = "rgba(255,255,255,0.58)";
        context.fillRect(width * 0.39, height * 0.55, width * 0.22, 1);
        context.font = "16px Arial, Helvetica, sans-serif";
        context.fillStyle = "rgba(255,255,255,0.72)";
        context.fillText("vallalhatatlan.online", width / 2, height * 0.91);
      };

      drawFrame();
      canvasStream = canvas.captureStream(24);

      if (!audioContextRef.current) {
        const audioContext = new AudioContext();
        const source = audioContext.createMediaElementSource(player);
        const destination = audioContext.createMediaStreamDestination();
        source.connect(destination);
        audioContextRef.current = audioContext;
        audioSourceRef.current = source;
        audioDestinationRef.current = destination;
      }

      const audioContext = audioContextRef.current;
      const audioDestination = audioDestinationRef.current;
      if (!audioContext || !audioDestination) throw new Error("A hangcsatorna nem készíthető elő.");
      await audioContext.resume();

      combinedStream = new MediaStream([
        ...canvasStream.getVideoTracks(),
        ...audioDestination.stream.getAudioTracks(),
      ]);

      recorder = new MediaRecorder(combinedStream, {
        mimeType,
        videoBitsPerSecond: 2_500_000,
        audioBitsPerSecond: 128_000,
      });

      const chunks: BlobPart[] = [];
      const finished = new Promise<File>((resolve, reject) => {
        if (!recorder) {
          reject(new Error("A videórögzítő nem indult el."));
          return;
        }
        recorder.ondataavailable = event => {
          if (event.data && event.data.size > 0) chunks.push(event.data);
        };
        recorder.onerror = () => reject(new Error("A videó rögzítése közben hiba történt."));
        recorder.onstop = () => {
          if (!chunks.length) {
            reject(new Error("Nem készült videófájl."));
            return;
          }
          const blob = new Blob(chunks, { type: recorder?.mimeType || mimeType });
          const extension = format === "mp4" ? "mp4" : "webm";
          resolve(new File([blob], "egy-uzenet-v-tol." + extension, { type: blob.type || mimeType }));
        };
      });

      let lastProgressUpdate = 0;
      const render = (now: number) => {
        drawFrame();
        if (now - lastProgressUpdate > 250) {
          const total = player.duration || duration || 0;
          setVideoProgress(total > 0 ? Math.min(99, Math.round((player.currentTime / total) * 100)) : 0);
          lastProgressUpdate = now;
        }
        animationFrame = window.requestAnimationFrame(render);
      };

      recorder.start(1000);
      animationFrame = window.requestAnimationFrame(render);
      player.pause();
      player.currentTime = 0;

      stopOnEnded = () => {
        if (recorder && recorder.state !== "inactive") recorder.stop();
      };
      player.addEventListener("ended", stopOnEnded, { once: true });

      try {
        await player.play();
      } catch {
        throw new Error("A hangüzenet újraindítása nem sikerült a videó készítéséhez.");
      }

      const file = await finished;
      setVideoFile(file);
      setVideoFormat(format);
      setVideoProgress(100);
      setVideoState("ready");
      setVideoNotice(format === "mp4" ? "Elkészült az álló MP4-videó." : "Elkészült a videó WebM-formátumban. Ezen a böngészőn az MP4-rögzítés nem támogatott.");
      player.pause();
      player.currentTime = player.duration || duration || 0;
      setCurrent(player.currentTime);
    } catch (error) {
      if (recorder && recorder.state !== "inactive") {
        try { recorder.stop(); } catch { /* Ignore cleanup errors. */ }
      }
      setVideoState("error");
      setVideoNotice(error instanceof Error ? error.message : "A videó készítése nem sikerült.");
    } finally {
      if (animationFrame) window.cancelAnimationFrame(animationFrame);
      if (stopOnEnded && player) player.removeEventListener("ended", stopOnEnded);
      canvasStream?.getTracks().forEach(track => track.stop());
      combinedStream?.getTracks().forEach(track => track.stop());
      setPlaying(false);
    }
  };

  const shareVideoFile = async () => {
    if (!videoFile) return;

    if (typeof navigator.share === "function" &&
        typeof navigator.canShare === "function" &&
        navigator.canShare({ files: [videoFile] })) {
      try {
        await navigator.share({
          files: [videoFile],
          title: "Egy üzenet V.-től.",
          text: "Egy kis ajándék neked.",
        });
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;
        setVideoNotice("A megosztás nem sikerült. Mentsd le a videót, és töltsd fel az alkalmazásba.");
      }
      return;
    }

    setVideoNotice("Ezen az eszközön a videó közvetlen megosztása nem támogatott. Mentsd le a fájlt, és töltsd fel az alkalmazásba.");
  };

  const saveVideo = () => {
    if (!videoFile) return;
    const url = URL.createObjectURL(videoFile);
    const link = document.createElement("a");
    link.href = url;
    link.download = videoFile.name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  const shareFacebookLink = () => {
    const url = encodeURIComponent(window.location.href);
    window.open("https://www.facebook.com/sharer/sharer.php?u=" + url, "_blank", "noopener,noreferrer");
  };

  return (
    <main className="relative isolate flex min-h-[100svh] items-center justify-center overflow-hidden bg-[#080a09] px-6 py-10 text-[#f2f4ef]">
      <video
        ref={backgroundVideo}
        aria-hidden="true"
        className="fixed inset-0 -z-20 h-full w-full object-cover"
        src="/videos/film2.mp4"
        autoPlay
        muted
        loop
        playsInline
        preload="auto"
      />
      <canvas ref={renderCanvas} width={720} height={1280} className="hidden" aria-hidden="true" />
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
              <button type="button" onClick={shareFacebookLink} className="underline underline-offset-4 decoration-white/40 hover:text-white">
                Facebook-link
              </button>
            </div>

            <div className="mt-8 border-t border-white/20 pt-7">
              <p className="mb-4 text-[10px] tracking-[.24em] text-white/75">ÁLLÓ VIDEÓ A MEGOSZTÁSHOZ</p>
              {videoState !== "ready" ? (
                <button
                  type="button"
                  onClick={createShareVideo}
                  disabled={videoState === "rendering"}
                  className="flex min-h-12 w-full items-center justify-center border border-white/65 px-4 py-3 text-[10px] tracking-[.14em] text-white transition-colors hover:bg-white/10 disabled:cursor-wait disabled:opacity-60"
                >
                  {videoState === "rendering" ? "VIDEÓ KÉSZÜL · " + videoProgress + "%" : "MP4-VIDEÓ KÉSZÍTÉSE"}
                </button>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={saveVideo}
                    className="flex min-h-12 items-center justify-center gap-2 border border-white/65 px-3 py-3 text-[10px] tracking-[.12em] text-white transition-colors hover:bg-white/10"
                  >
                    <span aria-hidden="true" className="text-base">↓</span>
                    VIDEÓ MENTÉSE
                  </button>
                  <button
                    type="button"
                    onClick={shareVideoFile}
                    className="flex min-h-12 items-center justify-center gap-2 border border-white/65 px-3 py-3 text-[10px] tracking-[.12em] text-white transition-colors hover:bg-white/10"
                  >
                    <span aria-hidden="true" className="text-base">↗</span>
                    VIDEÓ MEGOSZTÁSA
                  </button>
                </div>
              )}
              {videoState === "rendering" && (
                <div className="mt-3 h-1 w-full bg-white/20">
                  <div className="h-1 bg-white/85 transition-all" style={{ width: videoProgress + "%" }} />
                </div>
              )}
              {videoNotice && <p role="status" aria-live="polite" className="mt-3 text-[11px] leading-relaxed text-white/75">{videoNotice}</p>}
              {videoFile && videoState === "ready" && (
                <p className="mt-2 text-[10px] text-white/60">{videoFile.name} · {(videoFile.size / (1024 * 1024)).toFixed(1)} MB</p>
              )}
              {videoFormat === "webm" && <p className="mt-1 text-[10px] text-white/60">WebM · MP4 nem támogatott ebben a böngészőben.</p>}
            </div>

            <p className="mt-5 text-[10px] leading-relaxed text-white/60">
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
