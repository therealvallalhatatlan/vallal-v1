"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";

function formatTime(value: number) {
  if (!Number.isFinite(value) || value < 0) return "0:00";
  return Math.floor(value / 60) + ":" + String(Math.floor(value % 60)).padStart(2, "0");
}

const waveform = [
  .18,.25,.31,.22,.38,.48,.32,.24,.41,.58,.36,.29,.45,.67,.39,.28,.52,.76,.44,.33,
  .57,.86,.49,.36,.62,.94,.58,.4,.7,.83,.5,.34,.59,.78,.46,.31,.55,.72,.42,.29,
  .49,.65,.38,.26,.44,.57,.34,.23,.38,.49,.3,.2,.34,.42,.27,.18,.29,.36,.23,.15
];

export default function HangUzenetPage() {
  const params = useParams<{ id: string }>();
  const id = typeof params?.id === "string" ? params.id : "karacsony";
  const audioRef = useRef<HTMLAudioElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [src, setSrc] = useState("");
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);
  const progressRef = useRef({ current: 0, duration: 0 });
  progressRef.current = { current, duration };
  const label = useMemo(() => id.replace(/[-_]+/g, " ").trim(), [id]);

  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("src");
    setSrc(requested && (requested.startsWith("/") || requested.startsWith("https://"))
      ? requested
      : "/hangok/" + encodeURIComponent(id) + ".mp3");
  }, [id]);

  const togglePlayback = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio || !src) return;
    if (audio.paused) {
      try { await audio.play(); setPlaying(true); setError(false); }
      catch { setError(true); }
    } else {
      audio.pause();
      setPlaying(false);
    }
  }, [src]);

  const jump = useCallback((seconds: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = Math.max(0, Math.min(audio.duration || 0, audio.currentTime + seconds));
    setCurrent(audio.currentTime);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const audio = audioRef.current;
    if (!canvas || !audio) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    let frame = 0;
    let raf = 0;
    let analyser: AnalyserNode | null = null;
    let data: Uint8Array<ArrayBuffer> | null = null;
    let audioContext: AudioContext | null = null;
    let sourceNode: MediaElementAudioSourceNode | null = null;
    if (src.startsWith("/") && typeof window !== "undefined") {
      try {
        audioContext = new window.AudioContext();
        analyser = audioContext.createAnalyser();
        analyser.fftSize = 128;
        sourceNode = audioContext.createMediaElementSource(audio);
        sourceNode.connect(analyser);
        analyser.connect(audioContext.destination);
        data = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
      } catch { analyser = null; }
    }
    const draw = () => {
      const width = canvas.clientWidth || 320;
      const height = canvas.clientHeight || 76;
      const ratio = window.devicePixelRatio || 1;
      if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
        canvas.width = Math.round(width * ratio);
        canvas.height = Math.round(height * ratio);
      }
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, width, height);
      if (analyser && data && !audio.paused) analyser.getByteFrequencyData(data);
      const gap = 3;
      const barWidth = Math.max(2, (width - gap * (waveform.length - 1)) / waveform.length);
      waveform.forEach((base, index) => {
        let amount = base;
        if (analyser && data && !audio.paused) {
          amount = .12 + (data[Math.floor(index / waveform.length * data.length)] / 255) * .88;
        } else if (!audio.paused) {
          amount *= .55 + Math.abs(Math.sin(frame * .055 + index * .62)) * .85;
        }
        const barHeight = Math.max(3, amount * height * .78);
        context.fillStyle = index / waveform.length < (progressRef.current.duration ? progressRef.current.current / progressRef.current.duration : 0)
          ? "#e5eee0" : "rgba(235,240,232,.4)";
        context.fillRect(index * (barWidth + gap), (height - barHeight) / 2, barWidth, barHeight);
      });
      frame += 1;
      raf = window.requestAnimationFrame(draw);
    };
    raf = window.requestAnimationFrame(draw);
    return () => {
      window.cancelAnimationFrame(raf);
      try { sourceNode?.disconnect(); analyser?.disconnect(); } catch {}
      if (audioContext && audioContext.state !== "closed") void audioContext.close();
    };
  }, [src]);

  return (
    <main className="audio-page">
      <video className="background-video" src="/videos/video3_vertical.mp4" autoPlay muted loop playsInline preload="auto" aria-hidden="true" />
      <div className="background-shade" />
      <div className="grain" aria-hidden="true" />
      <section className="player-shell" aria-label="Hangüzenet-lejátszó">
        <header className="brand">
          <span className="brand-name">Vállalhatatlan</span>
          <span className="eyebrow">KARÁCSONYI HANGÜZENET</span>
        </header>

        <div className="message-copy">
          <span className="eyebrow">EGY KIS AJÁNDÉK NEKED</span>
          <h1>{label || "Karácsonyi üzenet"}</h1>
          <p>Van valami, amit inkább elmondok.</p>
        </div>

        <audio
          ref={audioRef}
          src={src || undefined}
          preload="metadata"
          onLoadedMetadata={(event) => { setDuration(event.currentTarget.duration || 0); setReady(true); setError(false); }}
          onTimeUpdate={(event) => setCurrent(event.currentTarget.currentTime)}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onError={() => { setError(true); setReady(false); }}
        />

        <div className="wave-wrap">
          <canvas ref={canvasRef} className="wave-canvas" aria-label="Hangvizualizáció" />
        </div>
        <div className="time-row"><span>{formatTime(current)}</span><span>{duration ? formatTime(duration) : "--:--"}</span></div>
        <input
          className="seek"
          aria-label="Lejátszás pozíciója"
          type="range"
          min="0"
          max={duration || 100}
          step="0.1"
          value={Math.min(current, duration || 100)}
          onChange={(event) => {
            const next = Number(event.target.value);
            if (audioRef.current) audioRef.current.currentTime = next;
            setCurrent(next);
          }}
          style={{ "--progress": duration ? (current / duration) * 100 + "%" : "0%" } as React.CSSProperties}
        />
        <div className="controls">
          <button className="skip" onClick={() => jump(-15)} aria-label="15 másodperc vissza"><span>↶</span><small>15</small></button>
          <button className="play" onClick={togglePlayback} aria-label={playing ? "Szünet" : "Lejátszás"} disabled={!src}>
            {playing ? <span className="pause-icon"><i /><i /></span> : <span className="play-icon" />}
          </button>
          <button className="skip" onClick={() => jump(15)} aria-label="15 másodperc előre"><span>↷</span><small>15</small></button>
        </div>
        <p className="footnote" aria-live="polite">{error ? "A hangfájl még nem érhető el." : ready ? "Egy üzenet V.-től." : "Egy üzenet V.-től."}</p>
      </section>

      <style jsx>{`
        .audio-page{position:relative;isolation:isolate;display:flex;align-items:center;justify-content:center;min-height:100svh;overflow:hidden;padding:28px 18px;background:#070907;color:#f1f3ee;font-family:Arial,Helvetica,sans-serif}
        .background-video{position:fixed;inset:0;z-index:-3;width:100%;height:100%;object-fit:cover;object-position:center}
        .background-shade{position:fixed;inset:0;z-index:-2;background:linear-gradient(180deg,rgba(4,7,5,.58),rgba(4,7,5,.72) 48%,rgba(4,7,5,.88)),radial-gradient(ellipse at center,rgba(13,20,14,.12),rgba(0,0,0,.62))}
        .grain{position:fixed;inset:0;z-index:-1;pointer-events:none;opacity:.1;background-image:repeating-linear-gradient(0deg,transparent 0,rgba(255,255,255,.12) 1px,transparent 2px,transparent 4px);mix-blend-mode:screen}
        .player-shell{position:relative;width:min(100%,390px);padding:clamp(28px,7vh,58px) 25px 30px;border:1px solid rgba(235,242,232,.2);border-radius:20px;background:rgba(5,8,6,.48);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);box-shadow:0 24px 80px rgba(0,0,0,.28);display:flex;flex-direction:column}
        .brand{text-align:center;margin-bottom:clamp(48px,10vh,88px)}
        .brand-name{display:block;font:italic 28px Georgia,serif;letter-spacing:-.055em;color:#f1f3ee}
        .eyebrow{display:block;font-size:9px;letter-spacing:.27em;color:rgba(230,237,226,.7)}
        .brand .eyebrow{margin-top:12px}
        .message-copy{text-align:center;margin-bottom:28px}
        .message-copy h1{font:400 25px Georgia,serif;text-transform:capitalize;margin:10px 0 7px}
        .message-copy p{font-size:12px;color:rgba(232,238,229,.7);margin:0}
        .wave-wrap{height:82px;display:flex;align-items:center}
        .wave-canvas{display:block;width:100%;height:100%}
        audio{display:none}
        .time-row{display:flex;justify-content:space-between;font:11px monospace;color:rgba(238,243,235,.78);margin-top:4px}
        .seek{width:100%;height:3px;margin:13px 0 7px;appearance:none;border-radius:99px;background:linear-gradient(to right,#e5eee0 0%,#e5eee0 var(--progress),rgba(235,242,232,.25) var(--progress),rgba(235,242,232,.25) 100%);outline:none}
        .seek::-webkit-slider-thumb{appearance:none;width:11px;height:11px;border-radius:50%;background:#f1f4ee;border:0;box-shadow:0 0 10px rgba(230,245,222,.35)}
        .seek::-moz-range-thumb{width:11px;height:11px;border-radius:50%;background:#f1f4ee;border:0}
        .controls{display:flex;align-items:center;justify-content:center;gap:35px;margin:20px 0 17px}
        button{color:inherit;border:0;cursor:pointer}
        .play{width:66px;height:66px;border:1px solid rgba(242,246,238,.86);border-radius:50%;background:rgba(238,244,233,.1);display:grid;place-items:center;transition:background .18s,transform .18s}
        .play:active{transform:scale(.95);background:rgba(238,244,233,.2)}
        .play:disabled{opacity:.55;cursor:not-allowed}
        .play-icon{width:0;height:0;border-top:9px solid transparent;border-bottom:9px solid transparent;border-left:14px solid #f1f4ee;margin-left:3px}
        .pause-icon{display:flex;gap:5px}.pause-icon i{display:block;width:4px;height:18px;border-radius:2px;background:#f1f4ee}
        .skip{width:44px;height:44px;background:transparent;display:flex;align-items:center;justify-content:center;position:relative;color:rgba(242,246,238,.86)}
        .skip span{font:29px Arial;line-height:1}.skip small{position:absolute;font:9px monospace;top:21px}
        .footnote{text-align:center;font:14px Georgia,serif;letter-spacing:.025em;color:rgba(238,243,235,.8);margin:7px 0 0}
        @media(max-height:700px){.player-shell{padding-top:25px;padding-bottom:24px}.brand{margin-bottom:35px}.message-copy{margin-bottom:16px}.wave-wrap{height:65px}.controls{margin:12px 0}}
        @media(prefers-reduced-motion:reduce){.play{transition:none}}
      `}</style>
    </main>
  );
}
