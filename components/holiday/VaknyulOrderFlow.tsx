"use client";

import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, Check, Snowflake } from "lucide-react";

type Answers = {
  orderFor: "self" | "gift" | "";
  recipientName: string;
  profile: "masculine" | "feminine" | "neutral" | "surprise" | "";
  profileDetails: string;
  ownedBooks: "none" | "book1" | "book2" | "both" | "unknown" | "";
  deliveryMethod: "dead-drop" | "postaautomata" | "personal" | "";
  distributionCellId: string;
  city: string;
  pickupPoint: string;
  giftMessage: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  consent: boolean;
};

const empty: Answers = {
  orderFor: "", recipientName: "", profile: "", profileDetails: "",
  ownedBooks: "", deliveryMethod: "", distributionCellId: "", city: "", pickupPoint: "",
  giftMessage: "", customerName: "", customerEmail: "", customerPhone: "",
  consent: false,
};

const questions = [
  "Kinek készítsük?",
  "Milyen embernek készítsük?",
  "Melyik kötet van már meg?",
  "Hogyan jusson el hozzád?",
  "Hol találjon meg?",
  "Kerüljön üzenet a csomagba?",
  "Hova küldhetjük a visszaigazolást?",
  "Indíthatjuk a küldeményt?",
];

const fieldClass = "mt-2 min-h-12 w-full rounded-none border border-zinc-700 bg-black/70 px-3 py-3 text-base text-zinc-100 outline-none transition placeholder:text-zinc-700 focus:border-lime-200/70 focus:ring-1 focus:ring-lime-200/20";

function Choice({ active, title, description, meta, onClick }: {
  active: boolean; title: string; description: string; meta?: string; onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={"group flex min-h-[68px] w-full items-center gap-3 border px-3 py-3 text-left transition duration-200 sm:px-4 " + (active ? "border-lime-200/75 bg-lime-200/[0.09] shadow-[inset_3px_0_0_#d9f99d]" : "border-zinc-800 bg-black/35 hover:border-zinc-600 hover:bg-white/[0.025]")}>
      <span className={"flex h-5 w-5 shrink-0 items-center justify-center border transition " + (active ? "border-lime-200 bg-lime-200 text-black" : "border-zinc-700 text-transparent group-hover:border-zinc-500")}>
        <Check size={12} strokeWidth={3} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-semibold text-zinc-100">{title}</span>
        <span className="mt-1 block text-[11px] leading-relaxed text-zinc-500">{description}</span>
      </span>
      {meta ? <span className="shrink-0 font-mono text-[9px] uppercase tracking-[0.14em] text-lime-100/70">{meta}</span> : null}
    </button>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4 text-[11px]">
      <span className="shrink-0 font-mono text-[8px] uppercase tracking-[0.13em] text-zinc-600">{label}</span>
      <span className="max-w-[68%] break-words text-right leading-relaxed text-zinc-300">{value}</span>
    </div>
  );
}

type PickupPoint = { id: string; name: string; city: string; countryCode: string; area: string | null; description: string | null };

export default function VaknyulOrderFlow() {
  const [a, setA] = useState<Answers>(empty);
  const [step, setStep] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pickupPoints, setPickupPoints] = useState<PickupPoint[]>([]);
  const [pickupLoading, setPickupLoading] = useState(false);
  const [pickupUnavailable, setPickupUnavailable] = useState(false);

  useEffect(() => {
    if (step !== 4 || a.deliveryMethod !== "personal") return;
    let cancelled = false;
    setPickupLoading(true);
    setPickupUnavailable(false);
    fetch("/api/shop/pickup-points", { cache: "no-store" })
      .then(async (response) => {
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || !Array.isArray(payload?.pickupPoints)) throw new Error("pickup_points_unavailable");
        if (!cancelled) setPickupPoints(payload.pickupPoints);
      })
      .catch(() => { if (!cancelled) setPickupUnavailable(true); })
      .finally(() => { if (!cancelled) setPickupLoading(false); });
    return () => { cancelled = true; };
  }, [step, a.deliveryMethod]);

  const flakes = useMemo(() => Array.from({ length: 48 }, (_, i) => ({
    left: (i * 37 + 11) % 100,
    delay: -((i * 13) % 19),
    duration: 13 + ((i * 7) % 17),
    size: 5 + ((i * 5) % 8),
    opacity: 0.18 + ((i % 5) * 0.08),
  })), []);

  const set = <K extends keyof Answers>(key: K, value: Answers[K]) => {
    setA((current) => ({ ...current, [key]: value }));
    setError("");
  };

  const deliveryFee = a.deliveryMethod === "postaautomata" ? 2500 : 0;
  const total = 11900 + deliveryFee;

  const answerFor = (index: number) => {
    if (index === 0) return a.orderFor === "gift" ? "Ajándékba" : "Magamnak";
    if (index === 1) {
      const names: Record<string, string> = { masculine: "Inkább maszkulin", feminine: "Inkább feminin", neutral: "Semleges / mindegy", surprise: "Meglepetés, rád bízom" };
      return (a.recipientName ? a.recipientName + " · " : "") + (names[a.profile] || "") + (a.profileDetails ? " · " + a.profileDetails : "");
    }
    if (index === 2) {
      const names: Record<string, string> = { none: "Még egyik kötet sincs meg", book1: "Az I. kötet már megvan", book2: "A II. kötet már megvan", both: "Mindkét kötet megvan", unknown: "Nem tudom biztosan" };
      return names[a.ownedBooks] || "";
    }
    if (index === 3) {
      const names: Record<string, string> = { "dead-drop": "Dead drop / hálózati átadás", postaautomata: "Foxpost automata · +2 500 Ft", personal: "Disztrónyúl / személyes átvétel" };
      return names[a.deliveryMethod] || "";
    }
    if (index === 4) return a.city + (a.pickupPoint ? " · " + a.pickupPoint : "");
    if (index === 5) return a.giftMessage || "Nem kérek külön üzenetet.";
    if (index === 6) return a.customerName + " · " + a.customerEmail;
    return "";
  };

  const validate = () => {
    if (step === 0 && !a.orderFor) return "Válaszd ki, kinek készül a csomag.";
    if (step === 1) {
      if (!a.profile) return "Válassz egy irányt. A meglepetés is érvényes válasz.";
      if (a.orderFor === "gift" && !a.recipientName.trim()) return "Add meg, kinek készül az ajándék.";
    }
    if (step === 2 && !a.ownedBooks) return "Jelöld meg, melyik kötet van már meg.";
    if (step === 3 && !a.deliveryMethod) return "Válassz kézbesítési módot.";
    if (step === 4) {
      if (a.deliveryMethod === "personal" && !a.distributionCellId) return "Válassz egy aktív disztribútori átvételi pontot.";
      if (a.deliveryMethod !== "personal" && !a.city.trim()) return "Írd meg, melyik városban találjon meg a küldemény.";
      if (a.deliveryMethod === "postaautomata" && !a.pickupPoint.trim()) return "Add meg a Foxpost automata nevét vagy címét.";
    }
    if (step === 6) {
      if (!a.customerName.trim()) return "Add meg a nevedet.";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a.customerEmail.trim())) return "Adj meg egy érvényes e-mail-címet.";
      if (a.customerPhone.trim().replace(/[^\d+]/g, "").length < 8) return "Add meg a telefonszámodat is.";
    }
    if (step === 7 && !a.consent) return "A rendeléshez fogadd el az adatkezelési tájékoztatót.";
    return "";
  };

  const next = () => {
    const message = validate();
    if (message) { setError(message); return; }
    setError("");
    setStep((s) => Math.min(7, s + 1));
  };

  const back = () => { setError(""); setStep((s) => Math.max(0, s - 1)); };

  const submit = async () => {
    const message = validate();
    if (message) { setError(message); return; }
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/vaknyul-2026/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...a, recipientName: a.orderFor === "gift" ? a.recipientName.trim() : a.customerName.trim() }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.url) {
        throw new Error(payload?.error === "payment_unavailable"
          ? "A fizetési csatorna jelenleg nem elérhető. A rendelést most nem rögzítettük."
          : payload?.error === "rate_limited"
            ? "Túl sok próbálkozás történt. Kérlek, próbáld újra később."
            : payload?.error === "pickup_point_unavailable"
              ? "A kiválasztott átvételi pont időközben már nem aktív. Lépj vissza, és válassz másikat."
              : payload?.error === "pickup_points_unavailable"
                ? "Most nem tudjuk ellenőrizni az átvételi pontokat. Próbáld újra később."
                : "A rendelés indítása most nem sikerült. Próbáld újra pár perc múlva.");
      }
      window.location.assign(payload.url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Váratlan hiba történt.");
      setBusy(false);
    }
  };

  const globalStyles = ".vaknyul-page{isolation:isolate;font-family:var(--font-mono-tech),ui-monospace,monospace;background-image:radial-gradient(ellipse at 50% 12%,rgba(163,230,53,.055),transparent 38%),radial-gradient(ellipse at 50% 100%,rgba(190,242,100,.025),transparent 42%)}\n" +
    ".vaknyul-snow{position:fixed;inset:0;z-index:0;overflow:hidden;pointer-events:none;color:#f4f4f5}\n" +
    ".vaknyul-snow span{position:absolute;top:-12vh;display:block;line-height:1;text-shadow:0 0 8px rgba(255,255,255,.18);animation-name:vaknyul-fall;animation-timing-function:linear;animation-iteration-count:infinite;will-change:transform}\n" +
    ".vaknyul-scanlines{position:fixed;inset:0;z-index:1;pointer-events:none;opacity:.09;background:repeating-linear-gradient(to bottom,transparent 0,transparent 3px,rgba(255,255,255,.12) 4px);mix-blend-mode:soft-light}\n" +
    "@keyframes vaknyul-fall{0%{transform:translate3d(0,-12vh,0) rotate(0deg)}100%{transform:translate3d(4vw,118vh,0) rotate(170deg)}}\n" +
    "@media(prefers-reduced-motion:reduce){.vaknyul-snow span{animation:none;top:5vh}}";

  return (
    <main className="vaknyul-page relative min-h-[100svh] overflow-hidden bg-[#050706] text-zinc-100">
      <div className="vaknyul-snow" aria-hidden="true">
        {flakes.map((f, i) => (
          <span key={i} style={{ left: f.left + "%", animationDelay: f.delay + "s", animationDuration: f.duration + "s", fontSize: f.size + "px", opacity: f.opacity }}>
            {i % 3 === 0 ? "✳" : "·"}
          </span>
        ))}
      </div>
      <div className="vaknyul-scanlines" aria-hidden="true" />

      <div className="relative z-10 mx-auto flex min-h-[100svh] w-full max-w-[760px] flex-col px-4 pb-8 pt-[calc(env(safe-area-inset-top)+1rem)] sm:px-7">
        <header className="flex items-center justify-between border-b border-zinc-800/80 pb-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-full border border-lime-100/50 bg-zinc-900 shadow-[0_0_22px_rgba(190,242,100,.10)]">
              <Image src="/img/avatar.webp" alt="V nyuszimaszkos portréja" fill sizes="44px" priority className="object-cover object-[50%_24%]" />
            </div>
            <div className="min-w-0">
              <p className="truncate font-mono text-[12px] font-bold tracking-[0.18em] text-zinc-100">V. <span className="text-lime-200/80">//</span> VAKNYÚL</p>
              <p className="mt-1 font-mono text-[8px] tracking-[0.2em] text-zinc-600">WINTER CHANNEL / 2026</p>
            </div>
          </div>
          <div className="ml-3 flex shrink-0 items-center gap-2 font-mono text-[8px] tracking-[0.12em] text-lime-100/70 sm:text-[9px]">
            <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-lime-300 opacity-25" /><span className="relative inline-flex h-2 w-2 rounded-full bg-lime-300" /></span>
            <span className="hidden sm:inline">KAPCSOLAT AKTÍV</span><span className="sm:hidden">ONLINE</span>
          </div>
        </header>

        <div className="mx-auto mt-7 w-full max-w-[520px] flex-1">
          <div className="mb-7">
            <div className="flex items-center justify-between font-mono text-[9px] tracking-[0.17em] text-zinc-600">
              <span>RENDELÉSI PROTOKOLL</span><span className="text-lime-100/70">{String(step + 1).padStart(2, "0")} / 08</span>
            </div>
            <div className="mt-3 h-[2px] w-full bg-zinc-800"><div className="h-full bg-lime-200 transition-all duration-500" style={{ width: ((step + 1) / 8) * 100 + "%" }} /></div>
            <p className="mt-3 font-mono text-[8px] tracking-[0.12em] text-zinc-700">TITKOS TÉLI KÜLDEMÉNY · 11 900 FT + KÉZBESÍTÉS</p>
          </div>

          {step > 0 ? (
            <div className="mb-6 flex justify-end"><div className="max-w-[86%] border border-zinc-800 bg-white/[0.035] px-3 py-2.5">
              <p className="mb-1 font-mono text-[8px] tracking-[0.16em] text-zinc-600">TE / VÁLASZ</p>
              <p className="text-[12px] leading-relaxed text-zinc-300">{answerFor(step - 1)}</p>
            </div></div>
          ) : null}

          <section aria-live="polite">
            <div className="mb-4 flex items-center gap-2">
              <div className="relative h-7 w-7 shrink-0 overflow-hidden rounded-full border border-lime-100/40 bg-zinc-900">
                <Image src="/img/avatar.webp" alt="" fill sizes="28px" className="object-cover object-[50%_24%]" />
              </div>
              <p className="font-mono text-[8px] tracking-[0.17em] text-lime-100/60">V. / KÜLDŐ · ÜZENET {String(step + 1).padStart(2, "0")}</p>
            </div>
            <div className="border-l border-lime-100/35 pl-4 sm:pl-5">
              <h1 className="text-[28px] font-semibold leading-[1.08] tracking-[-0.045em] text-zinc-100 sm:text-[36px]">{questions[step]}</h1>
              <p className="mt-3 max-w-[440px] text-[12px] leading-[1.8] text-zinc-500 sm:text-[13px]">
                {step === 0 ? "Nem kell tudnod, mi van a dobozban. Csak azt, hogy kinek szánjuk."
                  : step === 1 ? "Nem személyiségteszt. Egy irányt keresünk, hogy ne teljesen vakon válogassunk."
                  : step === 2 ? "Nem szeretnénk ugyanazt kétszer küldeni. A többit nem áruljuk el."
                  : step === 3 ? "Három út vezet ki innen. Válaszd ki, melyiken érkezzen a küldemény."
                  : step === 4 ? "Csak annyira pontosan, hogy megtaláljuk a megfelelő átadási pontot."
                  : step === 5 ? "Pár mondat is elég. A dobozba kerül, nem a nyilvánosság elé."
                  : step === 6 ? "A fizetési visszaigazolást és a küldemény részleteit ide küldjük."
                  : "Ellenőrizd az adatokat. A csomag ára 11 900 Ft, a Foxpost kézbesítés külön tétel."}
              </p>
            </div>

            <div className="mt-6 space-y-2.5">
              {step === 0 ? <>
                <Choice active={a.orderFor === "self"} title="Magamnak" description="A csomag közvetlenül hozzám érkezik." onClick={() => set("orderFor", "self")} />
                <Choice active={a.orderFor === "gift"} title="Ajándékba" description="Valaki másnak készítjük. A nevét később megadod." onClick={() => set("orderFor", "gift")} />
              </> : null}

              {step === 1 ? <>
                {a.orderFor === "gift" ? <label className="block font-mono text-[9px] uppercase tracking-[0.14em] text-zinc-500">Kinek készítjük?<input className={fieldClass} autoComplete="off" maxLength={120} value={a.recipientName} onChange={(e) => set("recipientName", e.target.value)} placeholder="Az ajándék címzettjének neve" /></label> : null}
                <Choice active={a.profile === "masculine"} title="Inkább maszkulin" description="Erősebb, direktebb, nyersebb irány." onClick={() => set("profile", "masculine")} />
                <Choice active={a.profile === "feminine"} title="Inkább feminin" description="Finomabb, érzékenyebb, játékosabb irány." onClick={() => set("profile", "feminine")} />
                <Choice active={a.profile === "neutral"} title="Semleges / mindegy" description="Ne ezen múljon. Szabad kezet kapsz." onClick={() => set("profile", "neutral")} />
                <Choice active={a.profile === "surprise"} title="Meglepetés. Rád bízom." description="V. válogat. Nem vállal felelősséget." meta="V. PICK" onClick={() => set("profile", "surprise")} />
                <label className="block pt-2 font-mono text-[9px] uppercase tracking-[0.14em] text-zinc-500">Pár szó róla <span className="text-zinc-700">/ opcionális</span>
                  <textarea className={fieldClass + " min-h-[86px] resize-y"} maxLength={500} value={a.profileDetails} onChange={(e) => set("profileDetails", e.target.value)} placeholder="Mi érdekli? Milyen zenét hallgat? Mitől idegesítő vagy szerethető?" />
                </label>
              </> : null}

              {step === 2 ? <>
                <Choice active={a.ownedBooks === "none"} title="Még egyik sincs meg" description="Kezdhetjük az alapoktól." onClick={() => set("ownedBooks", "none")} />
                <Choice active={a.ownedBooks === "book1"} title="Az I. kötet már megvan" description="A második kötet még jöhet." onClick={() => set("ownedBooks", "book1")} />
                <Choice active={a.ownedBooks === "book2"} title="A II. kötet már megvan" description="Az első kötet hiányzik." onClick={() => set("ownedBooks", "book2")} />
                <Choice active={a.ownedBooks === "both"} title="Mindkét kötet megvan" description="Akkor mást teszünk a csomagba." onClick={() => set("ownedBooks", "both")} />
                <Choice active={a.ownedBooks === "unknown"} title="Nem tudom biztosan" description="Nem baj. Megoldjuk." onClick={() => set("ownedBooks", "unknown")} />
              </> : null}

              {step === 3 ? <>
                <Choice active={a.deliveryMethod === "dead-drop"} title="Dead drop" description="Rejtett, előre egyeztetett átadás a hálózaton keresztül." meta="0 FT" onClick={() => set("deliveryMethod", "dead-drop")} />
                <Choice active={a.deliveryMethod === "postaautomata"} title="Foxpost / csomagautomata" description="Belföldi automata vagy csomagpont." meta="+2 500 FT" onClick={() => set("deliveryMethod", "postaautomata")} />
                <Choice active={a.deliveryMethod === "personal"} title="Disztrónyúl" description="Személyes vagy közösségi átvétel egy helyi nyúlnál." meta="0 FT" onClick={() => set("deliveryMethod", "personal")} />
              </> : null}

              {step === 4 ? (
                a.deliveryMethod === "personal" ? (
                  <div className="space-y-2.5">
                    {pickupLoading ? <p className="border border-zinc-800 px-3 py-4 font-mono text-[10px] text-zinc-500">ÁTVÉTELI PONTOK KERESÉSE...</p> : null}
                    {pickupUnavailable ? <p role="alert" className="border border-amber-200/20 bg-amber-100/[0.04] px-3 py-4 text-[11px] leading-relaxed text-amber-100/80">Most nem sikerült betölteni az aktív disztribútori pontokat. Lépj vissza, és válassz másik kézbesítést.</p> : null}
                    {!pickupLoading && !pickupUnavailable && pickupPoints.length === 0 ? <p className="border border-zinc-800 px-3 py-4 text-[11px] leading-relaxed text-zinc-500">Jelenleg nincs aktív, személyes átvételre beállított pont. Lépj vissza, és válassz dead drop vagy Foxpost kézbesítést.</p> : null}
                    {pickupPoints.map((point) => (
                      <Choice
                        key={point.id}
                        active={a.distributionCellId === point.id}
                        title={point.name}
                        description={[point.city, point.area, point.description].filter(Boolean).join(" · ")}
                        meta={point.countryCode || "PONT"}
                        onClick={() => {
                          setA((current) => ({
                            ...current,
                            distributionCellId: point.id,
                            city: point.city,
                            pickupPoint: [point.name, point.area, point.description].filter(Boolean).join(" · "),
                          }));
                          setError("");
                        }}
                      />
                    ))}
                  </div>
                ) : (
                  <>
                    <label className="block font-mono text-[9px] uppercase tracking-[0.14em] text-zinc-500">Város
                      <input className={fieldClass} list="vaknyul-cities" maxLength={100} value={a.city} onChange={(e) => set("city", e.target.value)} placeholder="Budapest, Pécs, Szeged..." />
                      <datalist id="vaknyul-cities"><option value="Budapest" /><option value="Pécs" /><option value="Szeged" /><option value="Debrecen" /><option value="Győr" /><option value="London" /></datalist>
                    </label>
                    {a.deliveryMethod === "postaautomata" ? <label className="mt-4 block font-mono text-[9px] uppercase tracking-[0.14em] text-zinc-500">Foxpost automata / csomagpont
                      <input className={fieldClass} maxLength={240} value={a.pickupPoint} onChange={(e) => set("pickupPoint", e.target.value)} placeholder="Automata neve vagy címe" />
                    </label> : <label className="mt-4 block font-mono text-[9px] uppercase tracking-[0.14em] text-zinc-500">Környék / átvételi pont <span className="text-zinc-700">/ nem kötelező</span>
                      <input className={fieldClass} maxLength={240} value={a.pickupPoint} onChange={(e) => set("pickupPoint", e.target.value)} placeholder="Városrész vagy egyeztetési támpont" />
                    </label>}
                  </>
                )
              ) : null}

              {step === 5 ? <label className="block font-mono text-[9px] uppercase tracking-[0.14em] text-zinc-500">
                {a.orderFor === "gift" ? "Üzenet az ajándékozottnak" : "Megjegyzés V.-nek"} <span className="text-zinc-700">/ nem kötelező</span>
                <textarea className={fieldClass + " min-h-[130px] resize-y"} maxLength={500} value={a.giftMessage} onChange={(e) => set("giftMessage", e.target.value)} placeholder={a.orderFor === "gift" ? "Ide kerülhet egy személyes üzenet..." : "Van valami, amit tudnunk kell a csomag összeállításához?"} />
              </label> : null}

              {step === 6 ? <>
                <label className="block font-mono text-[9px] uppercase tracking-[0.14em] text-zinc-500">Név
                  <input className={fieldClass} autoComplete="name" maxLength={120} value={a.customerName} onChange={(e) => set("customerName", e.target.value)} placeholder="A saját neved" />
                </label>
                <label className="mt-4 block font-mono text-[9px] uppercase tracking-[0.14em] text-zinc-500">E-mail-cím
                  <input className={fieldClass} autoComplete="email" type="email" maxLength={254} value={a.customerEmail} onChange={(e) => set("customerEmail", e.target.value)} placeholder="email@pelda.hu" />
                </label>
                <label className="mt-4 block font-mono text-[9px] uppercase tracking-[0.14em] text-zinc-500">Telefonszám
                  <input className={fieldClass} autoComplete="tel" inputMode="tel" type="tel" maxLength={40} value={a.customerPhone} onChange={(e) => set("customerPhone", e.target.value)} placeholder="+36 30 123 4567" />
                </label>
              </> : null}

              {step === 7 ? <>
                <div className="space-y-3 border border-zinc-800 bg-black/45 p-4">
                  <div className="flex items-start justify-between gap-4 border-b border-zinc-800 pb-3">
                    <div><p className="font-mono text-[8px] tracking-[0.16em] text-zinc-600">TITKOS TÉLI KÜLDEMÉNY</p><p className="mt-1 text-[14px] font-semibold text-zinc-100">VAKNYÚL / 2026</p></div>
                    <p className="font-mono text-[13px] text-lime-100">11 900 Ft</p>
                  </div>
                  <SummaryRow label="Címzett" value={a.orderFor === "gift" ? a.recipientName : a.customerName} />
                  <SummaryRow label="Irány" value={answerFor(1)} />
                  <SummaryRow label="Kötetek" value={answerFor(2)} />
                  <SummaryRow label="Kézbesítés" value={answerFor(3)} />
                  <SummaryRow label="Helyszín" value={answerFor(4)} />
                  <SummaryRow label="Kapcsolat" value={a.customerEmail + " · " + a.customerPhone} />
                  {a.giftMessage ? <SummaryRow label="Üzenet" value={a.giftMessage} /> : null}
                  <div className="flex items-center justify-between border-t border-zinc-800 pt-3">
                    <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-zinc-500">Fizetendő</span>
                    <span className="font-mono text-[14px] font-bold text-lime-100">{total.toLocaleString("hu-HU")} Ft</span>
                  </div>
                  <p className="text-[10px] leading-relaxed text-zinc-600">{deliveryFee > 0 ? "A Foxpost kézbesítés díja 2 500 Ft. A teljes összeg a Stripe biztonságos fizetési oldalán jelenik meg." : "A választott átadási mód jelenleg díjmentes. A fizetés a Stripe biztonságos oldalán történik."}</p>
                </div>
                <label className="mt-5 flex cursor-pointer items-start gap-3 text-[11px] leading-relaxed text-zinc-400">
                  <input type="checkbox" checked={a.consent} onChange={(e) => set("consent", e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-lime-200" />
                  <span>Elolvastam és elfogadom az <a href="/privacy-policy" target="_blank" rel="noreferrer" className="text-lime-100 underline underline-offset-4 hover:text-white">adatkezelési tájékoztatót</a>, és hozzájárulok a rendelés teljesítéséhez szükséges adataim kezeléséhez.</span>
                </label>
              </> : null}
            </div>

            {error ? <div role="alert" className="mt-5 border border-red-500/30 bg-red-950/25 px-3 py-3 text-[11px] leading-relaxed text-red-200"><span className="mr-2 font-mono text-[9px] text-red-300">[ HIBA ]</span>{error}</div> : null}

            <div className="mt-7 flex items-center justify-between gap-3 border-t border-zinc-800 pt-5">
              <button type="button" onClick={back} disabled={step === 0 || busy} className="inline-flex min-h-11 items-center gap-2 px-2 font-mono text-[9px] tracking-[0.15em] text-zinc-500 transition hover:text-zinc-200 disabled:invisible"><ArrowLeft size={14} /> VISSZA</button>
              {step < 7 ? <button type="button" onClick={next} className="group inline-flex min-h-12 items-center gap-4 border border-lime-100/70 bg-lime-100/[0.06] px-5 font-mono text-[10px] font-bold tracking-[0.16em] text-lime-100 transition hover:border-lime-100 hover:bg-lime-100/[0.12]">TOVÁBB<ArrowRight size={15} className="transition-transform group-hover:translate-x-1" /></button> : <button type="button" onClick={submit} disabled={busy} className="group inline-flex min-h-12 items-center gap-4 border border-lime-100/80 bg-lime-100/[0.08] px-5 font-mono text-[10px] font-bold tracking-[0.16em] text-lime-100 transition hover:border-lime-100 hover:bg-lime-100/[0.15] disabled:cursor-wait disabled:opacity-50">{busy ? "KAPCSOLÓDÁS..." : "FIZETÉS INDÍTÁSA"}<ArrowRight size={15} className="transition-transform group-hover:translate-x-1" /></button>}
            </div>
          </section>
        </div>

        <footer className="mx-auto mt-8 flex w-full max-w-[520px] items-center justify-between border-t border-zinc-900 pt-4 font-mono text-[8px] tracking-[0.14em] text-zinc-700">
          <span>WINTER PROTOCOL 2026</span><span className="inline-flex items-center gap-1"><Snowflake size={10} /> VÁLLALHATATLAN NETWORK</span>
        </footer>
      </div>
      <style>{globalStyles}</style>
    </main>
  );
}
