"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Link2, Send, X, Beer, Check } from "lucide-react";
import { createClient } from "@/lib/browser";
import styles from "./szilveszter.module.css";

type ChatMessage = {
  id: string;
  room_id: string;
  display_name: string;
  sender_role: "viewer" | "broadcaster";
  body: string;
  created_at: string;
};

const ROOM_ID = "szilveszter-2026";
const PAGE_URL = "https://vallalhatatlan.online/2026-szilveszter";
const TARGET = new Date("2027-01-01T00:00:00+01:00").getTime();

function guestId() {
  try {
    let name = localStorage.getItem("vh_new_year_guest");
    if (name?.startsWith("RABBIT-")) return name;
    const existingNumber = name?.match(/(\d{4})$/)?.[1];
    name = "RABBIT-" + (existingNumber || Math.floor(1000 + Math.random() * 9000));
    localStorage.setItem("vh_new_year_guest", name);
    return name;
  } catch {
    return "RABBIT-" + Math.floor(1000 + Math.random() * 9000);
  }
}

function timeLabel(value: string) {
  return new Intl.DateTimeFormat("hu-HU", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Budapest" }).format(new Date(value));
}

function Fireworks() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const colors = ["#b8ffce", "#e9f1eb", "#f3333a", "#ffd166", "#8affc1"];
    type Particle = { x: number; y: number; vx: number; vy: number; life: number; maxLife: number; color: string; size: number };
    let particles: Particle[] = [];
    let raf = 0;
    let lastLaunch = 0;
    const startedAt = performance.now();
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(window.innerWidth * dpr);
      canvas.height = Math.floor(window.innerHeight * dpr);
      canvas.style.width = window.innerWidth + "px";
      canvas.style.height = window.innerHeight + "px";
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);
    const launch = () => {
      const cx = window.innerWidth * (0.15 + Math.random() * 0.7);
      const cy = window.innerHeight * (0.12 + Math.random() * 0.38);
      const color = colors[Math.floor(Math.random() * colors.length)];
      const count = window.innerWidth < 520 ? 46 : 70;
      for (let i = 0; i < count; i += 1) {
        const angle = (Math.PI * 2 * i) / count + Math.random() * 0.25;
        const speed = 1.6 + Math.random() * 3.6;
        particles.push({
          x: cx, y: cy,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: 0, maxLife: 55 + Math.random() * 45,
          color: Math.random() < 0.25 ? colors[Math.floor(Math.random() * colors.length)] : color,
          size: 1.4 + Math.random() * 1.8,
        });
      }
    };
    const tick = (t: number) => {
      const elapsed = t - startedAt;
      const launchEvery = elapsed < 12000 ? 650 : 1600;
      if (elapsed < 45000 && t - lastLaunch > launchEvery) { launch(); lastLaunch = t; }
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      particles = particles.filter((p) => p.life < p.maxLife);
      for (const p of particles) {
        p.life += 1;
        p.x += p.vx; p.y += p.vy;
        p.vy += 0.045; p.vx *= 0.985; p.vy *= 0.99;
        ctx.globalAlpha = Math.max(0, 1 - p.life / p.maxLife);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      if (elapsed < 52000 || particles.length > 0) raf = requestAnimationFrame(tick);
      else ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    };
    launch(); launch(); launch();
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("resize", resize); };
  }, []);

  return <canvas ref={canvasRef} className="pointer-events-none fixed inset-0 z-30" aria-hidden="true" />;
}

export default function CountdownScreen() {
  const [now, setNow] = useState(Date.now());
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const chatRef = useRef<HTMLElement | null>(null);
  const stickToBottomRef = useRef(true);
  const initialScrollDoneRef = useRef(false);
  const lastMessageIdRef = useRef<string | null>(null);
  const [hasNewMessages, setHasNewMessages] = useState(false);
  const [name, setName] = useState("");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [shareOpen, setShareOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [amount, setAmount] = useState("1500");
  const [paying, setPaying] = useState(false);
  const [paymentError, setPaymentError] = useState("");
  const remaining = Math.max(0, Math.floor((TARGET - now) / 1000));
  const hours = Math.floor(remaining / 3600);
  const minutes = Math.floor((remaining % 3600) / 60);
  const seconds = remaining % 60;
  const finalTen = remaining > 0 && remaining <= 10;
  const clockText = hours > 0
    ? `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`
    : `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);

  useEffect(() => setName(guestId()), []);

  const scrollChatToBottom = useCallback(() => {
    const chat = chatRef.current;
    if (chat) chat.scrollTop = chat.scrollHeight;
    stickToBottomRef.current = true;
    setHasNewMessages(false);
  }, []);

  const handleChatScroll = useCallback(() => {
    const chat = chatRef.current;
    if (!chat) return;
    const distanceFromBottom = chat.scrollHeight - chat.scrollTop - chat.clientHeight;
    stickToBottomRef.current = distanceFromBottom <= 100;
    if (stickToBottomRef.current) setHasNewMessages(false);
  }, []);

  useEffect(() => {
    const chat = chatRef.current;
    if (!chat || messages.length === 0) return;
    const lastId = messages[messages.length - 1].id;
    const isNewMessage = lastId !== lastMessageIdRef.current;
    lastMessageIdRef.current = lastId;
    if (!initialScrollDoneRef.current) {
      initialScrollDoneRef.current = true;
      chat.scrollTop = chat.scrollHeight;
      return;
    }
    if (!isNewMessage) return;
    if (stickToBottomRef.current) {
      chat.scrollTop = chat.scrollHeight;
    } else {
      setHasNewMessages(true);
    }
  }, [messages]);

  const loadMessages = useCallback(async () => {
    try {
      const response = await fetch(`/api/live-chat?room_id=${encodeURIComponent(ROOM_ID)}&limit=40`, { cache: "no-store" });
      const json = await response.json();
      if (response.ok && json?.ok && Array.isArray(json.messages)) setMessages(json.messages.slice(-40));
    } catch { /* transient network errors do not hide the page */ }
  }, []);

  useEffect(() => {
    void loadMessages();
    const poll = window.setInterval(() => void loadMessages(), 5000);
    const supabase = createClient();
    const channel = typeof supabase.channel === "function"
      ? supabase.channel("new-year-feed:" + ROOM_ID)
          .on("postgres_changes", { event: "INSERT", schema: "public", table: "live_chat_messages", filter: "room_id=eq." + ROOM_ID }, (payload: any) => {
            const incoming = payload.new as ChatMessage;
            setMessages((current) => [...current.filter((item) => item.id !== incoming.id), incoming].slice(-40));
          }).subscribe()
      : null;
    return () => { clearInterval(poll); if (channel) void channel.unsubscribe(); };
  }, [loadMessages]);

  useEffect(() => {
    const bot = window.setInterval(() => {
      void fetch("/api/2026-szilveszter/bot", { method: "POST" }).catch(() => undefined);
    }, 19000 + Math.random() * 14000);
    return () => clearInterval(bot);
  }, []);

  const send = async () => {
    const body = draft.trim();
    if (!body || sending || !name) return;
    if (body.length > 200) { setError("Maximum 200 karakter."); return; }
    setSending(true); setError("");
    try {
      const response = await fetch("/api/live-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ room_id: ROOM_ID, display_name: name, sender_role: "viewer", body }),
      });
      const json = await response.json();
      if (!response.ok || !json?.ok) throw new Error(json?.error || "Nem sikerĂĽlt elkĂĽldeni.");
      stickToBottomRef.current = true;
      setHasNewMessages(false);
      setMessages((current) => [...current.filter((item) => item.id !== json.message.id), json.message].slice(-40));
      setDraft("");
    } catch (e) { setError(e instanceof Error ? e.message : "HĂˇlĂłzati hiba."); }
    finally { setSending(false); }
  };

  const share = async () => {
    try {
      await navigator.clipboard.writeText(PAGE_URL);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch { setCopied(false); }
  };

  const support = async () => {
    const value = Number(amount);
    if (!Number.isInteger(value) || value < 1000 || value > 1000000) {
      setPaymentError("1000 Ă©s 1 000 000 Ft kĂ¶zĂ¶tti Ă¶sszeget adj meg.");
      return;
    }
    setPaying(true); setPaymentError("");
    try {
      const response = await fetch("/api/mecenas/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: value }),
      });
      const json = await response.json();
      if (!response.ok || !json?.url) throw new Error(json?.error || "A fizetĂ©s most nem indĂ­thatĂł.");
      window.location.assign(json.url);
    } catch (e) { setPaymentError(e instanceof Error ? e.message : "Hiba tĂ¶rtĂ©nt."); setPaying(false); }
  };

  return (
    <main className="relative isolate flex min-h-svh w-full justify-center overflow-hidden bg-[#030604] font-mono text-[#e7eee8]">
      {remaining === 0 && <Fireworks />}
      <video
        className="pointer-events-none fixed inset-0 -z-20 h-full w-full bg-[#030604] object-cover object-[center_34%] opacity-70 [filter:grayscale(1)_contrast(1.18)]"
        src="/videos/1231_2.mp4"
        autoPlay
        muted
        loop
        playsInline
        preload="auto"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none fixed inset-0 -z-10 "
        aria-hidden="true"
      />
      <section className="relative flex h-svh min-h-svh w-full max-w-[520px] flex-col gap-3 overflow-hidden px-[clamp(20px,5vw,27px)] pb-[clamp(22px,4vh,36px)] pt-[clamp(18px,3vh,28px)] before:pointer-events-none before:absolute before:inset-[5px] before:z-10 before:rounded-[16px] before:border-2 before:border-[rgba(211,238,218,0)] before:shadow-[inset_0_0_24px_rgba(187,255,207,.08),0_0_16px_rgba(190,255,210,.08)] before:content-[''] max-[420px]:gap-[10px]">
        <header className="flex shrink-0 items-start justify-between gap-3">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <img className="mt-0.5 h-[53px] w-[53px] shrink-0 object-contain brightness-0 invert" src="/img/logo.svg" alt="" />
            <div className="min-w-0 flex-1">
              <div className="mt-3 h-px w-full bg-[#e6eee8]/20" />
              <p className="mb-0 mt-[9px] text-[7px] font-medium tracking-[.3em] text-[#e9f1eb]">2026. 12. 31. CSÜTÖRTÖK</p>
            </div>
          </div>
          <div className={`scale-60 relative mt-1 flex shrink-0 items-center gap-[9px] px-[13px] py-[9px] font-sans text-[12px] font-black leading-none tracking-[.04em] ${styles.liveCorners}`}>
            <i className="h-[9px] w-[9px] animate-pulse rounded-full bg-[#f3333a] shadow-[0_0_14px_#f3333a] motion-reduce:animate-none" />
            LIVE
          </div>
        </header>

        <div className={styles.layoutGrid}>
        <section className={`${styles.countdownPane} relative flex min-h-0 flex-col justify-center overflow-hidden pb-4 pt-[clamp(10px,2vh,20px)] text-center ${finalTen ? "[&_.digits]:animate-[alarm_.7s_steps(2)_infinite] [&_.digits]:text-white [&_.digits]:[text-shadow:0_0_22px_rgba(230,255,235,.65)] motion-reduce:[&_.digits]:animate-none" : ""}`} aria-live="off">
          {remaining > 0 ? (
            <>
              <div className="mb-[7px] flex items-center justify-center gap-3 text-[clamp(11px,2.7vw,15px)] font-semibold tracking-[.23em] text-[#edf5ef] max-[380px]:text-[8px] max-[380px]:tracking-[.14em] [text-shadow:0_1px_5px_#000] before:h-px before:flex-1 before:bg-gradient-to-r before:from-transparent before:to-[#d9e8dc]/70 before:content-[''] after:h-px after:flex-1 after:bg-gradient-to-l after:from-transparent after:to-[#d9e8dc]/70 after:content-['']">
                HÁTRALEVŐ IDŐ AZ ÚJJÁSZÜLETÉSIG
              </div>
              <div className={`${styles.glitch} ${styles.crtDigits} digits relative isolate flex items-center justify-center gap-[clamp(0px,.5vw,5px)] whitespace-nowrap font-mono text-[clamp(72px,21.5vw,116px)] font-black leading-[.98] tracking-[-.105em] text-[#d2d4d6] [font-variant-numeric:tabular-nums_lining-nums] [&>span]:inline-block [&>span]:min-w-[1.02em] [&>b]:translate-y-[-.04em] [&>b]:text-[.78em] [&>b]:font-medium [&>b]:tracking-[-.12em] [&>b]:opacity-[.88] [@media(max-height:760px)]:text-[clamp(58px,18vw,92px)]`} data-text={clockText}>
                {hours > 0 && <><span>{String(hours).padStart(2, "0")}</span><b>:</b></>}
                <span>{String(minutes).padStart(2, "0")}</span><b>:</b><span>{String(seconds).padStart(2, "0")}</span>
              </div>
              <div className="mt-[5px] flex items-center justify-center gap-[clamp(16px,5vw,34px)] text-[clamp(10px,2.8vw,13px)] font-bold tracking-[.19em] text-[#e9f1eb] [&>i]:h-[17px] [&>i]:w-px [&>i]:bg-[#dce8df] [&>i]:opacity-70">
                {hours > 0 ? <><span>ÓRA</span><i /><span>PERC</span><i /><span>MÁSODPERC</span></> : <><span>PERC</span><i /><span>MÁSODPERC</span></>}
              </div>
            </>
          ) : (
            <>
              <div className="font-mono text-[clamp(88px,25vw,132px)] font-black leading-[.95] tracking-[-.1em] text-[#e5f5e9] [text-shadow:0_0_20px_rgba(180,255,205,.3),0_2px_12px_#000]">2027</div>
              <div className="mt-2 text-[clamp(15px,4.6vw,22px)] font-black tracking-[.28em] text-[#b8ffce] [text-shadow:0_0_16px_rgba(140,255,180,.55),0_1px_6px_#000]">BOLDOG ÚJ ÉVET!</div>
            </>
          )}
        </section>

        <section ref={chatRef} onScroll={handleChatScroll} className={`${styles.chatPane} relative flex min-h-0 flex-col overflow-y-auto overscroll-contain border-b border-[rgba(210,240,218,.56)] [scrollbar-color:rgba(210,240,218,.38)_transparent] [scrollbar-width:thin]`} aria-label="Élő üzenőfal">
          <div className="mt-auto flex flex-col">
          {messages.map((item) => {
            const bot = item.sender_role === "broadcaster";
            return (
              <article className={`${styles.messageArrive} grid min-h-[42px] grid-cols-[44px_48px_minmax(0,1fr)] items-center gap-[7px] border-t border-[rgba(210,240,218,.42)] px-[5px] py-[5px] [text-shadow:0_1px_4px_#000] max-[420px]:grid-cols-[38px_42px_minmax(0,1fr)] max-[420px]:gap-[5px]`} key={item.id}>
                <time className="text-[clamp(10px,2.8vw,13px)] tabular-nums text-[#b8e4c4]">{timeLabel(item.created_at)}</time>
                <span className={`text-[9px] font-bold tracking-[.06em] ${bot ? "text-[#c5e1cd]" : "text-[#aeb9b1]"}`}>{bot ? "LUCY" : "HUMAN"}</span>
                <p className="m-0 min-w-0 wrap-anywhere text-[clamp(10px,2.75vw,13px)] leading-[1.27]">{item.body}</p>
              </article>
            );
          })}
          {messages.length === 0 && <div className="border-t border-[rgba(210,240,218,.42)] px-1 py-[18px] text-center text-xs text-[#d0ddd3] [text-shadow:0_1px_5px_#000]">A vonal nyitva. Te lehetsz az első.</div>}
          </div>
          {hasNewMessages && (
            <button type="button" onClick={scrollChatToBottom} className="sticky bottom-2 z-10 mx-auto mt-2 shrink-0 rounded-full border border-[#d1e5d6] bg-[rgba(3,8,5,.88)] px-4 py-1.5 text-[11px] font-black tracking-[.08em] text-[#edf5ef] shadow-[0_0_14px_rgba(190,255,210,.18)] backdrop-blur-[5px] transition-colors hover:bg-[#dcefe1] hover:text-[#07100a]">
              ÚJ ÜZENET ↓
            </button>
          )}
        </section>
        </div>

        <form className="flex h-[54px] shrink-0 items-center gap-2 rounded-[10px] border-2 border-[#d1e5d6] bg-[rgba(3,8,5,.72)] py-[5px] pl-[15px] pr-[6px] shadow-[0_0_12px_rgba(190,255,210,.08)] backdrop-blur-[5px]" onSubmit={(event) => { event.preventDefault(); void send(); }}>
          <input className="min-w-0 flex-1 border-0 bg-transparent [font-family:inherit] text-[clamp(14px,3.5vw,18px)] text-[#c6e1cc] outline-none placeholder:text-[#b8d2bf]" value={draft} onChange={(event) => setDraft(event.target.value.slice(0, 200))} placeholder="ÜZENET A JÖVŐBE..." maxLength={200} aria-label="Üzenet" />
          <span className="whitespace-nowrap text-[clamp(10px,2.7vw,13px)] tabular-nums text-[#e4eee6]">{draft.length} / 200</span>
          <button className="grid h-[42px] w-[46px] shrink-0 place-items-center rounded-[7px] border-0 bg-[#d5eadb] text-[#07100a] transition-colors hover:bg-white disabled:opacity-45" type="submit" disabled={!draft.trim() || sending} aria-label="Küldés"><Send size={21} /></button>
        </form>
        {error && <p className="m-0 text-[11px] text-[#ff8585] [text-shadow:0_1px_4px_#000]">{error}</p>}

        <footer className="grid shrink-0 grid-cols-[1fr_1.35fr] gap-4 pt-1 max-[420px]:gap-[10px]">
          <button className="flex min-h-[54px] items-center justify-center gap-[10px] rounded-[10px] border-2 border-[#d1e5d6] bg-[rgba(3,8,5,.7)] px-[8px] py-[7px] font-sans text-[clamp(11px,3.25vw,17px)] font-black tracking-[.015em] text-[#edf5ef] backdrop-blur-[5px] transition-colors hover:bg-[#dcefe1] hover:text-[#07100a] max-[420px]:gap-[6px]" onClick={() => setShareOpen(true)}><Link2 size={21} /> MEGOSZTÁS</button>
          <button className="flex min-h-[54px] items-center justify-center gap-[8px] rounded-[10px] border-2 border-[#d1e5d6] bg-[rgba(3,8,5,.7)] px-[7px] py-[7px] font-sans text-[clamp(10px,2.8vw,15px)] font-black tracking-[.01em] text-[#edf5ef] backdrop-blur-[5px] transition-colors hover:bg-[#dcefe1] hover:text-[#07100a] max-[420px]:gap-[5px]" onClick={() => setSupportOpen(true)}><Beer size={23} /> HÍVD MEG V-T EGY SÖRRE</button>
        </footer>
      </section>

      {shareOpen && <div className="fixed inset-0 z-20 grid place-items-center bg-[rgba(0,0,0,.82)] p-5 backdrop-blur-[8px]" onClick={() => setShareOpen(false)}>
        <section className="relative w-full max-w-[360px] border border-[#c9decf] bg-[#080d09] px-[22px] pb-[22px] pt-7 text-center text-[#e9f1eb] shadow-[0_0_50px_#000] [&>h2]:mx-[25px] [&>h2]:mb-[18px] [&>h2]:font-sans [&>h2]:text-xl [&>h2]:font-black [&>h2]:leading-[1.1] [&>h2]:tracking-[.08em] [&>p]:text-xs [&>p]:leading-[1.5] [&>p]:text-[#b7c8bb]" onClick={(event) => event.stopPropagation()}>
          <button className="absolute right-[9px] top-[9px] border-0 bg-transparent text-[#dce8df]" onClick={() => setShareOpen(false)} aria-label="Bezárás"><X /></button>
          <h2>ADD TOVÁBB A JELET</h2>
          <img className="mx-auto mb-3 block h-[190px] w-[190px] bg-white p-[7px]" src={`https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=8&data=${encodeURIComponent(PAGE_URL)}`} alt="QR-kód a szilveszteri adáshoz" />
          <p>vallalhatatlan.online/2026-szilveszter</p>
          <button className="mt-4 flex min-h-[45px] w-full items-center justify-center gap-[9px] border border-[#d6e8db] bg-transparent font-extrabold tracking-[.06em] text-[#e8f1ea] active:bg-[#dcefe1] active:text-[#07100a]" onClick={() => void share()}>{copied ? <Check size={18} /> : <Link2 size={18} />}{copied ? "MÁSOLVA" : "LINK MÁSOLÁSA"}</button>
        </section>
      </div>}

      {supportOpen && <div className="fixed inset-0 z-20 grid place-items-center bg-[rgba(0,0,0,.82)] p-5 backdrop-blur-[8px]" onClick={() => setSupportOpen(false)}>
        <section className="relative w-full max-w-[360px] border border-[#c9decf] bg-[#080d09] px-[22px] pb-[22px] pt-7 text-center text-[#e9f1eb] shadow-[0_0_50px_#000] [&>h2]:mx-[25px] [&>h2]:mb-[18px] [&>h2]:font-sans [&>h2]:text-xl [&>h2]:font-black [&>h2]:leading-[1.1] [&>h2]:tracking-[.08em] [&>p]:text-xs [&>p]:leading-[1.5] [&>p]:text-[#b7c8bb]" onClick={(event) => event.stopPropagation()}>
          <button className="absolute right-[9px] top-[9px] border-0 bg-transparent text-[#dce8df]" onClick={() => setSupportOpen(false)} aria-label="Bezárás"><X /></button>
          <h2>EGY SÖR V-NEK</h2>
          <p>Ha jól jött az idei adás, dobd be a következő kör árát.</p>
          <label className="mt-[18px] grid gap-2 text-left text-[10px] tracking-[.12em] text-[#b8cbbd] [&>input]:w-full [&>input]:border [&>input]:border-[#9db8a4] [&>input]:bg-[#020503] [&>input]:p-3 [&>input]:font-sans [&>input]:text-xl [&>input]:font-bold [&>input]:text-[#eff7f0]">TÁMOGATÁS (FT)<input inputMode="numeric" value={amount} onChange={(event) => setAmount(event.target.value.replace(/\D/g, "").slice(0, 7))} /></label>
          {paymentError && <p className="m-0 text-[11px] text-[#ff8585] [text-shadow:0_1px_4px_#000]">{paymentError}</p>}
          <button className="mt-4 flex min-h-[45px] w-full items-center justify-center gap-[9px] border border-[#d6e8db] bg-transparent font-extrabold tracking-[.06em] text-[#e8f1ea] active:bg-[#dcefe1] active:text-[#07100a] disabled:opacity-60" disabled={paying} onClick={() => void support()}>{paying ? "ÁTIRÁNYÍTÁS..." : "FIZETÉS STRIPE-PAL"}</button>
        </section>
      </div>}
    </main>
  );
}
