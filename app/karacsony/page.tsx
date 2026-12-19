import "./karacsony.css";
import type { Metadata } from "next";
import KaracsonyExperience from "@/components/christmas/KaracsonyExperience";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "A Kastély nyitva | Vállalhatatlan Karácsonyi Házibuli",
  description: "Szenteste a Kastélyban. Nem kell, hogy legyen terved szentestére. Van egy kastélyunk. Van internetünk. Mi kell még?",
  openGraph: {
    title: "A Kastély nyitva | Vállalhatatlan",
    description: "Szenteste a Kastélyban. Csöngess be a Vállalhatatlan virtuális kastélyába.",
    type: "website",
    images: [{ url: "/img/karacsony-kastely.webp", width: 640, height: 360, alt: "A Vállalhatatlan kastély kapuja havas éjszakán" }],
  },
  robots: { index: true, follow: true },
};

export default async function KaracsonyPage() {
  let registeredCount = 0;
  let guestbookNames: string[] = [];

  try {
    const db = supabaseAdmin();
    const [countResult, namesResult] = await Promise.all([
      db.from("event_registrations")
        .select("id", { count: "exact", head: true })
        .eq("event_slug", "karacsony-2026")
        .eq("status", "registered"),
      db.from("event_registrations")
        .select("nickname")
        .eq("event_slug", "karacsony-2026")
        .eq("status", "registered")
        .eq("public_name", true)
        .order("created_at", { ascending: false })
        .limit(8),
    ]);

    registeredCount = countResult.count ?? 0;
    guestbookNames = (namesResult.data ?? [])
      .map((row) => row.nickname)
      .filter((name): name is string => typeof name === "string" && name.length > 0);
  } catch (error) {
    console.error("[karacsony] public registration summary unavailable", error);
  }

  return (
    <KaracsonyExperience
      initialCount={registeredCount}
      initialGuestbookNames={guestbookNames}
    />
  );
}
