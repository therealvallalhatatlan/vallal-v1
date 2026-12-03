import type { Metadata } from "next";
import VaknyulOrderFlow from "@/components/holiday/VaknyulOrderFlow";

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
  return <VaknyulOrderFlow />;
}
