"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { upload } from "@vercel/blob/client";

function time(value: number) {
  if (!Number.isFinite(value) || value < 0) return "0:00";
  return Math.floor(value / 60) + ":" + String(Math.floor(value % 60)).padStart(2, "0");
}

type VideoState = "idle" | "rendering" | "ready" | "error";

export default function KaracsonyAudioPlayer({ token, demo = false, individual = false }: { token?: string; demo?: boolean; individual?: boolean }) {
  const audio = useRef<HTMLAudioElement>(null);
  const backgroundVideo = useRef<HTMLVideoElement>(null);
  const renderCanvas = useRef<HTMLCanvasElement>(null);
  const waveformCanvas = useRef<HTMLCanvasElement>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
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
  const [replyOpen, setReplyOpen] = useState(false);
  const [replyState, setReplyState] = useState<"idle" | "recording" | "preview" | "uploading" | "sent" | "error">("idle");
  const [replySecondsRemaining, setReplySecondsRemaining] = useState(90);
  const [replyDuration, setReplyDuration] = useState(0);
  const [replyFile, setReplyFile] = useState<File | null>(null);
  const [replyPreviewUrl, setReplyPreviewUrl] = useState("");
  const [replyNotice, setReplyNotice] = useState("");
  const [replyAlreadySent, setReplyAlreadySent] = useState(false);
  const replyRecorderRef = useRef<MediaRecorder | null>(null);
  const replyStreamRef = useRef<MediaStream | null>(null);
  const replyChunksRef = useRef<BlobPart[]>([]);
  const replyTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const replyStartedAtRef = useRef(0);
  const replyPreviewUrlRef = useRef("");

  const src = useMemo(() => individual
    ? "/api/individual-voice/" + encodeURIComponent(token || "")
    : demo
      ? "/api/voice-demo"
      : "/api/voice-packages/" + encodeURIComponent(token || ""),
    [token, demo, individual]);

  useEffect(() => {
    if (demo) return;
    let cancelled = false;
    fetch(src + "/reply", { cache: "no-store" })
      .then(async response => {
        if (!response.ok) return null;
        return response.json();
      })
      .then(result => {
        if (!cancelled && result?.hasReply) {
          setReplyAlreadySent(true);
          setReplyNotice("Ehhez az ajándékhoz már érkezett válasz. Köszönöm!");
        }
      })
      .catch(() => {
        // The reply status check is best-effort; the server enforces one reply.
      });
    return () => { cancelled = true; };
  }, [src, demo]);

  useEffect(() => {
    if (!replyOpen) return;
    const previousBodyOverflow = document.body.style.overflow;
    const previousOverscroll = document.documentElement.style.overscrollBehaviorY;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overscrollBehaviorY = "none";
    return () => {
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overscrollBehaviorY = previousOverscroll;
    };
  }, [replyOpen]);

  useEffect(() => {
    return () => {
      if (replyTimerRef.current) window.clearInterval(replyTimerRef.current);
      if (replyRecorderRef.current && replyRecorderRef.current.state !== "inactive") {
        try { replyRecorderRef.current.stop(); } catch { /* Ignore unmount cleanup errors. */ }
      }
      replyStreamRef.current?.getTracks().forEach(track => track.stop());
      if (replyPreviewUrlRef.current) URL.revokeObjectURL(replyPreviewUrlRef.current);
    };
  }, []);

  useEffect(() => {
    const canvas = waveformCanvas.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    let animationFrame = 0;
    const samples = new Uint8Array(1024);
    let waveformGain = 1;

    const draw = () => {
      const width = canvas.width;
      const height = canvas.height;
      const middle = height / 2;
      context.clearRect(0, 0, width, height);

      const analyser = analyserRef.current;
      if (playing && analyser) {
        analyser.getByteTimeDomainData(samples);

        // Phones often deliver much quieter voice levels. Normalize each frame
        // so the waveform remains visible without changing the actual audio.
        let average = 0;
        for (let i = 0; i < samples.length; i += 1) average += samples[i];
        average /= samples.length;

        let peak = 0;
        for (let i = 0; i < samples.length; i += 1) {
          peak = Math.max(peak, Math.abs(samples[i] - average));
        }

        const targetGain = Math.min(18, Math.max(1.4, 38 / Math.max(peak, 2.2)));
        waveformGain += (targetGain - waveformGain) * (targetGain > waveformGain ? 0.28 : 0.12);

        context.beginPath();
        const points = 300;
        for (let i = 0; i < points; i += 1) {
          const sampleIndex = Math.floor((i / (points - 1)) * (samples.length - 1));
          const amplitude = (samples[sampleIndex] - average) * waveformGain;
          const x = (i / (points - 1)) * width;
          const y = Math.max(3, Math.min(height - 3, middle + amplitude));
          if (i === 0) context.moveTo(x, y);
          else context.lineTo(x, y);
        }
        context.strokeStyle = "rgba(235,239,230,0.98)";
        context.lineWidth = 2.4;
        context.lineJoin = "round";
        context.lineCap = "round";
        context.shadowColor = "rgba(220,232,218,0.58)";
        context.shadowBlur = 9;
        context.stroke();
        context.shadowBlur = 0;
      } else {
        context.beginPath();
        context.moveTo(0, middle);
        context.lineTo(width, middle);
        context.strokeStyle = "rgba(235,239,230,0.22)";
        context.lineWidth = 1;
        context.stroke();
      }

      animationFrame = window.requestAnimationFrame(draw);
    };

    draw();
    return () => window.cancelAnimationFrame(animationFrame);
  }, [playing]);

  const clearReplyTimer = () => {
    if (replyTimerRef.current) {
      window.clearInterval(replyTimerRef.current);
      replyTimerRef.current = null;
    }
  };

  const startReplyRecording = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setReplyState("error");
      setReplyNotice("Ez a böngésző nem támogatja a hangfelvételt. Próbáld meg egy másik, naprakész böngészőben.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      replyStreamRef.current = stream;

      const supportedTypes = [
        "audio/webm;codecs=opus",
        "audio/mp4",
        "audio/ogg;codecs=opus",
        "audio/webm",
      ];
      const mimeType = supportedTypes.find(type => MediaRecorder.isTypeSupported(type));
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      if (replyPreviewUrlRef.current) URL.revokeObjectURL(replyPreviewUrlRef.current);
      replyPreviewUrlRef.current = "";
      setReplyPreviewUrl("");
      setReplyFile(null);
      setReplyNotice("");
      setReplySecondsRemaining(90);
      setReplyDuration(0);
      replyChunksRef.current = [];
      replyStartedAtRef.current = Date.now();
      replyRecorderRef.current = recorder;

      recorder.ondataavailable = event => {
        if (event.data && event.data.size > 0) replyChunksRef.current.push(event.data);
      };

      recorder.onerror = () => {
        clearReplyTimer();
        setReplyState("error");
        setReplyNotice("Hiba történt a hangfelvétel közben. Próbáld meg újra.");
        stream.getTracks().forEach(track => track.stop());
      };

      recorder.onstop = () => {
        clearReplyTimer();
        stream.getTracks().forEach(track => track.stop());
        const elapsed = Math.min(90, Math.max(1, Math.round((Date.now() - replyStartedAtRef.current) / 1000)));
        const mime = recorder.mimeType || "audio/webm";
        const blob = new Blob(replyChunksRef.current, { type: mime });

        if (!blob.size) {
          setReplyState("error");
          setReplyNotice("Nem sikerült rögzíteni a hangot. Ellenőrizd a mikrofonengedélyt, és próbáld újra.");
          return;
        }

        const extension = mime.includes("mp4") ? "m4a" : mime.includes("ogg") ? "ogg" : "webm";
        const file = new File([blob], "valasz-v-nek." + extension, { type: mime.split(";")[0] });
        const previewUrl = URL.createObjectURL(file);
        replyPreviewUrlRef.current = previewUrl;
        setReplyFile(file);
        setReplyPreviewUrl(previewUrl);
        setReplyDuration(elapsed);
        setReplySecondsRemaining(90 - elapsed);
        setReplyState("preview");
        setReplyNotice("Hallgasd vissza. Ha megfelel, küldd el V.-nek.");
      };

      recorder.start(250);
      setReplyState("recording");
      setReplyNotice("A mikrofon aktív. Beszélj nyugodtan, legfeljebb 90 másodperced van.");

      replyTimerRef.current = window.setInterval(() => {
        const elapsed = Math.min(90, Math.floor((Date.now() - replyStartedAtRef.current) / 1000));
        setReplySecondsRemaining(Math.max(0, 90 - elapsed));
        if (elapsed >= 90 && recorder.state !== "inactive") {
          recorder.stop();
        }
      }, 200);
    } catch (error) {
      replyStreamRef.current?.getTracks().forEach(track => track.stop());
      replyStreamRef.current = null;
      setReplyState("error");
      const name = error instanceof Error ? error.name : "";
      setReplyNotice(
        name === "NotAllowedError" || name === "PermissionDeniedError"
          ? "A mikrofon használatát nem engedélyezted. A böngésző címsoránál bekapcsolhatod a mikrofonengedélyt."
          : "Nem sikerült elindítani a mikrofont. Ellenőrizd a mikrofon csatlakozását, majd próbáld újra."
      );
    }
  };

  const stopReplyRecording = () => {
    clearReplyTimer();
    const recorder = replyRecorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      recorder.stop();
    }
  };

  const discardReplyRecording = () => {
    clearReplyTimer();
    if (replyPreviewUrlRef.current) URL.revokeObjectURL(replyPreviewUrlRef.current);
    replyPreviewUrlRef.current = "";
    setReplyPreviewUrl("");
    setReplyFile(null);
    setReplyDuration(0);
    setReplySecondsRemaining(90);
    setReplyNotice("");
    setReplyState("idle");
  };

  const sendReplyRecording = async () => {
    if (!replyFile || replyDuration < 1 || replyDuration > 90) return;
    setReplyState("uploading");
    setReplyNotice("A hangüzenet feltöltése folyamatban…");

    try {
      const form = new FormData();
      form.set("audio", replyFile);
      form.set("durationSeconds", String(replyDuration));
      const response = await fetch(src + "/reply", { method: "POST", body: form });
      const result = await response.json();

      if (response.status === 409 || result.error === "already_replied") {
        setReplyAlreadySent(true);
        setReplyState("sent");
        setReplyNotice("Ehhez az ajándékhoz már érkezett válasz. Köszönöm!");
        return;
      }
      if (!response.ok) {
        const messages: Record<string, string> = {
          invalid_file: "A felvétel túl nagy vagy üres. Próbáld újra.",
          invalid_audio_type: "Ezt a hangformátumot nem tudjuk fogadni.",
          invalid_duration: "A felvétel hossza nem megfelelő.",
          upload_failed: "A hangfájl feltöltése nem sikerült. Próbáld újra.",
          save_failed: "A hangüzenet mentése nem sikerült. Próbáld újra.",
          rate_limited: "Túl sok küldési kísérlet történt. Próbáld meg később.",
        };
        throw new Error(messages[result.error] || "A küldés nem sikerült. Próbáld meg újra.");
      }

      setReplyAlreadySent(true);
      setReplyState("sent");
      setReplyNotice("Elküldted a hangüzenetedet V.-nek. Köszönöm!");
      if (replyPreviewUrlRef.current) URL.revokeObjectURL(replyPreviewUrlRef.current);
      replyPreviewUrlRef.current = "";
      setReplyPreviewUrl("");
      setReplyFile(null);
    } catch (error) {
      setReplyState("preview");
      setReplyNotice(error instanceof Error ? error.message : "A küldés nem sikerült. Próbáld újra.");
    }
  };


  const ensureAudioGraph = () => {
    const player = audio.current;
    if (!player) throw new Error("A lejátszó nem érhető el.");
if (!audioContextRef.current) {
      const AudioContextConstructor =
        window.AudioContext ||
        (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioContextConstructor) {
        throw new Error("Ez a böngésző nem támogatja a hangvizualizációt.");
      }
      const audioContext = new AudioContextConstructor();
      const source = audioContext.createMediaElementSource(player);
      const analyser = audioContext.createAnalyser();
      const destination = audioContext.createMediaStreamDestination();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.78;
      source.connect(analyser);
      analyser.connect(audioContext.destination);
      analyser.connect(destination);
      audioContextRef.current = audioContext;
      audioSourceRef.current = source;
      analyserRef.current = analyser;
      audioDestinationRef.current = destination;
    }
    const audioContext = audioContextRef.current;
    const audioDestination = audioDestinationRef.current;
    if (!audioContext || !audioDestination) throw new Error("A hangcsatorna nem készíthető elő.");
    return { audioContext, audioDestination };
  };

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

      // The exported video uses the same live analyser signal as the on-page waveform.
      const videoWaveSamples = new Uint8Array(1024);
      let videoWaveGain = 1;
      const drawVideoWaveform = () => {
        const analyser = analyserRef.current;
        const waveWidth = width * 0.78;
        const waveHeight = 104;
        const waveLeft = (width - waveWidth) / 2;
        const waveTop = height * 0.69 - waveHeight / 2;
        const middle = waveTop + waveHeight / 2;

        context.save();
        if (analyser) {
          analyser.getByteTimeDomainData(videoWaveSamples);

          let average = 0;
          for (let i = 0; i < videoWaveSamples.length; i += 1) average += videoWaveSamples[i];
          average /= videoWaveSamples.length;

          let peak = 0;
          for (let i = 0; i < videoWaveSamples.length; i += 1) {
            peak = Math.max(peak, Math.abs(videoWaveSamples[i] - average));
          }

          const targetGain = Math.min(18, Math.max(1.4, 38 / Math.max(peak, 2.2)));
          videoWaveGain += (targetGain - videoWaveGain) * (targetGain > videoWaveGain ? 0.28 : 0.12);

          context.beginPath();
          const points = 300;
          for (let i = 0; i < points; i += 1) {
            const sampleIndex = Math.floor((i / (points - 1)) * (videoWaveSamples.length - 1));
            const amplitude = (videoWaveSamples[sampleIndex] - average) * videoWaveGain;
            const x = waveLeft + (i / (points - 1)) * waveWidth;
            const y = Math.max(waveTop + 3, Math.min(waveTop + waveHeight - 3, middle + amplitude));
            if (i === 0) context.moveTo(x, y);
            else context.lineTo(x, y);
          }
          context.strokeStyle = "rgba(235,239,230,0.98)";
          context.lineWidth = 2.8;
          context.lineJoin = "round";
          context.lineCap = "round";
          context.shadowColor = "rgba(220,232,218,0.62)";
          context.shadowBlur = 12;
          context.stroke();
          context.shadowBlur = 0;
        } else {
          context.beginPath();
          context.moveTo(waveLeft, middle);
          context.lineTo(waveLeft + waveWidth, middle);
          context.strokeStyle = "rgba(235,239,230,0.22)";
          context.lineWidth = 1;
          context.stroke();
        }
        context.restore();
      };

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

        drawVideoWaveform();
      };

      drawFrame();
      canvasStream = canvas.captureStream(24);

      const { audioContext, audioDestination } = ensureAudioGraph();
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
        const pathname = demo
          ? `voice-package-demo-shares/demo/gift-video.${extension}`
          : individual
            ? `voice-package-individual-shares/${token || ""}/gift-video.${extension}`
            : `voice-package-shares/${token || ""}/gift-video.${extension}`;
        const handleUploadUrl = demo
          ? "/api/voice-demo/video-upload"
          : individual
            ? `/api/individual-voice/${encodeURIComponent(token || "")}/video-upload`
            : `/api/voice-packages/${encodeURIComponent(token || "")}/video-upload`;
        const uploaded = await upload(
          pathname,
          videoFile,
          {
            access: "public",
            handleUploadUrl,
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
    <main className="relative isolate flex min-h-[100svh] min-h-[100dvh] items-center justify-center overflow-hidden bg-[#080a09] px-4 py-4 text-[#f2f4ef] sm:px-6 sm:py-7">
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
        <div className="mb-6">
          <p className="text-[11px] font-medium tracking-[.25em] text-white/85">EGY KIS AJÁNDÉK NEKED</p>
          <h1 className="mt-3 text-[26px] leading-tight text-white" style={{ fontFamily: "Georgia,serif" }}>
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

        <div className="w-full" role="img" aria-label="A lejátszott hang valós idejű waveformja">
          <canvas
            ref={waveformCanvas}
            width={720}
            height={120}
            className="block h-[68px] w-full"
          />
        </div>

        <div className="mt-6 flex items-center justify-center gap-7">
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
                  try {
                    const { audioContext } = ensureAudioGraph();
                    if (audioContext.state === "suspended") await audioContext.resume();
                  } catch {
                    // Keep playback available even if the visualizer is unsupported.
                  }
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
          <div className="mt-7 w-full border-t border-white/25 pt-5">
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

            {!demo && (
              <div className="mt-4 border-t border-white/15 pt-4">
                <button
                  type="button"
                  onClick={() => setReplyOpen(true)}
                  disabled={replyAlreadySent}
                  className="flex min-h-12 w-full items-center justify-center gap-2 border border-white/80 bg-white/[.04] px-4 py-3 text-[11px] font-medium tracking-[.16em] text-white transition-colors hover:bg-white/10 disabled:cursor-default disabled:border-white/30 disabled:text-white/65"
                >
                  <span aria-hidden="true" className="text-base">↩</span>
                  {replyAlreadySent ? "MÁR VÁLASZOLTÁL V.-NEK" : "Visszaüzenek V-nek"}
                </button>

                {replyAlreadySent && replyNotice && (
                  <p className="mt-3 text-center text-[11px] leading-relaxed text-white/65">{replyNotice}</p>
                )}
              </div>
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

      {replyOpen && !replyAlreadySent && (
        <div
          className="fixed inset-0 z-[100] flex min-h-[100svh] min-h-[100dvh] items-center justify-center overflow-y-auto overscroll-y-contain bg-black/40 px-4 py-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reply-dialog-title"
        >
          <div className="relative w-full max-w-sm bg-black/25 p-5 text-left shadow-2xl backdrop-blur-md sm:p-6">
            <div className="mb-5 flex items-center justify-between border-b border-white/15 pb-4">
              <p className="text-[9px] tracking-[.22em] text-white/55">VÁLASZÜZENET</p>
              <button
                type="button"
                aria-label="Bezárás"
                onClick={() => {
                  if (replyState === "recording") stopReplyRecording();
                  setReplyOpen(false);
                }}
                className="flex h-9 w-9 items-center justify-center border border-white/25 text-lg text-white/75 transition-colors hover:bg-white/10"
              >
                ×
              </button>
            </div>

            <div className="mb-5 flex items-center justify-between gap-3">
              <h2 id="reply-dialog-title" className="text-[21px] leading-tight text-white" style={{ fontFamily: "Georgia,serif" }}>
                Visszaüzenek V.-nek
              </h2>
              {replyState === "recording" && (
                <span role="status" aria-label="Felvétel folyamatban" className="flex shrink-0 items-center gap-2 text-[9px] tracking-[.16em] text-red-400">
                  <span aria-hidden="true" className="h-2 w-2 rounded-full bg-red-500 animate-pulse" />
                  REC
                </span>
              )}
            </div>

            <div className="mb-4 flex items-center justify-between">
              <p className="text-[10px] tracking-[.18em] text-white/65">HANGÜZENET V.-NEK</p>
              <p className="font-mono text-sm tabular-nums text-white">
                {time(replySecondsRemaining)} <span className="text-white/45">/ 1:30</span>
              </p>
            </div>

            {replyState === "recording" && (
              <>
                <div className="mb-4 h-1 w-full bg-white/15">
                  <div
                    className="h-1 bg-red-500 transition-all"
                    style={{ width: ((90 - replySecondsRemaining) / 90 * 100) + "%" }}
                  />
                </div>
                <p className="mb-5 text-xs leading-relaxed text-white/65">
                  A felvétel folyamatban van. A 90 másodperc végén automatikusan leáll.
                </p>
                <button
                  type="button"
                  onClick={stopReplyRecording}
                  className="w-full border border-white/75 px-4 py-3 text-[10px] tracking-[.14em] text-white hover:bg-white/10"
                >
                  FELVÉTEL LEÁLLÍTÁSA
                </button>
              </>
            )}

            {(replyState === "idle" || replyState === "error") && (
              <>
                <p className="mb-5 text-xs leading-relaxed text-white/65">
                  Legfeljebb 90 másodpercben válaszolhatsz. A felvételt elküldés előtt visszahallgathatod.
                </p>
                <button
                  type="button"
                  onClick={() => void startReplyRecording()}
                  className="w-full border border-white/75 px-4 py-3 text-[10px] tracking-[.14em] text-white hover:bg-white/10"
                >
                  <span aria-hidden="true" className="mr-2 text-red-400">●</span>
                  FELVÉTEL INDÍTÁSA
                </button>
              </>
            )}

            {replyState === "preview" && replyPreviewUrl && (
              <>
                <audio controls preload="metadata" src={replyPreviewUrl} className="mb-4 w-full" />
                <p className="mb-4 text-[11px] text-white/65">
                  Felvétel hossza: {time(replyDuration)} · {(replyFile?.size || 0) / 1024 < 1
                    ? "< 1 KB"
                    : ((replyFile?.size || 0) / 1024).toFixed(0) + " KB"}
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={discardReplyRecording}
                    className="border border-white/40 px-3 py-3 text-[10px] tracking-[.12em] text-white/80 hover:bg-white/10"
                  >
                    ÚJRAFELVÉTEL
                  </button>
                  <button
                    type="button"
                    onClick={() => void sendReplyRecording()}
                    className="border border-white/85 bg-white px-3 py-3 text-[10px] font-medium tracking-[.12em] text-black hover:bg-white/90"
                  >
                    ELKÜLDÖM V.-NEK
                  </button>
                </div>
              </>
            )}

            {replyState === "uploading" && (
              <div className="py-3 text-center text-xs text-white/70">
                <span className="mb-2 block animate-pulse text-lg">●</span>
                A hangüzenet mentése…
              </div>
            )}

            {replyNotice && (
              <p role="status" aria-live="polite" className="mt-4 text-[11px] leading-relaxed text-white/70">
                {replyNotice}
              </p>
            )}
          </div>
        </div>
      )}
    </main>
  );
}