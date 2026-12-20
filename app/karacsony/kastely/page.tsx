import type { Metadata } from "next";
import CastleLobby from "@/components/castle/CastleLobby";

export const metadata: Metadata = {
  title: "A Kastély előcsarnoka | Vállalhatatlan",
  description: "Lépj be a Vállalhatatlan virtuális kastélyának előcsarnokába.",
  robots: { index: false, follow: false },
};

export default function CastleLobbyPage() {
  return <CastleLobby />;
}
