"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { ArrowUpRight, Menu } from "lucide-react"
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"

const navigationSections = [
  {
    label: "KÖNYVEK",
    items: [
      {
        href: "/konyv-v2",
        label: "A MÁSODIK KÖNYV",
        description: "A könyvben áll össze a történet.",
      },
      {
        href: "/konyv-1",
        label: "AZ ELSŐ KÖNYV",
        description: "Az első kötet és a történet kezdete.",
      },
    ],
  },
  {
    label: "KALENDÁRIUM",
    items: [
      {
        href: "/kalendarium-demo",
        label: "KALENDÁRIUM 2027",
        description: "Napi nézet, küldemények és saját tér.",
      },
      {
        href: "/kalendarium",
        label: "NYOMTATOTT KIADÁS",
        description: "A kalendárium könyv és előrendelés.",
      },
    ],
  },
  {
    label: "FELFEDEZÉS",
    items: [
      {
        href: "/halozat",
        label: "HÁLÓZAT",
        description: "Kapcsolódási pontok és belső útvonalak.",
      },
      {
        href: "/lab",
        label: "LABOR",
        description: "Kísérletek, szoftver és neuromarketing.",
      },
      {
        href: "/nyitott-muhely",
        label: "NYITOTT MŰHELY",
        description: "A készülő dolgok és a műhely belseje.",
      },
      {
        href: "/projektek",
        label: "PROJEKTEK",
        description: "Aktív és lezárt beavatkozások.",
      },
    ],
  },
  {
    label: "KÖZÖSSÉG",
    items: [
      {
        href: "/shop",
        label: "BOLT",
        description: "Tárgyak, kiadványok és viselhető nyomok.",
      },
      {
        href: "/tamogatas",
        label: "CREW",
        description: "A projekt támogatása és fenntartása.",
      },
      {
        href: "/kapcsolat",
        label: "KAPCSOLAT",
        description: "Üzenet és közvetlen elérhetőség.",
      },
    ],
  },
] as const

function isActivePath(pathname: string, href: string) {
  if (href === "/") return pathname === "/"
  return pathname === href || pathname.startsWith(`${href}/`)
}

export default function GlobalSiteNavigation() {
  const pathname = usePathname() || "/"

  return (
    <header
      className="fixed left-0 right-0 top-0 z-50 flex h-[72px] items-center justify-between border-b border-[#333a34] bg-[#080a08] px-5 sm:px-7"
      style={{
        paddingTop: "env(safe-area-inset-top)",
        pointerEvents: "auto",
        touchAction: "manipulation",
      }}
    >
      <Link
        href="/"
        aria-label="Vállalhatatlan kezdőlap"
        className="inline-flex h-full shrink-0 items-center"
      >
        <img
          src="/img/logo.png?v=20261207-global-nav"
          alt="Vállalhatatlan"
          width={128}
          height={55}
          loading="eager"
          decoding="async"
          fetchPriority="high"
          className="block h-[46px] w-[107px] object-contain object-left"
        />
      </Link>

      <Sheet>
        <SheetTrigger asChild>
          <button
            type="button"
            aria-label="Oldalnavigáció megnyitása"
            className="group relative inline-flex h-11 w-11 items-center justify-center border border-[#414a42] text-[#dfe4df] transition-colors hover:border-[#aab4aa] hover:bg-white/[0.045] hover:text-white focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-[#c5cec5]"
          >
            <Menu className="h-5 w-5 transition-transform duration-200 group-hover:scale-105" strokeWidth={1.6} />
            <span className="absolute bottom-1 left-1/2 h-px w-3 -translate-x-1/2 bg-[#858f85] opacity-70" aria-hidden="true" />
          </button>
        </SheetTrigger>

        <SheetContent
          side="right"
          className="z-[110] flex w-[min(27rem,92vw)] flex-col gap-0 overflow-hidden border-l border-[#343c35] bg-[#0b0e0b] p-0 text-[#e8ece8] shadow-[-24px_0_70px_rgba(0,0,0,0.6)]"
          style={{ fontFamily: "var(--font-mono-tech)" }}
        >
          <SheetHeader className="relative border-b border-[#343c35] px-6 pb-5 pt-7 pr-16 text-left">
            <div className="flex items-center justify-between">
              <img
                src="/img/logo.png?v=20261207-global-nav"
                alt="Vállalhatatlan"
                width={128}
                height={55}
                className="h-[34px] w-[79px] object-contain object-left"
              />
              <span className="text-[9px] tracking-[0.2em] text-[#788278]">INDEX / 2027</span>
            </div>
            <SheetTitle className="mt-7 text-[11px] font-medium uppercase tracking-[0.28em] text-[#e1e6e1]">
              NAVIGÁCIÓ
            </SheetTitle>
            <SheetDescription className="text-[11px] leading-relaxed tracking-[0.04em] text-[#788278]">
              Válassz egy útvonalat.
            </SheetDescription>
          </SheetHeader>

          <nav aria-label="Oldalak közötti navigáció" className="flex-1 overflow-y-auto px-4 py-5">
            <div className="space-y-7">
              <section>
                <div className="mb-2 px-4 text-[9px] uppercase tracking-[0.28em] text-[#697369]">
                  KEZDŐLAP
                </div>
                <SheetClose asChild>
                  <Link
                    href="/"
                    aria-current={pathname === "/" ? "page" : undefined}
                    className={`group flex items-center justify-between border px-4 py-4 transition-colors ${
                      pathname === "/"
                        ? "border-[#879287]/50 bg-white/[0.055]"
                        : "border-transparent hover:border-[#465047] hover:bg-white/[0.025]"
                    }`}
                  >
                    <span className="text-sm font-semibold tracking-[0.12em] text-[#e2e7e2]">VÁLLALHATATLAN</span>
                    <ArrowUpRight className="h-4 w-4 text-[#7d887d] transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                  </Link>
                </SheetClose>
              </section>

              {navigationSections.map((section) => (
                <section key={section.label}>
                  <div className="mb-2 px-4 text-[9px] uppercase tracking-[0.28em] text-[#697369]">
                    {section.label}
                  </div>
                  <ul className="space-y-1">
                    {section.items.map((item, index) => {
                      const active = isActivePath(pathname, item.href)
                      return (
                        <li key={item.href}>
                          <SheetClose asChild>
                            <Link
                              href={item.href}
                              aria-current={active ? "page" : undefined}
                              className={`group relative block border px-4 py-3.5 transition-colors ${
                                active
                                  ? "border-[#879287]/45 bg-white/[0.055]"
                                  : "border-transparent hover:border-[#465047] hover:bg-white/[0.025]"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-3">
                                <span className="flex min-w-0 items-center gap-3">
                                  <span className="w-5 shrink-0 font-mono text-[9px] tabular-nums text-[#626d63]">
                                    {String(index + 1).padStart(2, "0")}
                                  </span>
                                  <span className={`truncate text-[12px] font-semibold tracking-[0.12em] transition-colors ${
                                    active ? "text-white" : "text-[#d5dbd5] group-hover:text-white"
                                  }`}>
                                    {item.label}
                                  </span>
                                </span>
                                <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[#667166] transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-[#dfe5df]" />
                              </div>
                              <p className="mt-2 pl-8 text-[10px] leading-relaxed tracking-[0.035em] text-[#788278] transition-colors group-hover:text-[#aeb7ae]">
                                {item.description}
                              </p>
                            </Link>
                          </SheetClose>
                        </li>
                      )
                    })}
                  </ul>
                </section>
              ))}
            </div>
          </nav>

          <div className="border-t border-[#343c35] px-6 py-4">
            <div className="flex items-center justify-between text-[9px] uppercase tracking-[0.16em] text-[#687368]">
              <span>V. / 2027</span>
              <span>VÁLLALHATATLAN</span>
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </header>
  )
}
