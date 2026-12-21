import type { Metadata } from "next";
import CastleAccessGate from "@/components/castle/CastleAccessGate";

export const metadata: Metadata = {
  title: "A Kastély előcsarnoka | Vállalhatatlan",
  description: "Lépj be a Vállalhatatlan virtuális kastélyának előcsarnokába.",
  robots: { index: false, follow: false },
};

export default function CastleLobbyPage() {
  return <CastleAccessGate />;
}
