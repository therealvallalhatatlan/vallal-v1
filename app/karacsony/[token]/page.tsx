"use client";

import { useMemo, useRef, useState } from "react";
import { upload } from "@vercel/blob/client";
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
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [failed, setFailed] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [videoState, setVideoState] = useState<VideoState>("idle");
  const [videoProgress, setVideoProgress] = useState(0);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoFormat, setVideoFormat] = useState<"mp4" | "webm" | "">("");
  const [videoNotice, setVideoNotice] = useState("");
  const [shareUrl, setShareUrl] = useState("");
  const [uploadState, setUploadState] = useState<"idle" | "uploading" | "ready" | "error">("idle");
  const [uploadProgress, setUploadProgress] = useState(0);

  const src = useMemo(() => "/api/voice-packages/" + encodeURIComponent(token), [token]);

  const seek = (seconds: number) => {
    const player = audio.current;
    if (!player) return;
    player.currentTime = Math.max(0, Math.min(player.duration || duration || 0, player.currentTime + seconds));
    setCurrent(player.currentTime);
  };

  const createShareVideo = async () => {
    const player = audio.current;
    const background = backgroundVideo.current;
    const canvas = renderCanvas.current;

    if (!player || !background || !canvas) return;
    if (typeof MediaRecorder === "undefined" || typeof canvas.captureStream !== "function") {
      setVideoState("error");
      setVideoNotice("Ez a böngésző nem támogatja a videó készítését. A hangüzenet ettől még meghallgatható.");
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
    setShareUrl("");
    setUploadState("idle");
    setUploadProgress(0);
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
      setVideoNotice(format === "mp4" ? "Elkészült az MP4-videó. Most már mentheted vagy megoszthatod." : "Elkészült a videó WebM-formátumban. Most már mentheted vagy megoszthatod.");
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
    if (!videoFile) {
      setVideoNotice("A videófájl még nem készült el. Előbb készítsd el a videót.");
      return;
    }

    // First tap: upload the finished video directly from the browser to Blob.
    // The upload does not pass through a Vercel Function request body.
    if (!shareUrl) {
      setUploadState("uploading");
      setUploadProgress(0);
      setVideoNotice("A videó feltöltése folyamatban. Ezt követően megosztható linket kapsz.");

      try {
        const extension = videoFormat === "webm" ? "webm" : "mp4";
        const uploaded = await upload(
          `voice-package-shares/${token}/gift-video.${extension}`,
          videoFile,
          {
            access: "public",
            handleUploadUrl: `/api/voice-packages/${encodeURIComponent(token)}/video-upload`,
            contentType: extension === "webm" ? "video/webm" : "video/mp4",
            multipart: true,
            onUploadProgress: ({ percentage }) => {
              setUploadProgress(Math.round(percentage));
            },
          },
        );

        setShareUrl(uploaded.url);
        setUploadState("ready");
        setVideoNotice("A videó feltöltve. Kattints újra a LINK MEGOSZTÁSA gombra a továbbításhoz.");
      } catch (error) {
        setUploadState("error");
        setVideoNotice(
          error instanceof Error
            ? "A videó feltöltése nem sikerült: " + error.message
            : "A videó feltöltése nem sikerült. Próbáld újra.",
        );
      }
      return;
    }

    // Second tap: share a URL, not a local video file. This is supported
    // by more browsers and avoids file-share permission restrictions.
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: "Egy üzenet V.-től.",
          text: "Egy kis ajándék neked.",
          url: shareUrl,
        });
        setVideoNotice("A videó linkjét megosztottad.");
        return;
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") {
          setVideoNotice("A megosztást bezártad. A link lent továbbra is elérhető.");
          return;
        }
      }
    }

    try {
      if (!navigator.clipboard?.writeText) throw new Error("clipboard_unavailable");
      await navigator.clipboard.writeText(shareUrl);
      setVideoNotice("A megosztópanel nem érhető el, ezért a videó linkjét a vágólapra másoltam.");
    } catch {
      setVideoNotice("Az automatikus másolás nem érhető el. A megosztási linket lent kijelölheted és kimásolhatod.");
    }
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

            {videoState === "ready" ? (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={saveVideo}
                    className="flex min-h-12 items-center justify-center gap-2 border border-white/65 px-3 py-3 text-[10px] tracking-[.12em] text-white transition-colors hover:bg-white/10"
                  >
                    <span aria-hidden="true" className="text-base">↓</span>
                    LETÖLTÉS
                  </button>
                  <button
                    type="button"
                    onClick={shareVideoFile}
                    disabled={uploadState === "uploading"}
                    className="flex min-h-12 items-center justify-center gap-2 border border-white/65 px-3 py-3 text-[10px] tracking-[.12em] text-white transition-colors hover:bg-white/10 disabled:cursor-wait disabled:opacity-60"
                  >
                    <span aria-hidden="true" className="text-base">↗</span>
                    {uploadState === "uploading"
                      ? `FELTÖLTÉS ${uploadProgress}%`
                      : shareUrl
                        ? "LINK MEGOSZTÁSA"
                        : "MEGOSZTÁS"}
                  </button>
                </div>
                {uploadState === "uploading" && (
                  <div className="mt-4 h-1 w-full bg-white/20">
                    <div className="h-1 bg-white/85 transition-all" style={{ width: uploadProgress + "%" }} />
                  </div>
                )}
                {shareUrl && (
                  <div className="mt-4 w-full text-left">
                    <label className="mb-2 block text-[9px] tracking-[.18em] text-white/60" htmlFor="gift-share-url">
                      MEGOSZTHATÓ LINK
                    </label>
                    <input
                      id="gift-share-url"
                      type="url"
                      readOnly
                      value={shareUrl}
                      onFocus={event => event.currentTarget.select()}
                      aria-label="Megosztható videó linkje"
                      className="w-full border border-white/35 bg-black/25 px-3 py-3 text-[11px] text-white/85 outline-none"
                    />
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={createShareVideo}
                    disabled={videoState === "rendering"}
                    className="flex min-h-12 items-center justify-center border border-white/65 px-3 py-3 text-[10px] tracking-[.12em] text-white transition-colors hover:bg-white/10 disabled:cursor-wait disabled:opacity-60"
                  >
                    {videoState === "rendering" ? "KÉSZÜL…" : "LETÖLTÉS"}
                  </button>
                  <button
                    type="button"
                    onClick={createShareVideo}
                    disabled={videoState === "rendering"}
                    className="flex min-h-12 items-center justify-center border border-white/65 px-3 py-3 text-[10px] tracking-[.12em] text-white transition-colors hover:bg-white/10 disabled:cursor-wait disabled:opacity-60"
                  >
                    {videoState === "rendering" ? "KÉSZÜL…" : "MEGOSZTÁS"}
                  </button>
                </div>
                <p className="mt-4 text-[10px] leading-relaxed text-white/60">
                  Első kattintásra elkészítjük a személyes videódat. Utána ugyanitt le tudod tölteni vagy meg tudod osztani.
                </p>
              </>
            )}

            {videoState === "rendering" && (
              <>
                <div className="mt-4 flex justify-between text-[10px] tracking-[.12em] text-white/70">
                  <span>VIDEÓ KÉSZÍTÉSE</span>
                  <span>{videoProgress}%</span>
                </div>
                <div className="mt-2 h-1 w-full bg-white/20">
                  <div className="h-1 bg-white/85 transition-all" style={{ width: videoProgress + "%" }} />
                </div>
              </>
            )}

            {videoNotice && <p role="status" aria-live="polite" className="mt-4 text-[11px] leading-relaxed text-white/75">{videoNotice}</p>}
            {videoFile && videoState === "ready" && (
              <p className="mt-3 text-[10px] text-white/60">
                {videoFile.name} · {(videoFile.size / (1024 * 1024)).toFixed(1)} MB
                {videoFormat === "webm" ? " · WebM formátum" : " · MP4 formátum"}
              </p>
            )}
          </div>
        )}
      </section>
    </main>
  );
}
