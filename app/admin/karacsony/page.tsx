"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCw, Download, Users } from "lucide-react";
import { useSessionGuard } from "@/hooks/useSessionGuard";

type Registration = {
  id: string;
  nickname: string;
  email: string;
  interests: string[];
  arrival_mode: string;
  party_size: number;
  public_name: boolean;
  status: string;
  invite_code: string;
  created_at: string;
  confirmation_sent_at: string | null;
  notification_sent_at: string | null;
};

const INTEREST_LABELS: Record<string, string> = {
  conversation: "Beszélgetés",
  music: "Zene",
  meet_people: "Ismerkedés",
  company: "Társaság",
  anything: "Majd alakul",
};

export default function KaracsonyAdminPage() {
  const { session, loading } = useSessionGuard();
  const token = (session as any)?.access_token as string | undefined;
  const [rows, setRows] = useState<Registration[]>([]);
  const [count, setCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!token) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/karacsony", {
        headers: { Authorization: "Bearer " + token },
        cache: "no-store",
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload?.error || "Nem sikerült lekérni a jelentkezőket.");
      setRows(payload.registrations || []);
      setCount(payload.count || 0);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Ismeretlen hiba.");
    } finally {
      setBusy(false);
    }
  }, [token]);

  useEffect(() => { void load(); }, [load]);

  const plusOneCount = useMemo(() => rows.filter((row) => row.arrival_mode === "plus_one").length, [rows]);
  const soloCount = useMemo(() => rows.filter((row) => row.arrival_mode === "alone").length, [rows]);

  function exportCsv() {
    const header = ["Becenév", "E-mail", "Érkezés", "Létszám", "Érdeklődés", "Kastélykönyv", "Kulcs", "Jelentkezés ideje", "Visszaigazoló e-mail"];
    const lines = rows.map((row) => [
      row.nickname, row.email, row.arrival_mode, String(row.party_size),
      row.interests.map((item) => INTEREST_LABELS[item] || item).join("; "),
      row.public_name ? "igen" : "nem", row.invite_code, row.created_at,
      row.confirmation_sent_at ? "elküldve" : "nem",
    ]);
    const csv = [header, ...lines].map((line) => line.map((value) => '"' + String(value ?? "").replace(/"/g, '""') + '"').join(";")).join("\r\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "kastely-jelentkezok.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  if (loading) return <main className="min-h-screen bg-black p-8 text-white">Jogosultság ellenőrzése...</main>;
  if (!session || !token) return <main className="min-h-screen bg-black p-8 text-white">Jelentkezz be admin fiókkal.</main>;

  return (
    <main className="min-h-screen bg-[#080807] p-4 text-zinc-100 sm:p-8">
      <div className="mx-auto max-w-7xl">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#8f7547]/40 pb-6">
          <div>
            <div className="text-[10px] tracking-[.25em] text-[#c8a562]">VÁLLALHATATLAN / ADMIN / NODE 24</div>
            <h1 className="mt-2 text-3xl font-semibold">Kastély vendéglista</h1>
            <p className="mt-2 text-sm text-zinc-500">Előjelentkezések és kézbesítési állapotok.</p>
          </div>
          <div className="flex gap-2">
            <button onClick={() => void load()} disabled={busy} className="flex items-center gap-2 border border-white/15 px-3 py-2 text-sm hover:border-[#c8a562] disabled:opacity-50"><RefreshCw size={15} /> Frissítés</button>
            <button onClick={exportCsv} disabled={!rows.length} className="flex items-center gap-2 bg-[#c8a562] px-3 py-2 text-sm text-black disabled:opacity-40"><Download size={15} /> CSV export</button>
          </div>
        </div>

        {error ? <div className="mt-5 border border-red-500/30 bg-red-950/30 p-3 text-sm text-red-200">{error}</div> : null}

        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          <div className="border border-white/10 bg-white/[.025] p-4"><div className="text-xs text-zinc-500">ÖSSZES JELENTKEZŐ</div><div className="mt-2 text-4xl tabular-nums">{count}</div></div>
          <div className="border border-white/10 bg-white/[.025] p-4"><div className="text-xs text-zinc-500">EGYEDÜL ÉRKEZIK</div><div className="mt-2 text-4xl tabular-nums">{soloCount}</div></div>
          <div className="border border-white/10 bg-white/[.025] p-4"><div className="text-xs text-zinc-500">TÁRSASÁGGAL</div><div className="mt-2 text-4xl tabular-nums">{plusOneCount}</div></div>
        </div>

        <div className="mt-7 overflow-x-auto border border-white/10">
          <table className="w-full min-w-[900px] border-collapse text-left text-sm">
            <thead className="bg-white/[.04] text-[10px] tracking-wider text-zinc-500">
              <tr>{["ÉRKEZŐ", "E-MAIL", "SZÁNDÉK", "LÉTSZÁM", "KULCS", "E-MAIL ÁLLAPOT", "IDŐPONT"].map((item) => <th key={item} className="px-3 py-3 font-medium">{item}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-t border-white/10 align-top hover:bg-white/[.025]">
                  <td className="px-3 py-3"><div className="font-medium">{row.nickname}</div><div className="mt-1 text-[10px] text-zinc-500">{row.public_name ? "Kastélykönyv: igen" : "Privát név"}</div></td>
                  <td className="max-w-[240px] break-all px-3 py-3 text-xs text-zinc-400">{row.email}</td>
                  <td className="max-w-[240px] px-3 py-3 text-xs text-zinc-400">{row.interests.map((item) => INTEREST_LABELS[item] || item).join(", ")}</td>
                  <td className="px-3 py-3">{row.party_size}</td>
                  <td className="px-3 py-3 font-mono text-xs text-[#d9b874]">{row.invite_code}</td>
                  <td className="px-3 py-3 text-xs">{row.confirmation_sent_at ? <span className="text-lime-300">Elküldve</span> : <span className="text-amber-300">Nem küldhető / hiba</span>}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-xs text-zinc-500">{new Date(row.created_at).toLocaleString("hu-HU")}</td>
                </tr>
              ))}
              {!rows.length ? <tr><td colSpan={7} className="px-3 py-10 text-center text-sm text-zinc-500">{busy ? "Betöltés..." : "Még nincs jelentkező."}</td></tr> : null}
            </tbody>
          </table>
        </div>
        <div className="mt-4 flex items-center gap-2 text-[10px] text-zinc-600"><Users size={13} /> Az e-mail-címek és a vendéglista kizárólag admin hozzáféréssel láthatók.</div>
      </div>
    </main>
  );
}
