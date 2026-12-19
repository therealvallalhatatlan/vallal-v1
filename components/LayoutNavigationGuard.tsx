"use client";

import { usePathname } from "next/navigation";
import SiteHeader from "@/components/SiteHeader";

// The castle entry is a full-screen event experience, so it intentionally has no global site header.
export default function LayoutNavigationGuard() {
  const pathname = usePathname();
  if (pathname === "/karacsony") return null;
  return <SiteHeader />;
}
