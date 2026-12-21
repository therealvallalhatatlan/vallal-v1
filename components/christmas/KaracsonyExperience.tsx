"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BellRing,
  CalendarDays,
  Check,
  Copy,
  DoorOpen,
  X,
} from "lucide-react";

type Props = {
  initialCount: number;
  initialGuestbookNames: string[];
};

type ArrivalMode = "alone" | "plus_one" | "undecided";

const INTERESTS = [
  { id: "conversation", label: "Beszélgetnék valakivel", icon: "◉" },
  { id: "music", label: "Zenét hallgatnék, buliznék", icon: "♫" },
  { id: "meet_people", label: "Új embereket ismernék meg", icon: "◎" },
  { id: "company", label: "Csak lennék emberek között", icon: "⌁" },
  { id: "anything", label: "Majd alakul", icon: "✳" },
] as const;

function getBudapestClock() {
  return new Intl.DateTimeFormat("hu-HU", {
    timeZone: "Europe/Budapest",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date()).replace(/\s+/g, " ");
}

export default function KaracsonyExperience({
  initialCount,
  initialGuestbookNames,
}: Props) {
  const [clock, setClock] = useState("--.--.---- --:--");
  const [screen, setScreen] = useState<"gate" | "form" | "success">("gate");
  const [step, setStep] = useState(0);
  const [nickname, setNickname] = useState("");
  const [interests, setInterests] = useState<string[]>([]);
  const [arrivalMode, setArrivalMode] = useState<ArrivalMode>("alone");
  const [email, setEmail] = useState("");
  const [dataConsent, setDataConsent] = useState(false);
  const [publicName, setPublicName] = useState(false);
  const [company, setCompany] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [emailSent, setEmailSent] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [liveCount, setLiveCount] = useState(initialCount);
  const [guestbookNames, setGuestbookNames] = useState(initialGuestbookNames);
  const [referrer, setReferrer] = useState("");

  useEffect(() => {
    setClock(getBudapestClock());
    const timer = window.setInterval(() => setClock(getBudapestClock()), 15000);
    const query = new URLSearchParams(window.location.search);
    setReferrer(query.get("ref")?.slice(0, 60) || "");
    return () => window.clearInterval(timer);
  }, []);

  const canContinue = useMemo(() => {
    if (step === 0) return nickname.trim().length >= 2;
    if (step === 1) return interests.length > 0;
    if (step === 2) return true;
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) && dataConsent;
  }, [step, nickname, interests, email, dataConsent]);

  function toggleInterest(id: string) {
    setInterests((current) => {
      if (id === "anything") return current.includes(id) ? [] : ["anything"];
      const withoutAnything = current.filter((item) => item !== "anything");
      return withoutAnything.includes(id)
        ? withoutAnything.filter((item) => item !== id)
        : [...withoutAnything, id];
    });
  }

  function goNext() {
    setError("");
    if (!canContinue) {
      if (step === 0) setError("Legalább két karaktert adj meg. A fedőnév is megfelel.");
      else if (step === 1) setError("Válassz legalább egy dolgot. A „majd alakul” is érvényes válasz.");
      else if (step === 3) setError("Az e-mail-cím és az adatkezelési hozzájárulás szükséges.");
      return;
    }
    setStep((current) => Math.min(3, current + 1));
  }

  function goBack() {
    setError("");
    setStep((current) => Math.max(0, current - 1));
  }

  async function submitRegistration() {
    if (!canContinue || submitting) {
      setError("Ellenőrizd az e-mail-címet és az adatkezelési hozzájárulást.");
      return;
    }

    setSubmitting(true);
    setError("");

    try {
      const response = await fetch("/api/karacsony/registrations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          nickname: nickname.trim(),
          interests,
          arrivalMode,
          partySize: arrivalMode === "plus_one" ? 2 : 1,
          email: email.trim(),
          publicName,
          dataConsent,
          company,
          referredBy: referrer,
        }),
      });

      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (response.status === 409) throw new Error("Ezzel az e-mail-címmel már becsöngettél. Nézd meg a postaládádat!");
        if (response.status === 429) throw new Error("Most túl sokszor nyomtad meg a csengőt. Próbáld újra egy kicsit később.");
        throw new Error(payload?.error || "A kaputelefon most nem válaszol. Próbáld újra.");
      }

      setInviteCode(String(payload.inviteCode || ""));
      setEmailSent(Boolean(payload.emailSent));
      setLiveCount((count) => count + 1);
      if (publicName) setGuestbookNames((current) => [nickname.trim(), ...current].slice(0, 8));
      setScreen("success");
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Ismeretlen hiba történt.");
    } finally {
      setSubmitting(false);
    }
  }

  async function copyInvite() {
    const text = "A Kastély nyitva. Gyere velem szentestén: https://vallalhatatlan.online/karacsony?ref=" + inviteCode;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      setError("A másolás nem sikerült. Másold ki ezt a címet: " + text);
    }
  }

  function addToCalendar() {
    const url = "https://calendar.google.com/calendar/render?action=TEMPLATE&text=" +
      encodeURIComponent("Vállalhatatlan: A Kastély nyitva") +
      "&dates=20261224/20261225&details=" +
      encodeURIComponent("Szenteste. Máshol. Virtuális házibuli a Vállalhatatlan kastélyában. https://vallalhatatlan.online/karacsony");
    window.open(url, "_blank", "noopener,noreferrer");
  }

  return (
    <main className="karacsony-page">
      <section className="karacsony-hero" aria-label="A Vállalhatatlan kastély bejárata">
        <img
          className="karacsony-background"
          src="/img/karacsony-kastely.webp"
          alt="Havas, borostyánnal benőtt kastélykapu, kovácsoltvas kapuval és világító kaputelefonnal"
          fetchPriority="high"
        />
        <div className="karacsony-vignette" />
        <div className="karacsony-grain" />

        <div className="karacsony-clock" aria-live="off">
          <span>REC ●</span>
          <strong>{clock}</strong>
        </div>

        {screen === "gate" ? (
          <>
            <div className="karacsony-intro">
              <div className="karacsony-eyebrow">VÁLLALHATATLAN ONLINE PRESENTS</div>
              <h1>Szenteste a<br /><em>Kastélyban</em></h1>
              <p>Nem kell, hogy legyen terved szentestére. Van egy kastélyunk. Van internetünk. Mi kell még?</p>
              <a className="karacsony-try-cta" href="/karacsony/kastely" aria-label="Próbáld ki a virtuális kastélyt">
                PRÓBÁLD KI <ArrowRight size={14} />
              </a>
              <div className="karacsony-event-date">2026. DECEMBER 24. <span>·</span> ONLINE HÁZIBULI</div>
              <div className="karacsony-hint"><span className="karacsony-live-dot" /> A KAPU NYITÁSRA VÁR</div>
            </div>

            <button
              type="button"
              className="karacsony-doorbell-hotspot"
              onClick={() => {
                setStep(0);
                setError("");
                setScreen("form");
              }}
              aria-label="Csöngess be a kastélyba, előjelentkezés"
              title="Csöngess be"
            >
              <span className="karacsony-doorbell-pulse" />
            </button>
            <div className="karacsony-intercom-caption">CSÖNGESS BE</div>
            <div className="karacsony-bottom-note">NEM KELL KIÖLTÖZNI. NEM KELL ISMERNI SENKIT.</div>
          </>
        ) : null}

        {screen === "form" ? (
          <div className="karacsony-form-layer">
            <div className="karacsony-form-scrim" />
            <form
              className="karacsony-intercom-form"
              onSubmit={(event) => {
                event.preventDefault();
                if (step < 3) goNext();
                else void submitRegistration();
              }}
            >
              <div className="karacsony-form-topline">
                <span>INTERCOM SYSTEM / NODE 03</span>
                <button type="button" onClick={() => setScreen("gate")} aria-label="Bezárás"><X size={18} /></button>
              </div>

              <div className="karacsony-form-status"><span /> VONAL KAPCSOLVA</div>
              <div className="karacsony-progress">
                <div style={{ width: ((step + 1) / 4 * 100) + "%" }} />
              </div>

              {step === 0 ? (
                <div className="karacsony-question">
                  <div className="karacsony-step">01 / BEMUTATKOZÁS</div>
                  <h2>Hogy szólíthatunk, idegen?</h2>
                  <p>Valódi név nem kell. Fedőnév, becenév, digitális alteregó teljesen rendben.</p>
                  <label htmlFor="castle-nickname">BECENÉV</label>
                  <input
                    id="castle-nickname"
                    autoFocus
                    autoComplete="nickname"
                    maxLength={32}
                    minLength={2}
                    value={nickname}
                    onChange={(event) => setNickname(event.target.value)}
                    placeholder="pl. éjféli_lepkegyűjtő"
                  />
                </div>
              ) : null}

              {step === 1 ? (
                <div className="karacsony-question">
                  <div className="karacsony-step">02 / SZÁNDÉK</div>
                  <h2>Mit keresel nálunk?</h2>
                  <p>Többet is választhatsz. Nincs rossz válasz, ez nem állásinterjú.</p>
                  <div className="karacsony-interest-list">
                    {INTERESTS.map((item) => {
                      const selected = interests.includes(item.id);
                      return (
                        <button
                          type="button"
                          key={item.id}
                          className={"karacsony-interest" + (selected ? " is-selected" : "")}
                          onClick={() => toggleInterest(item.id)}
                          aria-pressed={selected}
                        >
                          <span>{item.icon}</span>
                          {item.label}
                          <i>{selected ? <Check size={15} /> : "+"}</i>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {step === 2 ? (
                <div className="karacsony-question">
                  <div className="karacsony-step">03 / ÉRKEZÉS</div>
                  <h2>Hányan érkeztek?</h2>
                  <p>Nem kell előre eldöntened. A kastély ajtaja nyitva marad.</p>
                  <div className="karacsony-arrival-list">
                    {([
                      ["alone", "Egyedül jövök.", "Egyedül is teljes értékű társaság vagy."],
                      ["plus_one", "Hozok magammal valakit.", "Ketten érkeztek, két helyet számolunk."],
                      ["undecided", "Még nem tudom.", "Majd alakul. Ez is egy terv."],
                    ] as const).map(([value, title, description]) => (
                      <button
                        type="button"
                        key={value}
                        className={"karacsony-arrival" + (arrivalMode === value ? " is-selected" : "")}
                        onClick={() => setArrivalMode(value)}
                        aria-pressed={arrivalMode === value}
                      >
                        <span className="karacsony-arrival-radio">{arrivalMode === value ? "●" : "○"}</span>
                        <span><strong>{title}</strong><small>{description}</small></span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {step === 3 ? (
                <div className="karacsony-question">
                  <div className="karacsony-step">04 / A KULCS</div>
                  <h2>Hová küldjük a belépési infót?</h2>
                  <p>Az e-mail-címedet csak a jelentkezés és a bulihoz kapcsolódó fontos információk miatt kérjük.</p>
                  <label htmlFor="castle-email">E-MAIL-CÍM</label>
                  <input
                    id="castle-email"
                    type="email"
                    autoComplete="email"
                    maxLength={254}
                    required
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="te@valahol.hu"
                  />
                  <div className="karacsony-consent">
                    <label className="karacsony-checkbox">
                      <input type="checkbox" checked={dataConsent} onChange={(event) => setDataConsent(event.target.checked)} />
                      <span className="karacsony-checkmark"><Check size={13} /></span>
                      <span>Elolvastam az <a href="/privacy-policy" target="_blank" rel="noreferrer">adatkezelési tájékoztatót</a>, és hozzájárulok, hogy a jelentkezéshez szükséges adataimat a szervező kezelje.</span>
                    </label>
                    <label className="karacsony-checkbox karacsony-public-consent">
                      <input type="checkbox" checked={publicName} onChange={(event) => setPublicName(event.target.checked)} />
                      <span className="karacsony-checkmark"><Check size={13} /></span>
                      <span>A becenevem megjelenhet a nyilvános Kastélykönyvben. (Opcionális)</span>
                    </label>
                  </div>
                  <div className="karacsony-honeypot" aria-hidden="true">
                    <label htmlFor="castle-company">Cég</label>
                    <input id="castle-company" tabIndex={-1} autoComplete="off" value={company} onChange={(event) => setCompany(event.target.value)} />
                  </div>
                </div>
              ) : null}

              {error ? <div className="karacsony-error" role="alert">{error}</div> : null}

              <div className="karacsony-form-actions">
                {step > 0 ? (
                  <button type="button" className="karacsony-back" onClick={goBack}><ArrowLeft size={15} /> VISSZA</button>
                ) : (
                  <span className="karacsony-form-footnote">NÉGY RÖVID LÉPÉS. SEMMI TÖBB.</span>
                )}
                <button type="submit" className="karacsony-submit" disabled={!canContinue || submitting}>
                  {submitting ? "CSÖNG..." : step === 3 ? "KÉREK BEBOCSÁTÁST" : "TOVÁBB"}
                  {submitting ? null : <ArrowRight size={16} />}
                </button>
              </div>
              <div className="karacsony-form-footer">A KASTÉLY / VÁLLALHATATLAN / 24.12.2026</div>
            </form>
          </div>
        ) : null}

        {screen === "success" ? (
          <div className="karacsony-form-layer">
            <div className="karacsony-form-scrim" />
            <div className="karacsony-success-card">
              <div className="karacsony-form-topline"><span>INTERCOM SYSTEM / CONNECTION ESTABLISHED</span><Check size={17} /></div>
              <div className="karacsony-success-icon"><DoorOpen size={34} /></div>
              <div className="karacsony-step">A VONAL MÁSIK VÉGÉN VALAKI FELVETTE.</div>
              <h2>Gyere csak, {nickname}.</h2>
              <p>A jelentkezésed megérkezett. December 24-én találkozunk a kastélyban.</p>
              <div className="karacsony-invite-code"><small>SZEMÉLYES JELENTKEZÉSI KULCS</small><strong>{inviteCode || "KASTELY-OK"}</strong></div>
              <div className="karacsony-mail-status">
                <span className="karacsony-status-dot" />
                {emailSent ? "A visszaigazolást elküldtük az e-mail-címedre." : "A jelentkezésed mentve. Az e-mailes visszaigazolás most nem érhető el."}
              </div>
              <div className="karacsony-success-actions">
                <button type="button" onClick={copyInvite}><Copy size={15} /> {copied ? "MÁSOLVA" : "MEGHÍVOK VALAKIT"}</button>
                <button type="button" onClick={addToCalendar}><CalendarDays size={15} /> NAPTÁRBA MENTEM</button>
              </div>
            </div>
          </div>
        ) : null}

              </section>

      <section className="karacsony-after">
        <div className="karacsony-after-inner">
          <div className="karacsony-section-heading">
            <span>ODABENT / 01</span>
            <h2>Nem csak egy szoba van.</h2>
            <p>Szerezz társaságot, vagy csak húzódj be valahová. Nem kell teljesíteni semmit.</p>
          </div>

          <div className="karacsony-rooms" aria-label="A kastély helyiségei">
            <article className="karacsony-room-card">
              <div className="karacsony-room-image">
                <img src="/img/lobby-bg-6.png" alt="A kastély borostyánnal benőtt, éjszakai előcsarnoka" loading="lazy" decoding="async" />
                <span>01 / ELŐCSARNOK</span>
              </div>
              <div className="karacsony-room-copy">
                <h3>Lobby</h3>
                <p>A kastély közös előtere. Itt futnak össze először a vendégek.</p>
              </div>
            </article>
            <article className="karacsony-room-card">
              <div className="karacsony-room-image">
                <img src="/img/balterem.png" alt="A kastély havas, üvegtetős bálterme" loading="lazy" decoding="async" />
                <span>02 / ÜVEGHÁZ</span>
              </div>
              <div className="karacsony-room-copy">
                <h3>Bálterem</h3>
                <p>Zene, tánc és DJ-pult a hatalmas üvegházban.</p>
              </div>
            </article>
            <article className="karacsony-room-card">
              <div className="karacsony-room-image">
                <img src="/img/nappali.png" alt="Bohém nappali régi kanapékkal és hosszú ebédlőasztallal" loading="lazy" decoding="async" />
                <span>03 / LAKÓTÉR</span>
              </div>
              <div className="karacsony-room-copy">
                <h3>Nappali</h3>
                <p>Nagy fotelek, kanapék és ráérős beszélgetések.</p>
              </div>
            </article>
            <article className="karacsony-room-card">
              <div className="karacsony-room-image">
                <img src="/img/konyha.png" alt="A kastély tágas konyhája konyhaszigettel és havas teraszajtókkal" loading="lazy" decoding="async" />
                <span>04 / KÖZÖS KONYHA</span>
              </div>
              <div className="karacsony-room-copy">
                <h3>Konyha</h3>
                <p>Kávé, konyhasziget és a havas kertre nyíló teraszajtó.</p>
              </div>
            </article>
            <article className="karacsony-room-card">
              <div className="karacsony-room-image">
                <img src="/img/padlas.png" alt="Vállalhatatlan bohém tetőtéri kuckója a kör alakú ablakkal" loading="lazy" decoding="async" />
                <span>05 / PRIVÁT KUCKÓ</span>
              </div>
              <div className="karacsony-room-copy">
                <h3>Padlás</h3>
                <p>Elvonulós tetőtér, puha ülőhelyek és különös tárgyak.</p>
              </div>
            </article>
          </div>
          <div className="karacsony-rooms-hint"><span>←</span> GÖRGESS, HOGY KÖRÜLNÉZZ <span>→</span></div>

          <div className="karacsony-guestbook">
            <div className="karacsony-guestbook-title">
              <div><span>KASTÉLYKÖNYV / LIVE</span><h2>Akik már becsöngettek.</h2></div>
              <div className="karacsony-count"><strong>{liveCount}</strong><small>ELŐJELENTKEZŐ</small></div>
            </div>
            {guestbookNames.length > 0 ? (
              <div className="karacsony-names">
                {guestbookNames.map((name, index) => <span key={name + index}><i>{String(index + 1).padStart(2, "0")}</i>{name}</span>)}
              </div>
            ) : (
              <p className="karacsony-empty-book">A vendégkönyv még üres. Lehetsz az első, aki beleír.</p>
            )}
            <button type="button" className="karacsony-book-cta" onClick={() => {
              window.scrollTo({ top: 0, behavior: "smooth" });
              setScreen("form");
              setStep(0);
            }}>ÉN IS BECSÖNGÖK <BellRing size={15} /></button>
          </div>

          <footer className="karacsony-footer">
            <span>VÁLLALHATATLAN / A KASTÉLY / 2026</span>
            <a href="/privacy-policy">ADATKEZELÉS</a>
          </footer>
        </div>
      </section>
    </main>
  );
}
