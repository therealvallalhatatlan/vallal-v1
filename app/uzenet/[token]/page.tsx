"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import KaracsonyAudioPlayer from "@/components/KaracsonyAudioPlayer";

type PageState = "checking" | "pending" | "ready" | "invalid";

export default function IndividualVoicePage() {
  const { token } = useParams<{ token: string }>();
  const [state, setState] = useState<PageState>("checking");

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setInterval> | null = null;

    const check = async () => {
      try {
        const response = await fetch("/api/individual-voice/" + encodeURIComponent(token) + "?status=1", { cache: "no-store" });
        if (!active) return;
        if (response.status === 404) {
          setState("invalid");
          if (timer) clearInterval(timer);
          return;
        }
        if (!response.ok) return;
        const result = await response.json();
        if (!active) return;
        if (result.ready) {
          setState("ready");
          if (timer) clearInterval(timer);
        } else {
          setState("pending");
        }
      } catch {
        if (active) setState(current => current === "checking" ? "pending" : current);
      }
    };

    void check();
    timer = setInterval(() => void check(), 10000);
    return () => {
      active = false;
      if (timer) clearInterval(timer);
    };
  }, [token]);

  if (state === "ready") return <KaracsonyAudioPlayer token={token} individual />;

  return (
    <main className="relative flex min-h-[100svh] min-h-[100dvh] items-center justify-center overflow-hidden bg-[#080a09] px-6 text-center text-[#f2f4ef]">
      <video aria-hidden="true" className="absolute inset-0 h-full w-full object-cover opacity-35" src="/videos/film2.mp4" autoPlay muted loop playsInline />
      <div aria-hidden="true" className="absolute inset-0 bg-black/65" />
      <section className="relative z-10 max-w-sm">
        <p className="text-[10px] font-medium tracking-[.25em] text-white/65">VÁLLALHATATLAN</p>
        {state === "invalid" ? (
          <>
            <h1 className="mt-6 text-2xl" style={{fontFamily:"Georgia,serif"}}>Ez a QR-kód nem érvényes.</h1>
            <p className="mt-3 text-sm leading-relaxed text-white/60">Ellenőrizd, hogy a teljes kódot olvastad-e be.</p>
          </>
        ) : (
          <>
            <h1 className="mt-6 text-2xl" style={{fontFamily:"Georgia,serif"}}>Ez az üzenet még úton van.</h1>
            <p className="mt-3 text-sm leading-relaxed text-white/65">A személyes hangüzenet hamarosan megérkezik. Az oldalt nem kell bezárni, időnként automatikusan ellenőrizzük.</p>
            <p className="mt-8 text-[9px] tracking-[.2em] text-white/35">EGY ÜZENET V.-TŐL</p>
          </>
        )}
      </section>
    </main>
  );
}
