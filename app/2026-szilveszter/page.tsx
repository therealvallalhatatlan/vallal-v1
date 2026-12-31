import type { Metadata } from "next";
import CountdownScreen from "./CountdownScreen";

export const metadata: Metadata = {
  title: "Szilveszteri adás | Vállalhatatlan",
  description: "Élő szilveszteri közvetítés a Vállalhatatlan hálózatából.",
  openGraph: {
    title: "Szilveszteri adás | Vállalhatatlan",
    description: "A jelenlegi valóság hamarosan lejár. Csatlakozz az éjféli adáshoz.",
    url: "/2026-szilveszter",
    type: "website",
    images: [{ url: "/img/nyul.png", width: 1200, height: 630, alt: "Vállalhatatlan szilveszteri adás" }],
  },
  robots: { index: true, follow: true },
};

export default function SzilveszterPage() {
  return <CountdownScreen />;
}
