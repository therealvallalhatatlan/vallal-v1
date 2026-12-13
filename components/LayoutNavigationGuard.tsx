"use client"

import SiteHeader from "@/components/SiteHeader"

// One shared header on every route, matching the /halozat experience.
export default function LayoutNavigationGuard() {
  return <SiteHeader />
}
