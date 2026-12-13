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

  return <main className="min-h-screen bg-[#080a09] text-[#eef2eb] flex items-center justify-center p-5">
    <section className="w-full max-w-md min-h-[min(760px,92svh)] rounded-3xl border border-white/15 bg-gradient-to-b from-[#151a16] to-[#090b09] p-7 flex flex-col justify-between shadow-2xl">
      <header className="text-center pt-4">
        <div className="text-5xl italic tracking-[-.08em]" style={{fontFamily:"Georgia,serif"}}>Vállalhatatlan</div>
        <div className="mt-4 text-[10px] tracking-[.35em] text-[#aeb9a9]">KARÁCSONYI HANGÜZENET</div>
      </header>
      <div className="flex-1 flex flex-col justify-center">
        <div className="h-56 border-y border-white/10 my-8 flex items-center justify-center relative overflow-hidden">
          <div className="absolute w-48 h-48 rounded-full bg-[#d7e8d0]/10 blur-3xl"/>
          <div className="text-[150px] italic text-[#dce8d7]/80" style={{fontFamily:"Georgia,serif"}}>V.</div>
        </div>
        <div className="text-center text-sm tracking-[.2em] text-[#aeb9a9]">EGY KIS AJÁNDÉK NEKED</div>
        <div className="text-center text-xl mt-3" style={{fontFamily:"Georgia,serif"}}>Egy üzenet V.-től.</div>
        <audio ref={audio} src={src} preload="metadata" onLoadedMetadata={e=>setDuration(e.currentTarget.duration||0)} onTimeUpdate={e=>setCurrent(e.currentTarget.currentTime)} onPlay={()=>setPlaying(true)} onPause={()=>setPlaying(false)} onEnded={()=>setPlaying(false)} onError={()=>setFailed(true)} />
        <div className="flex justify-between text-xs font-mono text-[#c8d1c4] mt-10"><span>{time(current)}</span><span>{duration ? time(duration) : "--:--"}</span></div>
        <input aria-label="Lejátszás pozíciója" className="w-full mt-3 accent-[#dce8d7]" type="range" min="0" max={duration||100} step=".1" value={Math.min(current,duration||100)} onChange={e=>{const n=Number(e.target.value); if(audio.current) audio.current.currentTime=n; setCurrent(n);}}/>
        <div className="flex justify-center items-center gap-8 mt-8">
          <button className="text-sm border border-white/30 rounded-full w-12 h-12" onClick={()=>{if(audio.current) audio.current.currentTime=Math.max(0,audio.current.currentTime-15)}}>↶ 15</button>
          <button aria-label={playing?"Szünet":"Lejátszás"} className="w-20 h-20 rounded-full border border-[#e7f0e2] text-3xl flex items-center justify-center" onClick={async()=>{if(!audio.current)return;if(playing)audio.current.pause();else try{await audio.current.play();setFailed(false)}catch{setFailed(true)}}}>{playing?"Ⅱ":"▶"}</button>
          <button className="text-sm border border-white/30 rounded-full w-12 h-12" onClick={()=>{if(audio.current) audio.current.currentTime=Math.min(duration,audio.current.currentTime+15)}}>15 ↷</button>
        </div>
        {failed && <p className="text-center text-sm text-[#c7b9aa] mt-5">Ez az üzenet jelenleg nem érhető el.</p>}
      </div>
      <footer className="text-center text-xs tracking-widest text-[#9ca99a]">V. / 2026</footer>
    </section>
  </main>;
}
