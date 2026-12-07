"use client"

import { usePathname } from "next/navigation"
import SiteHeader from "@/components/SiteHeader"
import GlobalSiteNavigation from "@/components/GlobalSiteNavigation"

export default function LayoutNavigationGuard() {
  const pathname = usePathname()

  // The Hálózat keeps its own authenticated, notification-aware navigation.
  // Every other route gets the lightweight site-wide page navigation.
  if (pathname === "/halozat") return <SiteHeader />

  return <GlobalSiteNavigation />
}
