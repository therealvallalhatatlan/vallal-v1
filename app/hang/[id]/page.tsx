"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";

function formatTime(value: number) {
  if (!Number.isFinite(value) || value < 0) return "0:00";
  const minutes = Math.floor(value / 60);
  const seconds = Math.floor(value % 60);
  return minutes + ":" + String(seconds).padStart(2, "0");
}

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
    const params = new URLSearchParams(window.location.search);
    const requested = params.get("src");
    // A QR may point to a local /hangok/<id>.mp3 file or to a public HTTPS audio URL.
    if (requested && (requested.startsWith("/") || requested.startsWith("https://"))) {
      setSrc(requested);
    } else {
      setSrc("/hangok/" + encodeURIComponent(id) + ".mp3");
    }
  }, [id]);

  const togglePlayback = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio || !src) return;
    if (audio.paused) {
      try {
        await audio.play();
        setPlaying(true);
        setError(false);
      } catch {
        setError(true);
      }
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
    let analyser: AnalyserNode | null = null;
    let data: Uint8Array<ArrayBuffer> | null = null;
    let audioContext: AudioContext | null = null;
    let sourceNode: MediaElementAudioSourceNode | null = null;

    // Web Audio analysis is enabled for same-origin files. Remote hosts can still play,
    // with a gently animated fallback waveform, without requiring CORS configuration.
    const isLocal = src.startsWith("/");
    if (isLocal && typeof window !== "undefined") {
      try {
        const AudioContextClass = window.AudioContext;
        audioContext = new AudioContextClass();
        analyser = audioContext.createAnalyser();
        analyser.fftSize = 128;
        sourceNode = audioContext.createMediaElementSource(audio);
        sourceNode.connect(analyser);
        analyser.connect(audioContext.destination);
        data = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
      } catch {
        analyser = null;
      }
    }

    const draw = () => {
      const width = canvas.clientWidth || 320;
      const height = canvas.clientHeight || 112;
      const ratio = window.devicePixelRatio || 1;
      if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
        canvas.width = Math.round(width * ratio);
        canvas.height = Math.round(height * ratio);
      }
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, width, height);

      if (analyser && data && !audio.paused) analyser.getByteFrequencyData(data);
      const bars =  sixtyBars;
      const gap = 3;
      const barWidth = Math.max(2, (width - gap * (bars.length - 1)) / bars.length);
      const center = height / 2;

      bars.forEach((base, index) => {
        let amount = base;
        if (analyser && data && !audio.paused) {
          amount = 0.12 + (data[Math.floor(index / bars.length * data.length)] / 255) * 0.88;
        } else if (!audio.paused) {
          amount *= 0.55 + Math.abs(Math.sin(frame * 0.055 + index * 0.62)) * 0.85;
        }
        const barHeight = Math.max(3, amount * (height * 0.82));
        const x = index * (barWidth + gap);
        context.fillStyle = index / bars.length < (progressRef.current.duration ? progressRef.current.current / progressRef.current.duration : 0) ? "#e5f4df" : "rgba(224,235,222,.48)";
        context.fillRect(x, center - barHeight / 2, barWidth, barHeight);
      });
      frame += 1;
      if (playing) frame = frame % 100000;
      raf = window.requestAnimationFrame(draw);
    };

    let raf = window.requestAnimationFrame(draw);
    return () => {
      window.cancelAnimationFrame(raf);
      try { sourceNode?.disconnect(); analyser?.disconnect(); } catch {}
      if (audioContext && audioContext.state !== "closed") void audioContext.close();
    };
  }, [src, playing]);

  return (
    <main className="gift-audio-page">
      <div className="grain" aria-hidden="true" />
      <section className="player-shell">
        <header className="brand">
          <div className="brand-mark">V.</div>
          <div className="brand-name">Vállalhatatlan</div>
          <div className="eyebrow">KARÁCSONYI HANGÜZENET</div>
        </header>

        <div className="artwork" aria-hidden="true">
          <div className="art-glow" />
          <div className="art-orbit orbit-one" />
          <div className="art-orbit orbit-two" />
          <div className="art-letter">V</div>
          <div className="art-caption">PRIVATE TRANSMISSION<br />HOLIDAY / 2026</div>
        </div>

        <div className="message-copy">
          <span className="eyebrow">EGY KIS AJÁNDÉK NEKED</span>
          <h1>{label || "Karácsonyi üzenet"}</h1>
          <p>Van valami, amit inkább elmondok.</p>
        </div>

        <div className="wave-wrap">
          <canvas ref={canvasRef} className="wave-canvas" aria-label="Hangvizualizáció" />
        </div>

        <audio
          ref={audioRef}
          src={src || undefined}
          preload="metadata"
          onLoadedMetadata={(event) => {
            setDuration(event.currentTarget.duration || 0);
            setReady(true);
            setError(false);
          }}
          onTimeUpdate={(event) => setCurrent(event.currentTarget.currentTime)}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onError={() => { setError(true); setReady(false); }}
        />

        <div className="time-row">
          <span>{formatTime(current)}</span>
          <span>{duration ? formatTime(duration) : "--:--"}</span>
        </div>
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
          <button className="skip" onClick={() => jump(-15)} aria-label="15 másodperc vissza">
            <span className="skip-icon">↶</span><small>15</small>
          </button>
          <button className="play" onClick={togglePlayback} aria-label={playing ? "Szünet" : "Lejátszás"} disabled={!src}>
            {playing ? <span className="pause-icon"><i /><i /></span> : <span className="play-icon" />}
          </button>
          <button className="skip" onClick={() => jump(15)} aria-label="15 másodperc előre">
            <span className="skip-icon">↷</span><small>15</small>
          </button>
        </div>

        <div className="footnote">
          {error ? "A hangfájl még nem érhető el." : ready ? "Egy üzenet V.-től." : "Egy üzenet V.-től."}
        </div>
        <div className="gift-stamp" aria-hidden="true">✳</div>
      </section>

      <style jsx>{`
        .gift-audio-page{min-height:100svh;background:#080a09;color:#f1f1ec;display:flex;align-items:center;justify-content:center;padding:24px 18px;position:relative;overflow:hidden;font-family:Arial,Helvetica,sans-serif}
        .gift-audio-page:before{content:"";position:fixed;inset:0;background:radial-gradient(ellipse at 50% 32%,rgba(107,130,104,.16),transparent 48%),linear-gradient(180deg,#0b0e0c,#050605);pointer-events:none}
        .grain{position:fixed;inset:0;pointer-events:none;opacity:.13;background-image:repeating-linear-gradient(0deg,transparent 0px,rgba(255,255,255,.12) 1px,transparent 2px,transparent 4px);mix-blend-mode:screen}
        .player-shell{position:relative;width:min(100%,430px);min-height:min(850px,calc(100svh - 36px));padding:32px 26px 26px;border:1px solid rgba(220,235,220,.2);border-radius:26px;background:linear-gradient(145deg,rgba(20,25,21,.96),rgba(7,9,8,.98));box-shadow:0 24px 90px rgba(0,0,0,.55),inset 0 0 40px rgba(180,210,175,.025);display:flex;flex-direction:column;justify-content:space-between;overflow:hidden}
        .player-shell:after{content:"";position:absolute;inset:8px;border:1px solid rgba(255,255,255,.045);border-radius:19px;pointer-events:none}
        .brand{text-align:center;position:relative;z-index:1}
        .brand-mark{font-family:Georgia,serif;font-size:12px;letter-spacing:.18em;color:#d9e8d4;margin-bottom:7px}
        .brand-name{font-family:Georgia,serif;font-size:clamp(35px,10vw,49px);font-style:italic;letter-spacing:-.08em;line-height:1.05}
        .eyebrow{font-size:9px;letter-spacing:.32em;color:#aab5a8}
        .brand .eyebrow{display:block;margin-top:16px}
        .artwork{height:clamp(160px,26vh,230px);position:relative;margin:20px -4px 12px;overflow:hidden;background:radial-gradient(ellipse at 50% 55%,rgba(178,208,169,.16),transparent 45%),linear-gradient(145deg,rgba(255,255,255,.025),transparent 65%);border-top:1px solid rgba(255,255,255,.08);border-bottom:1px solid rgba(255,255,255,.08)}
        .art-glow{position:absolute;width:170px;height:170px;border-radius:50%;background:rgba(193,224,182,.07);filter:blur(30px);left:50%;top:48%;transform:translate(-50%,-50%)}
        .art-orbit{position:absolute;border:1px solid rgba(219,234,213,.2);border-radius:50%;left:50%;top:50%;transform:translate(-50%,-50%) rotate(-22deg)}
        .orbit-one{width:230px;height:100px}.orbit-two{width:150px;height:205px;transform:translate(-50%,-50%) rotate(35deg);border-color:rgba(219,234,213,.11)}
        .art-letter{position:absolute;left:50%;top:45%;transform:translate(-50%,-50%);font-family:Georgia,serif;font-size:clamp(105px,30vw,150px);font-style:italic;color:rgba(236,243,231,.8);text-shadow:0 0 38px rgba(204,230,195,.25)}
        .art-caption{position:absolute;bottom:15px;left:0;right:0;text-align:center;font:9px/1.7 monospace;letter-spacing:.25em;color:rgba(215,228,209,.56)}
        .message-copy{text-align:center;margin:2px 0 10px}
        .message-copy h1{font-family:Georgia,serif;font-size:23px;font-weight:400;text-transform:capitalize;margin:9px 0 6px}
        .message-copy p{font-size:12px;color:#8f9a8d;margin:0}
        .wave-wrap{height:100px;margin:12px 0 0;display:flex;align-items:center}
        .wave-canvas{display:block;width:100%;height:100%}
        audio{display:none}
        .time-row{display:flex;justify-content:space-between;font:11px monospace;color:#c5cec1;margin-top:3px}
        .seek{width:100%;height:3px;margin:12px 0 8px;appearance:none;border-radius:99px;background:linear-gradient(to right,#e1eddb 0%,#e1eddb var(--progress),rgba(222,232,218,.22) var(--progress),rgba(222,232,218,.22) 100%);outline:none}
        .seek::-webkit-slider-thumb{appearance:none;width:12px;height:12px;border-radius:50%;background:#eef4e9;border:0;box-shadow:0 0 10px rgba(230,245,222,.35)}
        .seek::-moz-range-thumb{width:12px;height:12px;border-radius:50%;background:#eef4e9;border:0}
        .controls{display:flex;align-items:center;justify-content:center;gap:36px;margin:13px 0 18px}
        button{color:inherit;border:0;cursor:pointer}
        .play{width:76px;height:76px;border:1.5px solid #e6efe1;border-radius:50%;background:rgba(224,238,218,.045);display:grid;place-items:center;box-shadow:0 0 25px rgba(201,226,190,.08);transition:transform .18s,background .18s}
        .play:active{transform:scale(.94);background:rgba(224,238,218,.12)}
        .play:disabled{opacity:.55;cursor:not-allowed}
        .play-icon{width:0;height:0;border-top:11px solid transparent;border-bottom:11px solid transparent;border-left:17px solid #edf4e9;margin-left:4px}
        .pause-icon{display:flex;gap:6px}.pause-icon i{display:block;width:5px;height:21px;border-radius:2px;background:#edf4e9}
        .skip{width:48px;height:48px;background:transparent;display:flex;align-items:center;justify-content:center;position:relative;color:#dbe5d6}
        .skip-icon{font-size:30px;font-family:Arial;line-height:1}
        .skip small{position:absolute;font:10px monospace;top:21px}
        .footnote{text-align:center;font:16px Georgia,serif;letter-spacing:.04em;color:#d8dfd3;margin-top:auto;padding-top:10px}
        .gift-stamp{text-align:center;font-size:24px;color:rgba(222,235,215,.6);margin-top:13px}
        @media(max-height:720px){.player-shell{min-height:calc(100svh - 20px);padding-top:20px;padding-bottom:16px}.artwork{height:clamp(110px,20vh,160px);margin:12px -4px 8px}.wave-wrap{height:76px}.controls{margin:8px 0 12px}.play{width:66px;height:66px}}
        @media(prefers-reduced-motion:reduce){.play{transition:none}}
      `}</style>
    </main>
  );
}

const sixtyBars = [
  .18,.25,.31,.22,.38,.48,.32,.24,.41,.58,.36,.29,.45,.67,.39,.28,.52,.76,.44,.33,
  .57,.86,.49,.36,.62,.94,.58,.4,.7,.83,.5,.34,.59,.78,.46,.31,.55,.72,.42,.29,
  .49,.65,.38,.26,.44,.57,.34,.23,.38,.49,.3,.2,.34,.42,.27,.18,.29,.36,.23,.15
];
