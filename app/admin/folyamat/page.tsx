"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSessionGuard } from "@/hooks/useSessionGuard";

type OrderStatus = "paid" | "ready_to_dispatch" | "dispatched" | "fulfilled" | "cancelled";

type AdminOrder = {
  id: string;
  created_at: string;
  product_id: string | null;
  amount: number;
  currency: string;
  status: OrderStatus;
  delivery_type: string | null;
  customer_email: string | null;
  customer_name: string | null;
  delivery_note: string | null;
  dispatch_photo_url: string | null;
  dispatch_coordinates: { lat: number; lng: number } | null;
  dispatch_sent_at: string | null;
  fulfilled_at: string | null;
  user_received_at: string | null;
  metadata: Record<string, unknown> | null;
};

type AccessState = "checking" | "allowed" | "denied" | "error";

const COLUMNS: { status: OrderStatus; title: string; hint: string }[] = [
  { status: "paid", title: "Új / egyeztetés", hint: "Fizetett, még nincs összerakva" },
  { status: "ready_to_dispatch", title: "Csomag kész", hint: "Összerakva, indulásra vár" },
  { status: "dispatched", title: "Úton / átvételre vár", hint: "Ledobva, feladva vagy leadva" },
  { status: "fulfilled", title: "Átvette", hint: "Lezárt rendelések" },
];

const NEXT_STATUS: Partial<Record<OrderStatus, OrderStatus>> = {
  paid: "ready_to_dispatch",
  ready_to_dispatch: "dispatched",
  dispatched: "fulfilled",
};

const DELIVERY_LABELS: Record<string, string> = {
  dead_drop: "Dead drop",
  anonymous_locker: "Csomagautomata",
  personal: "Disztrónyúl",
  hu_shipping: "Csomagautomata",
  eu_shipping: "EU szállítás",
  global_shipping: "Nemzetközi",
};

function nextLabel(order: AdminOrder): string | null {
  if (order.status === "paid") return "Csomag kész →";
  if (order.status === "dispatched") return "Átvette ✓";
  if (order.status !== "ready_to_dispatch") return null;
  if (order.delivery_type === "dead_drop") return "Ledobtam →";
  if (order.delivery_type === "personal") return "Leadtam →";
  return "Feladtam →";
}

function metaText(order: AdminOrder, key: string): string | null {
  const value = order.metadata?.[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function ageDays(iso: string): number {
  return Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
}

export default function AdminFolyamatPage() {
  const { session, loading } = useSessionGuard();
  const token = (session as any)?.access_token as string | undefined;

  const [orders, setOrders] = useState<AdminOrder[]>([]);
  const [accessState, setAccessState] = useState<AccessState>("checking");
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [showFulfilled, setShowFulfilled] = useState(false);

  const headers = useMemo(() => {
    if (!token) return undefined;
    return { Authorization: `Bearer ${token}` };
  }, [token]);

  const loadOrders = useCallback(async () => {
    if (!headers) return;
    try {
      const params = new URLSearchParams({
        status: "paid,ready_to_dispatch,dispatched,fulfilled",
        limit: "200",
      });
      const response = await fetch(`/api/admin/orders?${params.toString()}`, {
        headers,
        cache: "no-store",
      });
      if (response.status === 401 || response.status === 403) {
        setOrders([]);
        setAccessState("denied");
        return;
      }
      if (!response.ok) throw new Error("Nem sikerült lekérni a rendeléseket.");
      const payload = (await response.json()) as { orders?: AdminOrder[] };
      setOrders(payload.orders ?? []);
      setAccessState("allowed");
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ismeretlen hiba");
      setAccessState((prev) => (prev === "allowed" ? prev : "error"));
    }
  }, [headers]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const moveOrder = async (order: AdminOrder, toStatus: OrderStatus) => {
    if (!headers || busyId) return;
    setBusyId(order.id);
    setError(null);
    try {
      const response = await fetch(`/api/admin/orders/${order.id}`, {
        method: "PATCH",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({
          status: toStatus,
          deliveryNote: order.delivery_note ?? undefined,
          dispatchPhotoUrl: order.dispatch_photo_url,
          dispatchCoordinates: order.dispatch_coordinates,
        }),
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(payload?.error || "Nem sikerült módosítani a státuszt.");
      }
      setOrders((prev) =>
        prev.map((item) => (item.id === order.id ? { ...item, status: toStatus } : item)),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ismeretlen hiba");
    } finally {
      setBusyId(null);
    }
  };

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return orders;
    return orders.filter((order) =>
      [order.customer_name, order.customer_email, order.product_id, metaText(order, "pickupPoint"), metaText(order, "city")]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(q)),
    );
  }, [orders, query]);

  if (loading || (session && token && accessState === "checking")) {
    return <div className="p-6 text-white">Jogosultság ellenőrzése...</div>;
  }

  if (!session || !token || accessState === "denied") {
    return (
      <main className="mx-auto max-w-xl p-6 text-white" role="alert">
        <h1 className="text-xl font-semibold">Nincs hozzáférés</h1>
        <p className="mt-2 text-sm text-white/60">Ez az oldal kizárólag admin/editor jogosultsággal érhető el.</p>
      </main>
    );
  }

  if (accessState !== "allowed") {
    return (
      <main className="mx-auto max-w-xl p-6 text-white" role="alert">
        <h1 className="text-xl font-semibold">A jogosultság nem ellenőrizhető</h1>
        <p className="mt-2 text-sm text-red-300">{error || "Az oldal nem jeleníthető meg."}</p>
        <button type="button" onClick={() => window.location.reload()} className="mt-4 border border-white/20 px-3 py-2 text-sm hover:bg-white/5">
          Újrapróbálás
        </button>
      </main>
    );
  }

  const openCount = orders.filter((order) => order.status !== "fulfilled").length;

  return (
    <div className="mx-auto max-w-[1400px] space-y-4 p-4 text-white sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Rendelési folyamat</h1>
          <p className="mt-1 text-sm text-white/60">{openCount} nyitott rendelés · egy koppintással léptetheted tovább őket</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Keresés név, e-mail, hely..."
            className="border border-white/20 bg-black/40 px-3 py-2 text-sm"
          />
          <button type="button" onClick={() => void loadOrders()} className="border border-white/20 px-3 py-2 text-sm hover:bg-white/5">
            Frissítés
          </button>
          <Link href="/admin/orders" className="text-sm text-lime-300 hover:underline">
            Lista nézet →
          </Link>
        </div>
      </div>

      {error ? <div className="rounded border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-300">{error}</div> : null}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {COLUMNS.map((column) => {
          const columnOrders = visible
            .filter((order) => order.status === column.status)
            .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
          const collapsed = column.status === "fulfilled" && !showFulfilled;
          return (
            <section key={column.status} className="rounded border border-white/15 bg-black/30">
              <header className="border-b border-white/10 px-3 py-2">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold uppercase tracking-wide">{column.title}</h2>
                  <span className="border border-lime-200/30 px-2 py-0.5 text-xs text-lime-200">{columnOrders.length}</span>
                </div>
                <p className="mt-0.5 text-xs text-white/45">{column.hint}</p>
                {column.status === "fulfilled" && columnOrders.length > 0 ? (
                  <button type="button" onClick={() => setShowFulfilled((prev) => !prev)} className="mt-1 text-xs text-lime-300 hover:underline">
                    {showFulfilled ? "Elrejtés" : "Mutasd"}
                  </button>
                ) : null}
              </header>
              <div className="space-y-2 p-2">
                {collapsed ? null : columnOrders.length === 0 ? (
                  <p className="px-1 py-3 text-sm text-white/40">Üres.</p>
                ) : (
                  columnOrders.map((order) => {
                    const days = ageDays(order.created_at);
                    const stale = order.status === "paid" && days >= 3;
                    const label = nextLabel(order);
                    const next = NEXT_STATUS[order.status];
                    const place = metaText(order, "pickupPoint") || metaText(order, "pickupPointName") || metaText(order, "city");
                    return (
                      <article key={order.id} className={`rounded border bg-black/40 p-3 ${stale ? "border-red-400/50" : "border-white/10"}`}>
                        <div className="flex items-start justify-between gap-2">
                          <Link href={`/admin/orders/${order.id}`} className="font-medium text-lime-200 hover:underline">
                            {order.customer_name || order.customer_email || order.id.slice(0, 8)}
                          </Link>
                          <span className={`shrink-0 text-xs ${stale ? "font-semibold text-red-300" : "text-white/45"}`}>
                            {days === 0 ? "ma" : `${days} napja`}
                          </span>
                        </div>
                        {order.customer_name && order.customer_email ? (
                          <div className="mt-0.5 break-all text-xs text-white/50">{order.customer_email}</div>
                        ) : null}
                        <div className="mt-2 flex flex-wrap gap-1 text-[11px]">
                          <span className="border border-white/15 px-1.5 py-0.5 text-white/70">{order.product_id || "termék?"}</span>
                          <span className="border border-white/15 px-1.5 py-0.5 text-white/70">
                            {DELIVERY_LABELS[order.delivery_type || ""] || order.delivery_type || "átvétel?"}
                          </span>
                          {place ? <span className="border border-white/15 px-1.5 py-0.5 text-white/70">{place}</span> : null}
                          {order.user_received_at ? <span className="border border-lime-200/40 px-1.5 py-0.5 text-lime-200">vásárló jelezte: átvette</span> : null}
                        </div>
                        {label && next ? (
                          <button
                            type="button"
                            disabled={busyId === order.id}
                            onClick={() => void moveOrder(order, next)}
                            className="mt-3 w-full border border-lime-200/40 bg-lime-200/10 px-3 py-2 text-sm font-medium text-lime-100 hover:bg-lime-200/20 disabled:opacity-50"
                          >
                            {busyId === order.id ? "Mentés..." : label}
                          </button>
                        ) : null}
                      </article>
                    );
                  })
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
