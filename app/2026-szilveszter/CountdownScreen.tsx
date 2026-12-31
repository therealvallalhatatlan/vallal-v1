"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Bot, Link2, Send, UserRound, X, Beer, Check } from "lucide-react";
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
const CLIPS = ["/videos/nyul.mp4", "/videos/video3_vertical.mp4", "/videos/film2.mp4", "/videos/0420.mp4", "/videos/0819.mp4", "/videos/dd2.mp4"];

function guestId() {
  try {
    let name = localStorage.getItem("vh_new_year_guest");
    if (!name) {
      name = "vendeg_" + Math.floor(1000 + Math.random() * 9000);
      localStorage.setItem("vh_new_year_guest", name);
    }
    return name;
  } catch {
    return "vendeg_" + Math.floor(1000 + Math.random() * 9000);
  }
}

function timeLabel(value: string) {
  return new Intl.DateTimeFormat("hu-HU", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Budapest" }).format(new Date(value));
}

export default function CountdownScreen() {
  const [now, setNow] = useState(Date.now());
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [name, setName] = useState("");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [clip, setClip] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [amount, setAmount] = useState("1500");
  const [paying, setPaying] = useState(false);
  const [paymentError, setPaymentError] = useState("");
  const videoRef = useRef<HTMLVideoElement>(null);
  const lastClip = useRef<string | null>(null);
  const remaining = Math.max(0, Math.floor((TARGET - now) / 1000));
  const hours = Math.floor(remaining / 3600);
  const minutes = Math.floor((remaining % 3600) / 60);
  const seconds = remaining % 60;
  const finalTen = remaining > 0 && remaining <= 10;

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);

  useEffect(() => setName(guestId()), []);

  useEffect(() => {
    let show: ReturnType<typeof setTimeout>;
    let hide: ReturnType<typeof setTimeout>;
    let cancelled = false;
    const next = () => {
      setClip(null);
      show = setTimeout(() => {
        if (cancelled) return;
        const pool = CLIPS.filter((item) => item !== lastClip.current);
        const chosen = pool[Math.floor(Math.random() * pool.length)] || CLIPS[0];
        lastClip.current = chosen;
        setClip(chosen);
        hide = setTimeout(next, 5200 + Math.random() * 2800);
      }, 2400 + Math.random() * 11500);
    };
    next();
    return () => { cancelled = true; clearTimeout(show); clearTimeout(hide); };
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !clip) return;
    const play = () => {
      if (Number.isFinite(video.duration) && video.duration > 3) {
        video.currentTime = Math.random() * Math.max(0, Math.min(video.duration - 2, 18));
      }
      void video.play().catch(() => undefined);
    };
    video.addEventListener("loadedmetadata", play, { once: true });
    if (video.readyState >= 1) play();
    return () => video.removeEventListener("loadedmetadata", play);
  }, [clip]);

  const loadMessages = useCallback(async () => {
    try {
      const response = await fetch(`/api/live-chat?room_id=${encodeURIComponent(ROOM_ID)}&limit=40`, { cache: "no-store" });
      const json = await response.json();
      if (response.ok && json?.ok && Array.isArray(json.messages)) setMessages(json.messages.slice(-5));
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
            setMessages((current) => [...current.filter((item) => item.id !== incoming.id), incoming].slice(-5));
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
      if (!response.ok || !json?.ok) throw new Error(json?.error || "Nem sikerült elküldeni.");
      setMessages((current) => [...current.filter((item) => item.id !== json.message.id), json.message].slice(-5));
      setDraft("");
    } catch (e) { setError(e instanceof Error ? e.message : "Hálózati hiba."); }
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
      setPaymentError("1000 és 1 000 000 Ft közötti összeget adj meg.");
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
      if (!response.ok || !json?.url) throw new Error(json?.error || "A fizetés most nem indítható.");
      window.location.assign(json.url);
    } catch (e) { setPaymentError(e instanceof Error ? e.message : "Hiba történt."); setPaying(false); }
  };

  return (
    <main className={styles.page}>
      <section className={styles.screen}>
        <header className={styles.header}>
          <div className={styles.brand}>
            <img src="/img/logo.png" alt="Vállalhatatlan" />
            <span>VÁLLALHATATLAN.ONLINE</span>
          </div>
          <div className={styles.live}><i /> LIVE</div>
          <div className={styles.date}>2026. 12. 31. CSÜTÖRTÖK</div>
        </header>

        <div className={styles.video}>
          {clip ? <video key={clip} ref={videoRef} src={clip} muted playsInline preload="metadata" /> : <div className={styles.noise} />}
          <div className={styles.videoStamp}>SZILVESZTERI ADÁS / 001</div>
        </div>

        <section className={`${styles.countdown} ${finalTen ? styles.finalTen : ""}`} aria-live="off">
          <div className={styles.kicker}>HÁTRALEVŐ IDŐ AZ ÚJRAINDÍTÁSIG</div>
          {remaining > 0 ? (
            <>
              <div className={styles.digits}>
                {hours > 0 && <><span>{String(hours).padStart(2, "0")}</span><b>:</b></>}
                <span>{String(minutes).padStart(2, "0")}</span><b>:</b><span>{String(seconds).padStart(2, "0")}</span>
              </div>
              <div className={styles.units}>{hours > 0 ? <><span>ÓRA</span><i /> <span>PERC</span><i /> <span>MÁSODPERC</span></> : <><span>PERC</span><i /> <span>MÁSODPERC</span></>}</div>
            </>
          ) : <div className={styles.newYear}>2027</div>}
        </section>

        <section className={styles.feed} aria-label="Élő üzenőfal">
          {messages.map((item) => {
            const bot = item.sender_role === "broadcaster";
            return (
              <article className={styles.message} key={item.id}>
                <time>{timeLabel(item.created_at)}</time>
                <div className={styles.author}>
                  {bot ? <Bot size={21} /> : <UserRound size={20} />}
                  <strong>{item.display_name}</strong>
                  {bot && <small>BOT</small>}
                </div>
                <p>{item.body}</p>
              </article>
            );
          })}
          {messages.length === 0 && <div className={styles.empty}>A vonal nyitva. Te lehetsz az első.</div>}
        </section>

        <form className={styles.composer} onSubmit={(event) => { event.preventDefault(); void send(); }}>
          <input value={draft} onChange={(event) => setDraft(event.target.value.slice(0, 200))} placeholder="Írj üzenetet..." maxLength={200} aria-label="Üzenet" />
          <span>{draft.length} / 200</span>
          <button type="submit" disabled={!draft.trim() || sending} aria-label="Küldés"><Send size={20} /></button>
        </form>
        {error && <p className={styles.error}>{error}</p>}

        <footer className={styles.actions}>
          <button onClick={() => setShareOpen(true)}><Link2 size={19} /> MEGOSZTÁS</button>
          <button onClick={() => setSupportOpen(true)}><Beer size={21} /> HÍVD MEG V-T EGY SÖRRE</button>
        </footer>
      </section>

      {shareOpen && <div className={styles.overlay} onClick={() => setShareOpen(false)}>
        <section className={styles.modal} onClick={(event) => event.stopPropagation()}>
          <button className={styles.close} onClick={() => setShareOpen(false)} aria-label="Bezárás"><X /></button>
          <h2>ADD TOVÁBB A JELET</h2>
          <img className={styles.qr} src={`https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=8&data=${encodeURIComponent(PAGE_URL)}`} alt="QR-kód a szilveszteri adáshoz" />
          <p>vallalhatatlan.online/2026-szilveszter</p>
          <button className={styles.modalAction} onClick={() => void share()}>{copied ? <Check size={18} /> : <Link2 size={18} />}{copied ? "MÁSOLVA" : "LINK MÁSOLÁSA"}</button>
        </section>
      </div>}

      {supportOpen && <div className={styles.overlay} onClick={() => setSupportOpen(false)}>
        <section className={styles.modal} onClick={(event) => event.stopPropagation()}>
          <button className={styles.close} onClick={() => setSupportOpen(false)} aria-label="Bezárás"><X /></button>
          <h2>EGY SÖR V-NEK</h2>
          <p>Ha jól jött az idei adás, dobd be a következő kör árát.</p>
          <label className={styles.amountLabel}>TÁMOGATÁS (FT)<input inputMode="numeric" value={amount} onChange={(event) => setAmount(event.target.value.replace(/\D/g, "").slice(0, 7))} /></label>
          {paymentError && <p className={styles.error}>{paymentError}</p>}
          <button className={styles.modalAction} disabled={paying} onClick={() => void support()}>{paying ? "ÁTIRÁNYÍTÁS..." : "FIZETÉS STRIPE-PAL"}</button>
        </section>
      </div>}
    </main>
  );
}
