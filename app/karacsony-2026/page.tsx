import type { Metadata } from "next";
import VaknyulOrderFlow from "@/components/holiday/VaknyulOrderFlow";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "VAKNYÚL // Karácsony 2026",
  description: "Titkos téli küldemény a Vállalhatatlan hálózatából. Készítsd el a saját VAKNYÚL csomagodat.",
  openGraph: {
    title: "VAKNYÚL // Karácsony 2026",
    description: "Titkos téli küldemény a Vállalhatatlan hálózatából.",
    type: "website",
    images: [{ url: "/img/avatar.webp", width: 920, height: 920, alt: "V nyuszimaszkos portréja" }],
  },
  robots: { index: true, follow: true },
};

export default function Karacsony2026Page() {
  return loadPickupPoints();
}

async function loadPickupPoints() {
  try {
    const { data, error } = await supabaseAdmin()
      .from("distribution_cells")
      .select("id, name, city, country_code, pickup_public_name, pickup_area, pickup_description")
      .eq("status", "active")
      .eq("pickup_enabled", true)
      .order("pickup_sort_order", { ascending: true })
      .order("city", { ascending: true })
      .order("name", { ascending: true });

    if (error) throw error;

    const pickupPoints = (data ?? []).map((row) => ({
      id: row.id,
      name: row.pickup_public_name?.trim() || row.name,
      city: row.city,
      countryCode: row.country_code,
      area: row.pickup_area,
      description: row.pickup_description,
    }));

    return <VaknyulOrderFlow initialPickupPoints={pickupPoints} />;
  } catch (error) {
    console.error("[karacsony-2026] pickup points lookup failed", error);
    return <VaknyulOrderFlow initialPickupPoints={null} />;
  }
}
