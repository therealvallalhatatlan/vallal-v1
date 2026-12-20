"use client";

import { usePathname } from "next/navigation";
import SiteHeader from "@/components/SiteHeader";

// The castle experience is full-screen, so it intentionally has no global site header.
export default function LayoutNavigationGuard() {
  const pathname = usePathname();
  if (pathname === "/karacsony" || pathname.startsWith("/karacsony/kastely")) return null;
  return <SiteHeader />;
}
