"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/browser";
import CastleLobby from "@/components/castle/CastleLobby";

const supabase = createClient();
const CASTLE_PATH = "/karacsony/kastely";
const money = (value: number) =>
  new Intl.NumberFormat("hu-HU", { maximumFractionDigits: 0 }).format(Math.max(0, value || 0));

type FundStatus = {
  targetHuf: number;
  raisedHuf: number;
  remainingHuf: number;
  progress: number;
  targetReached: boolean;
};

function CastleFundPanel({
  compact = false,
  signedIn = false,
}: {
  compact?: boolean;
  signedIn?: boolean;
}) {
  const [fund, setFund] = useState<FundStatus | null>(null);
  const [amount, setAmount] = useState("1000");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [expanded, setExpanded] = useState(!compact);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/castle/fundraising", { cache: "no-store" });
      if (!response.ok) return;
      const data = await response.json();
      setFund(data);
    } catch {
      // The public page remains usable if the status endpoint is temporarily offline.
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 30_000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("support") === "success") {
      setNotice("Köszönjük a támogatást. A befizetés a Stripe visszaigazolása után jelenik meg az összesítésben.");
      window.history.replaceState({}, "", CASTLE_PATH);
    } else if (params.get("support") === "cancelled") {
      setNotice("A fizetést megszakítottad. Később bármikor visszatérhetsz rá.");
      window.history.replaceState({}, "", CASTLE_PATH);
    }
  }, []);

  const startCheckout = async () => {
    setError("");
    setNotice("");
    const parsedAmount = Number(amount);
    if (!Number.isSafeInteger(parsedAmount) || parsedAmount < 200 || parsedAmount > 1_000_000) {
      setError("200 és 1 000 000 Ft közötti egész összeget adj meg.");
      return;
    }

    setBusy(true);
    try {
      const { data, error: sessionError } = await supabase.auth.getSession();
      const accessToken = data.session?.access_token;
      if (sessionError || !accessToken) {
        window.location.href = "/auth?next=" + encodeURIComponent(CASTLE_PATH);
        return;
      }

      const response = await fetch("/api/castle/support/checkout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + accessToken,
        },
        body: JSON.stringify({ amount: parsedAmount }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.url) {
        throw new Error(result.error || "A fizetés elindítása nem sikerült.");
      }
      window.location.assign(result.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "A fizetés elindítása nem sikerült.");
      setBusy(false);
    }
  };

  const pct = Math.max(0, Math.min(100, fund?.progress ?? 0));

  if (compact && !expanded) {
    return (
      <section className="w-[min(290px,calc(100vw-24px))] rounded-2xl border border-white/15 bg-black/85 p-3 text-white shadow-2xl backdrop-blur-xl">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[9px] font-semibold tracking-[0.2em] text-white/45">KÖZÖS KASSZA</div>
            <div className="mt-1 truncate text-sm font-semibold tabular-nums">
              {money(fund?.raisedHuf ?? 0)} / 45 000 Ft
            </div>
          </div>
          <button
            type="button"
            onClick={() => setExpanded(true)}
            aria-expanded={false}
            className="shrink-0 rounded-full border border-white/20 px-3 py-1.5 text-[11px] text-white/80 hover:bg-white/10"
          >
            Támogatás
          </button>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
          <div className="h-full rounded-full bg-white transition-all duration-700" style={{ width: pct + "%" }} />
        </div>
      </section>
    );
  }

  return (
    <section className={compact
      ? "w-[min(340px,calc(100vw-24px))] rounded-2xl border border-white/15 bg-black/85 p-4 text-white shadow-2xl backdrop-blur-xl"
      : "w-full max-w-xl rounded-3xl border border-white/15 bg-[#111] p-6 text-white shadow-2xl sm:p-8"
    }>
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="text-[10px] font-semibold tracking-[0.24em] text-white/50">KÖZÖS KASSZA</div>
          <h2 className={compact ? "mt-1 text-lg font-semibold" : "mt-2 text-2xl font-semibold"}>
            {fund?.targetReached ? "A kastélycél teljesült" : "A kastély fenntartása"}
          </h2>
        </div>
        <div className="flex items-start gap-2 text-right">
          <div>
            <div className="text-xl font-semibold tabular-nums">{money(fund?.raisedHuf ?? 0)} Ft</div>
            <div className="text-[10px] uppercase tracking-wider text-white/45">ellenőrzött nettó</div>
          </div>
          {compact && (
            <button
              type="button"
              onClick={() => setExpanded(false)}
              aria-label="Közös kassza összecsukása"
              className="rounded-full border border-white/15 px-2 py-1 text-[10px] text-white/60 hover:text-white"
            >
              Bezárás
            </button>
          )}
        </div>
      </div>

      <div className="mt-4 h-2 overflow-hidden rounded-full bg-white/10">
        <div className="h-full rounded-full bg-white transition-all duration-700" style={{ width: pct + "%" }} />
      </div>
      <div className="mt-2 flex justify-between gap-3 text-xs text-white/60">
        <span>{pct.toLocaleString("hu-HU")}%</span>
        <span>{fund?.targetReached ? "45 000 Ft összegyűlt" : "Cél: 45 000 Ft nettó"}</span>
      </div>

      <p className={compact ? "mt-3 text-xs leading-relaxed text-white/65" : "mt-4 text-sm leading-relaxed text-white/65"}>
        Nem tudjuk előre, hányan leszünk a kastélyban, és mekkora terhelést kap majd a rendszer. A szerver bármikor túlterhelődhet vagy leállhat. A fenntartható működéshez nagyjából 45 000 Ft támogatást kell összegyűjtenünk.
      </p>
      <p className={compact ? "mt-2 text-xs leading-relaxed text-white/65" : "mt-3 text-sm leading-relaxed text-white/65"}>
        {fund?.targetReached
          ? "A további támogatások a következő könyvek kiadását és a Vállalhatatlan III. évadának megírását segítik."
          : "A cél teljesülése után minden további támogatás a következő könyvek kiadását és a Vállalhatatlan III. évadának megírását segíti."}
      </p>

      {signedIn && (
        <div className="mt-4 border-t border-white/10 pt-4">
          <label className="block text-xs text-white/60" htmlFor={compact ? "castle-amount-compact" : "castle-amount"}>
            Saját támogatási összeg (Ft)
          </label>
          <div className="mt-2 flex gap-2">
            <input
              id={compact ? "castle-amount-compact" : "castle-amount"}
              type="number"
              min="200"
              max="1000000"
              step="1"
              inputMode="numeric"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              className="min-w-0 flex-1 rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-base text-white outline-none focus:border-white/50"
            />
            <button
              type="button"
              onClick={() => void startCheckout()}
              disabled={busy}
              className="rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-black transition hover:bg-white/85 disabled:cursor-wait disabled:opacity-50"
            >
              {busy ? "..." : "Támogatom"}
            </button>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {[500, 1000, 2500, 5000].map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setAmount(String(value))}
                className="rounded-full border border-white/15 px-3 py-1 text-[11px] text-white/70 hover:border-white/50 hover:text-white"
              >
                {money(value)} Ft
              </button>
            ))}
          </div>
          <p className="mt-2 text-[10px] leading-relaxed text-white/40">
            Egyszeri, önkéntes támogatás. A kastélyba való belépés és minden funkció ingyenes.
          </p>
        </div>
      )}

      {error && <p role="alert" className="mt-3 text-xs text-red-300">{error}</p>}
      {notice && <p role="status" className="mt-3 text-xs text-emerald-200">{notice}</p>}
      {!fund && <p className="mt-3 text-[10px] text-white/40">A támogatási összesítés betöltése...</p>}
    </section>
  );
}

export default function CastleAccessGate() {
  const [checking, setChecking] = useState(true);
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    let alive = true;
    const check = async () => {
      const { data } = await supabase.auth.getSession();
      if (alive) {
        setSignedIn(Boolean(data.session?.access_token));
        setChecking(false);
      }
    };
    void check();
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (alive) setSignedIn(Boolean(session?.access_token));
    });
    return () => {
      alive = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const goToLogin = () => {
    window.location.href = "/auth?next=" + encodeURIComponent(CASTLE_PATH);
  };

  if (checking) {
    return (
      <main className="flex min-h-[100svh] items-center justify-center bg-black px-5 text-white">
        <p className="text-xs tracking-[0.2em] text-white/45">KAPCSOLAT ELLENŐRZÉSE...</p>
      </main>
    );
  }

  if (!signedIn) {
    return (
      <main className="flex min-h-[100svh] items-center justify-center bg-[radial-gradient(ellipse_at_center,#242424_0%,#090909_55%,#000_100%)] px-4 py-10 text-white">
        <div className="w-full max-w-xl">
          <CastleFundPanel />
          <div className="mt-4 rounded-2xl border border-white/10 bg-black/60 p-5 text-center">
            <h1 className="text-xl font-semibold">A kastély kapuja zárva van.</h1>
            <p className="mt-2 text-sm leading-relaxed text-white/60">
              A belépés ingyenes, de felhasználói fiókhoz kötött. Jelentkezz be, és már bent is vagy.
            </p>
            <button
              type="button"
              onClick={goToLogin}
              className="mt-4 rounded-full bg-white px-6 py-3 text-sm font-semibold text-black hover:bg-white/85"
            >
              Bejelentkezés és belépés
            </button>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="relative min-h-[100svh] bg-black">
      <CastleLobby />
      <div className="fixed right-3 top-3 z-[100]">
        <CastleFundPanel compact signedIn />
      </div>
    </main>
  );
}
