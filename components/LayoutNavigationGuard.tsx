"use client";

import { usePathname } from "next/navigation";
import SiteHeader from "@/components/SiteHeader";

// Full-screen experiences intentionally have no global site header.
export default function LayoutNavigationGuard() {
  const pathname = usePathname();
  if (
    pathname === "/karacsony" ||
    pathname.startsWith("/karacsony/kastely") ||
    pathname === "/2026-szilveszter"
  ) return null;
  return <SiteHeader />;
}
