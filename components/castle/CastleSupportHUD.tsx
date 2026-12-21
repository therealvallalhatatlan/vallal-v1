"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/browser";

const supabase = createClient();
const CASTLE_PATH = "/karacsony/kastely";

type FundStatus = {
  targetHuf: number;
  raisedHuf: number;
  remainingHuf: number;
  progress: number;
  targetReached: boolean;
};

const money = (value: number) =>
  new Intl.NumberFormat("hu-HU", { maximumFractionDigits: 0 }).format(Math.max(0, value || 0));

export default function CastleSupportHUD() {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [fund, setFund] = useState<FundStatus | null>(null);
  const [amount, setAmount] = useState("1000");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/castle/fundraising", { cache: "no-store" });
      if (!response.ok) return;
      const data = await response.json();
      setFund(data);
    } catch {
      // Keep the HUD unobtrusive when the status endpoint is temporarily unavailable.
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
      setNotice("Köszönjük! A támogatás a Stripe visszaigazolása után jelenik meg.");
      setOpen(true);
      window.history.replaceState({}, "", CASTLE_PATH);
      void refresh();
    } else if (params.get("support") === "cancelled") {
      setNotice("A fizetést megszakítottad.");
      setOpen(true);
      window.history.replaceState({}, "", CASTLE_PATH);
    }
  }, [refresh]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (panelRef.current && !panelRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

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

  return (
    <div className="castle-support-hud" ref={panelRef}>
      <button
        type="button"
        className="castle-support-toggle"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls="castle-support-panel"
        aria-label="Közös kassza és támogatás"
      >
        <span className="castle-support-toggle-label">KÖZÖS KASSZA</span>
        <span className="castle-support-toggle-value">
          {money(fund?.raisedHuf ?? 0)} <i>/</i> 45 000 Ft
        </span>
        <span className="castle-support-toggle-track" aria-hidden="true">
          <span style={{ width: pct + "%" }} />
        </span>
      </button>

      {open && (
        <section
          id="castle-support-panel"
          className="castle-support-popover"
          aria-label="Kastély fenntartása és támogatás"
        >
          <div className="castle-support-popover-heading">
            <div>
              <span>COMMUNITY FUND / 001</span>
              <strong>{fund?.targetReached ? "A működési cél teljesült" : "A kastély fenntartása"}</strong>
            </div>
            <button type="button" onClick={() => setOpen(false)} aria-label="Bezárás">×</button>
          </div>

          <div className="castle-support-total">
            <strong>{money(fund?.raisedHuf ?? 0)} Ft</strong>
            <span>ELLENŐRZÖTT NETTÓ TÁMOGATÁS</span>
          </div>

          <div className="castle-support-progress">
            <span style={{ width: pct + "%" }} />
          </div>
          <div className="castle-support-progress-meta">
            <span>{pct.toLocaleString("hu-HU")}%</span>
            <span>{fund?.targetReached ? "45 000 Ft / CÉL ELÉRVE" : "45 000 Ft / FENNTARTÁSI CÉL"}</span>
          </div>

          <p>
            Nem tudjuk előre, hányan leszünk a kastélyban, és mekkora terhelést kap majd a rendszer. A szerver bármikor túlterhelődhet vagy leállhat. A fenntartható működéshez nagyjából 45 000 Ft támogatást kell összegyűjtenünk.
          </p>
          <p>
            {fund?.targetReached
              ? "A további támogatások a következő könyvek kiadását és a Vállalhatatlan III. évadának megírását segítik."
              : "A cél teljesülése után minden további támogatás a következő könyvek kiadását és a Vállalhatatlan III. évadának megírását segíti."}
          </p>

          <div className="castle-support-form">
            <label htmlFor="castle-support-amount">EGYSZERI TÁMOGATÁS / FT</label>
            <div className="castle-support-amount-row">
              <input
                id="castle-support-amount"
                type="number"
                min="200"
                max="1000000"
                step="1"
                inputMode="numeric"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
              />
              <button type="button" onClick={() => void startCheckout()} disabled={busy}>
                {busy ? "..." : "TÁMOGATOM"}
              </button>
            </div>
            <div className="castle-support-presets">
              {[500, 1000, 2500, 5000].map((value) => (
                <button key={value} type="button" onClick={() => setAmount(String(value))}>
                  {money(value)} FT
                </button>
              ))}
            </div>
            <small>A belépés és minden kastélyfunkció ingyenes.</small>
          </div>

          {error && <div className="castle-support-feedback error" role="alert">{error}</div>}
          {notice && <div className="castle-support-feedback" role="status">{notice}</div>}
          {!fund && <div className="castle-support-feedback">Az összesítés betöltése...</div>}
        </section>
      )}
    </div>
  );
}
