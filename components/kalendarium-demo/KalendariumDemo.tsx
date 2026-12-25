"use client"

import { useEffect, useMemo, useState } from "react"
import {
  ArrowLeft, ArrowRight, Bell, Bookmark, CalendarDays, ChevronLeft, ChevronRight,
  Compass, FileText, Image as ImageIcon, Layers, Loader2, Menu, Mic, MoreHorizontal, Pause, Play,
  Plus, Search, Send, ShoppingBag, Trash2, UserRound, Users, Video, X
} from "lucide-react"

type Tab = "today" | "calendar" | "discover" | "creators" | "submit" | "archive" | "market" | "profile" | "admin"
type View = "week" | "month"
type DropType = "story" | "music" | "gallery" | "video"
type Task = { id: number; title: string; done: boolean }
type EventItem = { id: number; time: string; title: string; duration: string; done: boolean }
type Submission = { id: string; title: string; author: string; date: string; format: string; notification: string }
type NoteItem = { id: number; type: "text" | "audio"; title: string; content?: string }

const drops = [
  { id: "0327", date: "03.27.", title: "TALÁLKOZÁS AZ ERDŐ ISTENEIVEL", type: "story" as DropType, creator: "Vállalhatatlan", format: "Novella · Fotósorozat · Zene", image: "/img/1785588403896.png", summary: "Egy történet azokról a dolgokról, amelyekről nem tudjuk, hogy megtörténtek-e velünk." },
  { id: "0326", date: "03.26.", title: "ANALÓG ANGELIKA", type: "gallery" as DropType, creator: "Analóg Angelika", format: "", image: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=900&q=85", summary: "A budapesti művészeti-kulturális élet elismert szereplője" },
  { id: "0325", date: "03.25.", title: "BUDAPEST SKIZO", type: "video" as DropType, creator: "Budapest Skizo", format: "", image: "https://images.unsplash.com/photo-1506157786151-b8491531f063?auto=format&fit=crop&w=900&q=85", summary: "Szörnyek föld alatt előadás a Nemzetiben" },
  { id: "0324", date: "03.24.", title: "DJ MANGO", type: "music" as DropType, creator: "Dj Mango", format: "", image: "https://images.unsplash.com/photo-1511379938547-c1f69419868d?auto=format&fit=crop&w=900&q=85", summary: "Szubkulturális análdugó mix, a Katlanból" },
  { id: "0323", date: "03.23.", title: "VÁROSI MARADVÁNYOK", type: "gallery" as DropType, creator: "N. K.", format: "Kép / vizuál · Fotósorozat / 12 kép", image: "https://images.unsplash.com/photo-1518005020951-eccb494ad742?auto=format&fit=crop&w=900&q=85", summary: "Tizenkét kép a város üresen maradt tereiről." },
]

const initialTasks: Task[] = [
  { id: 1, title: "Leadni a szöveget", done: true },
  { id: 2, title: "Posta", done: false },
  { id: 3, title: "Esemény egyeztetés", done: false },
]
const initialEvents: EventItem[] = [
  { id: 1, time: "14:00", title: "Pszichológus", duration: "14:00–15:00", done: false },
  { id: 2, time: "20:00", title: "Vetítés @ Analog", duration: "20:00–22:00", done: false },
]
const weekdays = ["H", "K", "Sze", "Cs", "P", "Szo", "V"]
const cx = {
  eyebrow: "font-mono text-[9px] uppercase tracking-[.2em] text-[#9ba39c]",
  title: "kal-feature-display font-extrabold uppercase tracking-[-.04em] leading-[.92]",
  button: "inline-flex min-h-11 items-center justify-center gap-2 border border-[#59625b] px-4 text-[11px] font-semibold uppercase tracking-[.12em] transition hover:bg-[#e8eae6] hover:text-[#111512] disabled:opacity-40",
}

function IconButton({ label, children, onClick }: { label: string; children: React.ReactNode; onClick?: () => void }) {
  return <button type="button" aria-label={label} title={label} onClick={onClick} className="grid h-10 w-10 place-items-center text-[#c5cbc5] transition hover:bg-white/10">{children}</button>
}

function DateRoller({ digits, className }: { digits: string; className: string }) {
  return <span aria-hidden="true" className={`kal-date-wheel ${className}`}><span>{Array.from(digits).map((digit, index) => <span key={`${digit}-${index}`}>{digit}</span>)}</span></span>
}
export default function KalendariumDemo() {
  const [tab, setTab] = useState<Tab>("today")
  const [calendarView, setCalendarView] = useState<View>("week")
  const [selectedDay, setSelectedDay] = useState(27)
  const [tasks, setTasks] = useState(initialTasks)
  const [events, setEvents] = useState(initialEvents)
  const [note, setNote] = useState("")
  const [noteMode, setNoteMode] = useState<"text" | "audio">("text")
  const [notes, setNotes] = useState<NoteItem[]>([])
  const [saved, setSaved] = useState<string[]>(["0326"])
  const [activeDrop, setActiveDrop] = useState<string | null>(null)
  const [dropLoading, setDropLoading] = useState(false)
  const [pageLoading, setPageLoading] = useState(true)
  const [playing, setPlaying] = useState(false)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [filter, setFilter] = useState("Összes")
  const [modal, setModal] = useState<"none" | "add" | "event" | "task" | "note" | "settings">("none")
  const [newTitle, setNewTitle] = useState("")
  const [newTime, setNewTime] = useState("09:00")
  const [adminPanel, setAdminPanel] = useState<"overview" | "editor" | "team">("overview")
  const [adminTitle, setAdminTitle] = useState("A NEGYEDIK SZOMSZÉD")
  const [adminDate, setAdminDate] = useState("2027-03-27")
  const [adminType, setAdminType] = useState("Több formátum")
  const [adminStatus, setAdminStatus] = useState("Vázlat")
  const [adminMessage, setAdminMessage] = useState("Ma egy új küldemény érkezett. Nézz be!")
  const [adminToast, setAdminToast] = useState("")
  const [activeSubmissionId, setActiveSubmissionId] = useState<string | null>(null)
  const [pendingSubmissions, setPendingSubmissions] = useState<Submission[]>([
    { id: "submission-001", title: "MINDENEK ELŐTT A CSEND", author: "N. K.", date: "2027-03-24", format: "Fotósorozat · 12 kép", notification: "Ma egy új alkotás érkezett." },
  ])
  const [editor, setEditor] = useState("V.")
  const [role, setRole] = useState("Szerkesztő")
  const [actingRole, setActingRole] = useState<"Tulajdonos" | "Szerkesztő">("Tulajdonos")
  const [newMember, setNewMember] = useState("")
  const [members, setMembers] = useState([
    { name: "V.", email: "v@vallalhatatlan.online", role: "Tulajdonos", status: "Aktív" },
    { name: "Bálint Dorottya", email: "dorottya@example.com", role: "Szerkesztő", status: "Aktív" },
    { name: "N. K.", email: "nk@example.com", role: "Szerkesztő", status: "Meghívásra vár" },
  ])
  const selectedDrop = drops.find(d => d.id === activeDrop) ?? drops[0]
  const monthGrid = useMemo(() => {
    const first = new Date(2027, 2, 1)
    const offset = (first.getDay() + 6) % 7
    return [...Array(offset).fill(null), ...Array.from({ length: 31 }, (_, i) => i + 1)]
  }, [])

  useEffect(() => {
    if (!activeDrop || !dropLoading) return
    const timer = window.setTimeout(() => setDropLoading(false), 620)
    return () => window.clearTimeout(timer)
  }, [activeDrop, dropLoading])

  useEffect(() => {
    let finishTimer: number | undefined
    let fallbackTimer: number | undefined
    const finishLoading = () => {
      if (fallbackTimer !== undefined) window.clearTimeout(fallbackTimer)
      finishTimer = window.setTimeout(() => setPageLoading(false), 360)
    }

    if (document.readyState === "complete") {
      finishTimer = window.setTimeout(() => setPageLoading(false), 520)
    } else {
      window.addEventListener("load", finishLoading, { once: true })
      fallbackTimer = window.setTimeout(finishLoading, 7000)
    }

    return () => {
      window.removeEventListener("load", finishLoading)
      if (finishTimer !== undefined) window.clearTimeout(finishTimer)
      if (fallbackTimer !== undefined) window.clearTimeout(fallbackTimer)
    }
  }, [])

  const screenLoading = pageLoading || dropLoading

  function openDrop(id: string) {
    setDropLoading(true)
    setActiveDrop(id)
  }
  function toggleTask(id: number) { setTasks(current => current.map(task => task.id === id ? { ...task, done: !task.done } : task)) }
  function toggleEvent(id: number) { setEvents(current => current.map(event => event.id === id ? { ...event, done: !event.done } : event)) }
  function removeTask(id: number) { setTasks(current => current.filter(task => task.id !== id)) }
  function removeEvent(id: number) { setEvents(current => current.filter(event => event.id !== id)) }
  function saveTextNote() {
    const content = note.trim()
    if (!content) return
    setNotes(current => [...current, { id: Date.now(), type: "text", title: content.split(/\s+/).slice(0, 5).join(" "), content }])
    setNote("")
  }
  function addAudioNotePlaceholder() {
    setNotes(current => [...current, { id: Date.now(), type: "audio", title: "Új hangjegyzet", content: "A hangrögzítés a következő fejlesztési körben érkezik." }])
  }
  function removeNote(id: number) { setNotes(current => current.filter(item => item.id !== id)) }
  function addTask() {
    if (!newTitle.trim()) return
    setTasks(current => [...current, { id: Date.now(), title: newTitle.trim(), done: false }])
    setNewTitle(""); setModal("none")
  }
  function addEvent() {
    if (!newTitle.trim()) return
    setEvents(current => [...current, { id: Date.now(), time: newTime, title: newTitle.trim(), duration: newTime, done: false }].sort((a,b)=>a.time.localeCompare(b.time)))
    setNewTitle(""); setModal("none")
  }
  function toggleSave(id: string) { setSaved(current => current.includes(id) ? current.filter(x=>x!==id) : [...current,id]) }
  function inviteMember() {
    if (!newMember.trim()) return
    setMembers(current => [...current, { name: newMember.trim(), email: newMember.trim(), role, status: "Meghívásra vár" }])
    setNewMember("")
  }

  const navItems: { id: Tab; label: string; icon: React.ReactNode; detail?: string }[] = [
    { id: "today", label: "MA", icon: <span className="text-xl leading-none">■</span> },
    { id: "calendar", label: "NAPTÁR", icon: <CalendarDays size={19} strokeWidth={1.5}/> },
    { id: "discover", label: "FELFEDEZÉS", icon: <Compass size={19} strokeWidth={1.5}/> },
    { id: "creators", label: "ALKOTÓK", detail: "NÉVMUTATÓ", icon: <Users size={19} strokeWidth={1.5}/> },
    { id: "submit", label: "BEKÜLDÉS", icon: <Send size={19} strokeWidth={1.5}/> },
    { id: "archive", label: "ARCHÍVUM", icon: <Layers size={19} strokeWidth={1.5}/> },
    { id: "market", label: "PIAC", detail: "PRINT / MERCH", icon: <ShoppingBag size={19} strokeWidth={1.5}/> },
    { id: "profile", label: "PROFIL", icon: <UserRound size={19} strokeWidth={1.5}/> },
  ]

  return (
    <main className="min-h-screen bg-[#111512] text-[#e8eae6] selection:bg-[#dce2dc] selection:text-[#111512]">
      <style>{`.content-above:has(.kalendarium-demo-shell) > header { display: none !important; }`}</style>
      <div className="kalendarium-demo-shell mx-auto min-h-screen w-full max-w-[1648px]">
        <div className="min-h-screen lg:grid lg:grid-cols-[266px_minmax(0,1fr)]">
          <aside className="kal-desktop-rail sticky top-0 hidden h-screen flex-col overflow-hidden border-r border-[#39413b] bg-[#090c0a] px-5 py-5 lg:flex">
            <button type="button" onClick={()=>setTab("today")} className="text-left">
              <img src="/img/logo.png" alt="Vállalhatatlan" className="block h-auto w-[159px] max-w-full object-contain object-left" />
              <span className="mt-1 block pl-1 font-serif text-[11px] tracking-[.19em] text-[#d3d4c9]">KALENDÁRIUM 2027</span>
            </button>
            <div className="mt-3 border-t border-[#39413b] pt-4"/>
            <nav className="mt-2 flex-none space-y-0.5">
              {navItems.filter(item=>item.id!=="profile").map(item=><button key={item.id} onClick={()=>setTab(item.id)} className={"flex min-h-[44px] w-full items-center gap-3 border-l-2 px-3 py-2 text-left transition " + (tab===item.id ? "border-[#d9f36b] bg-[#222a20] text-[#d9f36b]" : "border-transparent text-[#c2c7bf] hover:bg-white/[.045] hover:text-white")}>{item.icon}<span className="min-w-0"><span className="block text-[12px] font-medium tracking-[.08em]">{item.label}</span>{item.detail&&<span className="mt-0.5 block text-[9px] tracking-[.14em] opacity-60">{item.detail}</span>}</span></button>)}
            </nav>
            <div className="mt-5 border-t border-[#39413b] pt-4">
              <button onClick={()=>setModal("settings")} className="w-full border border-[#d0d2c8]/80 p-3 text-left transition hover:border-[#d9f36b] hover:bg-white/[.04]">
                <span className="flex items-center justify-between font-serif text-[15px] tracking-[.1em]">PÁRTOLÓI KÖR <ArrowRight size={17}/></span>
                <span className="mt-2 block text-xs leading-5 text-[#aeb6ac]">Támogasd a Kalendáriumot!</span>
              </button>
            </div>
            <div className="mt-auto flex min-h-0 flex-1 items-end justify-center overflow-hidden pt-3">
              <img src="/img/nyul.png" alt="" className="block max-h-[250px] w-full object-contain object-bottom opacity-90" />
            </div>
          </aside>

          <div className="min-w-0">
            <header className="sticky top-0 z-30 border-b border-[#39413b] bg-[#090c0a]/95 px-4 backdrop-blur-md sm:px-7 lg:px-11">
              <div className="hidden min-h-[62px] items-center justify-between gap-6 lg:flex">
                <p className="font-serif text-[17px] italic tracking-wide text-[#d6d4ca]">Egy nap, egy történet, egy csomó érdekes ember.</p>
                <div className="flex items-center gap-5">
                  <label className="flex h-10 w-[280px] items-center gap-3 rounded-full border border-[#59625b] px-4 text-[#b8c0b7] focus-within:border-[#d9f36b]">
                    <Search size={16}/>
                    <input aria-label="Keresés" placeholder="Keresés..." onFocus={()=>setTab("discover")} className="w-full bg-transparent text-sm outline-none placeholder:text-[#858d84]"/>
                  </label>
                  <button type="button" aria-label="Értesítések" onClick={()=>setModal("settings")} className="relative grid h-10 w-10 place-items-center text-[#e5e7df] hover:text-[#d9f36b]"><Bell size={22} strokeWidth={1.5}/><span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-[#d9f36b]"/></button>
                  <button type="button" onClick={()=>setTab("profile")} className="flex items-center gap-3 text-sm text-[#e5e7df] hover:text-[#d9f36b]">
                    <span className="grid h-9 w-9 place-items-center overflow-hidden rounded-full border border-[#59625b] bg-[#272c27]"><img src="/img/avatar.webp" alt="" className="h-full w-full object-cover grayscale"/></span>
                    <span className="text-xs tracking-[.12em]">V.</span>
                    <ChevronRight className="rotate-90" size={14}/>
                  </button>
                </div>
              </div>
              <div className="flex min-h-[66px] items-center justify-between gap-2 py-1 lg:hidden" style={{paddingTop:"env(safe-area-inset-top)"}}>
                <button type="button" onClick={()=>setTab("today")} className="min-w-0 text-left">
                  <img src="/img/logo.png" alt="Vállalhatatlan" className="block h-auto w-[104px] max-w-full object-contain object-left" />
                  <span className="mt-1 block pl-0.5 font-serif text-[8px] tracking-[.2em] text-[#c6c8bd]">KALENDÁRIUM 2027</span>
                </button>
                <div className="flex shrink-0 items-center gap-0.5">
                  <button type="button" aria-label="Értesítések" onClick={()=>setModal("settings")} className="relative grid h-10 w-10 place-items-center text-[#e5e7df]"><Bell size={22} strokeWidth={1.6}/><span className="absolute right-[8px] top-[7px] h-1.5 w-1.5 rounded-full bg-[#d9f36b]"/></button>
                  <button type="button" aria-label="Profil" onClick={()=>setTab("profile")} className="h-9 w-9 overflow-hidden rounded-full border border-[#59625b] bg-[#242a24]"><img src="/img/avatar.webp" alt="" className="h-full w-full object-cover grayscale"/></button>
                  <button type="button" aria-label="Menü" onClick={()=>setMobileMenuOpen(value=>!value)} className="grid h-10 w-10 place-items-center text-[#e5e7df]"><Menu size={23} strokeWidth={1.6}/></button>
                </div>
              </div>
              {mobileMenuOpen&&<div className="absolute inset-x-0 top-full z-40 border-b border-[#39413b] bg-[#0b0e0c] p-3 shadow-2xl lg:hidden"><div className="grid grid-cols-2 gap-1">{navItems.map(item=><button key={item.id} onClick={()=>{setTab(item.id);setMobileMenuOpen(false)}} className={"flex items-center gap-3 border border-[#303832] px-3 py-3 text-left text-[11px] tracking-wide " + (tab===item.id?"border-[#d9f36b] text-[#d9f36b]":"text-[#d4d7cf]")}>{item.icon}<span>{item.label}</span></button>)}<button onClick={()=>{setTab("admin");setMobileMenuOpen(false)}} className="col-span-2 border border-[#303832] px-3 py-3 text-left text-[11px] tracking-wide text-[#aeb6ac]">SZERKESZTŐSÉG ↗</button></div></div>}
            </header>

            <section className="w-full px-4 pb-32 pt-3 sm:px-7 sm:pb-28 sm:pt-5 lg:px-9 lg:pb-12 lg:pt-0">
            {tab === "today" && (
              <>
              <div className="kal-desktop-date relative isolate hidden h-[134px] items-center overflow-hidden border-b border-[#59625b] lg:-mx-9 lg:flex lg:w-[calc(100%+4.5rem)]">
                  <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0">
                    <img src="/img/visuals/noise-53.jpg" alt="" className="absolute inset-0 h-full w-full object-cover object-[50%_22%] grayscale contrast-[1.2] brightness-[.42]"/>
                    <div className="absolute inset-0 bg-[linear-gradient(90deg,#0d110e_0%,#0d110e_32%,rgba(13,17,14,.94)_47%,rgba(13,17,14,.64)_67%,rgba(13,17,14,.18)_100%)]"/>
                  </div>
                  <div className="relative z-10 flex items-center gap-7 px-9">
                    <h1 aria-label="03.27." className="kal-feature-display whitespace-nowrap text-[clamp(5.4rem,7.2vw,7.4rem)] font-extrabold leading-[.82] tracking-[-.065em] tabular-nums text-[#e8e5da]"><DateRoller digits="4851709320" className="kal-date-wheel-1"/><DateRoller digits="8019467523" className="kal-date-wheel-2"/>.<DateRoller digits="7934601852" className="kal-date-wheel-3"/><DateRoller digits="1458296037" className="kal-date-wheel-4"/>.</h1>
                    <div className="border-l border-[#59625b] pl-5 text-[12px] uppercase leading-[1.75] tracking-[.15em] text-[#c6cdc7]">SZOMBAT<br/>13. HÉT<br/>2027</div>
                    <div className="ml-1 h-[88px] border-l border-[#59625b]"/>
                    <div className="flex flex-col gap-1 pl-1 text-[13px] uppercase leading-[1.45] tracking-[.18em] text-[#e2e2d9]">
                      <span>A MAI KIADÁS</span>
                      <strong className="font-semibold">087. SZÁM</strong>
                    </div>
                  </div>
                </div>
                <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_360px] xl:gap-5">
                <div className="min-w-0">
                  <div className="lg:hidden">
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 border-b border-[#59625b] pb-3">
                      <h1 aria-label="03.27." className="kal-feature-display whitespace-nowrap text-[clamp(3.3rem,12.2vw,4.2rem)] font-extrabold leading-[.82] tracking-[-.065em] tabular-nums text-[#e8e5da]"><DateRoller digits="4851709320" className="kal-date-wheel-1"/><DateRoller digits="8019467523" className="kal-date-wheel-2"/>.<DateRoller digits="7934601852" className="kal-date-wheel-3"/><DateRoller digits="1458296037" className="kal-date-wheel-4"/>.</h1>
                      <div className="border-l border-[#59625b] pl-3 text-[10px] uppercase leading-[1.7] tracking-[.15em] text-[#c6cdc7]">SZOMBAT<br/>13. HÉT<br/>2027</div>
                    </div>
                    <div className="flex items-center justify-between gap-3 border-b border-[#39413b] py-2">
                      <span className="text-[8px] uppercase tracking-[.18em] text-[#d4d7ce]">A MAI KIADÁS / 087. SZÁM</span>
                      <span className="bg-[#d9f36b] px-3 py-1 font-serif text-[9px] font-bold leading-none tracking-[.08em] text-[#111512]">MA</span>
                    </div>
                  </div>
                  <article className="kal-featured kalendarium-featured-card group relative isolate -mx-4 mt-4 overflow-hidden bg-[#090c0a] sm:-mx-7 sm:mt-5 xl:-ml-9 xl:mr-0 xl:mt-0">
                    <video src="/videos/vmfi.mp4" autoPlay muted loop playsInline preload="metadata" poster={drops[0].image} aria-hidden="true" tabIndex={-1} className="block h-auto w-full object-cover object-[55%_42%] grayscale contrast-[1.06]"/>
                    <div className="kal-feature-local-shade pointer-events-none absolute inset-0"/>
                    <div className="absolute inset-0 flex flex-col justify-end px-4 pb-4 pt-10 sm:px-7 sm:pb-8 sm:pt-12 md:w-[66%] md:justify-center md:px-7 md:py-10 lg:w-[61%] lg:justify-end lg:px-9 lg:py-8">
                      <div className="text-[8px] font-semibold uppercase tracking-[.22em] text-[#d9f36b] sm:text-[10px] sm:tracking-[.24em]">NOVELLA / V.</div>
                      <h2 className="kal-feature-display mt-1.5 max-w-[310px] text-[clamp(1.65rem,7.1vw,2.05rem)] font-extrabold uppercase leading-[.9] tracking-[-.035em] text-[#f0eee5] sm:mt-3 sm:max-w-[610px] sm:text-[clamp(2.35rem,4.2vw,4.5rem)] sm:leading-[.91] lg:mt-3 lg:max-w-[520px] lg:text-[clamp(2.8rem,3.4vw,3.55rem)] lg:leading-[.9]">PORNÓZNI<br/>KEZDÜNK</h2>
                      <p className="mt-2 max-w-[340px] font-serif text-[11px] leading-[1.35] text-[#deded4] sm:mt-4 sm:max-w-[460px] sm:text-[15px] sm:leading-6 md:text-[17px] lg:mt-3 lg:max-w-[470px] lg:text-[16px] lg:leading-[1.55]">Egy történet azokról a dolgokról, amelyekről nem tudjuk, hogy megtörténtek-e velünk.</p>
                      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[#d7d6ca]/45 pt-3 sm:mt-6 sm:gap-x-7 sm:pt-4">
                        <button type="button" onClick={()=>openDrop("0327")} className="inline-flex items-center gap-3 text-[15px] font-bold uppercase tracking-[.1em] text-[#f0eee5] transition hover:text-[#d9f36b] lg:bg-[#d9f36b] lg:px-4 lg:py-3 lg:text-[#111512] lg:hover:bg-[#e8fa9a] lg:hover:text-[#111512]">ELOLVASOM <ArrowRight size={20}/></button>
                        <span className="text-[10px] uppercase tracking-[.18em] text-[#e0e1d8]">≈ 8 PERC OLVASÁS</span>
                        <button type="button" aria-label="Kiemelt történet mentése" onClick={()=>toggleSave("0327")} className="text-[#e7e9e0] transition hover:text-[#d9f36b]"><Bookmark size={21} strokeWidth={1.5} fill={saved.includes("0327")?"currentColor":"none"}/></button>
                      </div>
                    </div>
                  </article>
                  <section className="mt-3 sm:mt-8 lg:mt-6">
                    <div className="mb-2 flex items-center gap-3 sm:mb-4 sm:gap-4">
                      <h2 className="shrink-0 font-serif text-[12px] font-semibold tracking-[.1em] text-[#eeeae0] sm:text-[16px]">MA AKTUÁLIS</h2>
                      <div className="h-px flex-1 bg-[#59625b]"/>
                      <span className="hidden text-[9px] tracking-[.16em] text-[#8e978d] sm:inline">04 ANYAG</span>
                    </div>
                    <div className="grid grid-cols-1 gap-0 sm:grid-cols-2 sm:gap-x-5 xl:grid-cols-4 xl:gap-x-0">
                      {drops.slice(1).map((drop,index)=><article key={drop.id} className={"group border-b border-[#39413b] py-2.5 sm:px-2 sm:py-4 xl:border-b-0 xl:border-r xl:px-3 xl:py-2 xl:first:pl-0 xl:last:border-r-0 " + (index===3?"hidden sm:block":"")}>
                        <button type="button" onClick={()=>openDrop(drop.id)} className="grid w-full grid-cols-[96px_minmax(0,1fr)_24px] items-center gap-3 text-left sm:block">
                          <div className="relative overflow-hidden bg-[#1a201b]">
                            <img src={drop.image} alt="" className="aspect-[16/9] w-full object-cover grayscale transition duration-500 group-hover:scale-[1.035] group-hover:grayscale-0 sm:aspect-[16/10]"/>
                            <span className="absolute bottom-1 left-1 hidden bg-[#0b0e0c]/90 px-2 py-1 text-[9px] uppercase tracking-[.16em] text-[#d9f36b] sm:block">{index===0?"ALKOTÓPORTRÉ":index===1?"NÉZD MEG":index===2?"HALLGATNIVALÓ":"KÉP / VIZUÁL"}</span>
                          </div>
                          <div className="min-w-0 sm:mt-3">
                            <span className="block text-[8px] font-semibold uppercase tracking-[.17em] text-[#d9f36b] sm:mb-1 sm:text-[9px] sm:tracking-[.18em]">{index===0?"ALKOTÓPORTRÉ":index===1?"NÉZD MEG":index===2?"HALLGATNIVALÓ":"KÉP / VIZUÁL"}</span>
                            <h3 className="mt-0.5 font-serif text-[16px] font-semibold leading-[1.05] text-[#eeeae0] transition group-hover:text-[#d9f36b] sm:hidden">{index===0?"Analóg Angelika":index===1?"Budapest Skizo":drop.title}</h3>
                            <h3 className="hidden font-serif text-[19px] font-semibold leading-[1.08] text-[#eeeae0] transition group-hover:text-[#d9f36b] sm:block sm:text-[20px]">{drop.title}</h3>
                            <p className="mt-1 line-clamp-2 text-[11px] leading-[1.25] text-[#9ba39c] sm:hidden">{drop.summary}</p>
                            <p className="mt-1.5 hidden line-clamp-2 text-[11px] leading-[1.35] text-[#9ba39c] sm:mt-2 sm:block sm:text-[12px]">{drop.summary}</p>
                            {drop.format&&<p className="mt-1 hidden text-[10px] leading-4 text-[#929b91] sm:block">{drop.format}</p>}
                            <span className="mt-3 hidden items-center gap-2 text-[10px] uppercase tracking-[.15em] text-[#c8cec5] sm:inline-flex">{index===2?"LEJÁTSZÁS":"MEGNYITÁS"} {index===2?<Play size={13}/>:<ArrowRight size={14}/>}</span>
                          </div>
                          <span className="flex items-center justify-end text-[#eeeae0] sm:hidden">{index===2?<span className="grid h-7 w-7 place-items-center rounded-full border border-[#eeeae0]"><Play size={13} fill="currentColor"/></span>:<ArrowRight size={20} strokeWidth={1.6}/>}</span>
                        </button>
                      </article>)}
                    </div>
                  </section>

                  <section className="kal-mobile-day mt-3 sm:hidden">
                    <div className="kal-mobile-paper px-4 pb-2 pt-3">
                      <div className="flex items-center justify-between border-b border-[#aaa79d] pb-2">
                        <h2 className="font-serif text-[15px] font-bold tracking-[.08em] text-[#151813]">A TE NAPOD</h2>
                        <button type="button" aria-label="Naptár megnyitása" onClick={()=>setTab("calendar")} className="grid h-7 w-7 place-items-center text-[#151813]"><CalendarDays size={19}/></button>
                      </div>
                      <div className="divide-y divide-[#c5c0b4]">
                        {events.slice(0,2).map(event=><label key={event.id} className="grid min-h-[31px] grid-cols-[52px_minmax(0,1fr)_18px] items-center gap-2 border-b border-[#c5c0b4]/70 py-1.5 font-serif text-[13px] text-[#151813] last:border-b-0">
                          <strong className="tabular-nums">{event.time}</strong><span className={event.done?"text-[#777a71] line-through":"text-[#242921]"}>{event.title}</span>
                          <input type="checkbox" checked={event.done} onChange={()=>toggleEvent(event.id)} aria-label={event.title+" teljesítve"} className="h-[13px] w-[13px] appearance-none border border-[#242921] bg-transparent checked:border-[#242921] checked:bg-[#242921]"/>
                        </label>)}
                      </div>
                      <button type="button" onClick={()=>setModal("event")} className="mt-1 flex min-h-9 items-center gap-2 border-t border-[#aaa79d] pt-2 font-serif text-[13px] text-[#41483d] transition hover:text-black"><Plus size={17}/> Új esemény / feladat</button>
                    </div>
                  </section>

                  <section className="hidden mt-8 border-t border-[#39413b] pt-6 sm:block">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div><div className={cx.eyebrow}>A KÖVETKEZŐ NAPOK</div><h2 className="mt-2 font-serif text-2xl text-[#eeeae0]">Ami közeledik</h2></div>
                      <button onClick={()=>setTab("calendar")} className="inline-flex items-center gap-2 text-[10px] uppercase tracking-[.16em] text-[#d9f36b]">Teljes naptár <ArrowRight size={14}/></button>
                    </div>
                    <div className="mt-4 grid gap-2 sm:grid-cols-2">
                      {[{date:"03.28.",title:"Kikötő Fesztivál – Warmup",place:"Budapest / Dürer Kert"},{date:"03.30.",title:"Test–Tér–Techno",place:"Kiállítás / Trafó"}].map(item=><button key={item.date} onClick={()=>setTab("calendar")} className="flex items-center gap-4 border-b border-[#39413b] py-3 text-left transition hover:bg-white/[.03]"><span className="font-serif text-[19px] text-[#d9f36b]">{item.date}</span><span className="min-w-0 flex-1"><strong className="block text-sm font-medium">{item.title}</strong><small className="mt-1 block text-[10px] text-[#9ba39c]">{item.place}</small></span><ArrowRight size={16}/></button>)}
                    </div>
                  </section>
                </div>

                <aside className="hidden space-y-6 xl:block xl:pt-6">
                  <section className="kal-desktop-paper px-5 pb-4 pt-4 text-[#151813]">
                    <div className="flex items-center justify-between border-b border-[#aaa79d] pb-3">
                      <h2 className="font-serif text-[18px] font-bold tracking-wide">A TE NAPOD</h2>
                      <button type="button" aria-label="Naptár megnyitása" onClick={()=>setTab("calendar")} className="p-1"><CalendarDays size={21}/></button>
                    </div>
                    <div className="divide-y divide-[#c5c0b4]">
                      {events.map(event=><label key={event.id} className="grid cursor-pointer grid-cols-[68px_minmax(0,1fr)_20px] items-center gap-2 py-3 font-serif text-[14px]">
                        <strong className="tabular-nums">{event.time}</strong>
                        <span className={event.done?"text-[#777a71] line-through":"text-[#242921]"}>{event.title}</span>
                        <input type="checkbox" checked={event.done} onChange={()=>toggleEvent(event.id)} aria-label={event.title+" teljesítve"} className="h-[16px] w-[16px] cursor-pointer accent-[#242921]"/>
                      </label>)}
                    </div>
                    <button type="button" onClick={()=>setModal("event")} className="mt-1 flex items-center gap-2 border-t border-[#aaa79d] pt-3 font-serif text-[13px] text-[#41483d] transition hover:text-black"><Plus size={17}/> Új esemény / feladat</button>
                  </section>

                  <section>
                    <div className="mb-2 flex items-center justify-between gap-3">
                      <h2 className="shrink-0 font-serif text-[15px] font-semibold tracking-[.08em]">A HÉT KIEMELT ESEMÉNYEI</h2>
                      <span className="h-px flex-1 bg-[#59625b]"/>
                    </div>
                    <div className="divide-y divide-[#39413b]">
                      {[{date:"03.28.",title:"Kikötő Fesztivál – Warmup",place:"Budapest / Dürer Kert",image:"https://images.unsplash.com/photo-1470225620780-dba8ba36b745?auto=format&fit=crop&w=240&q=80"},{date:"03.30.",title:"Test–Tér–Techno",place:"Kiállítás / Trafó",image:drops[1].image},{date:"04.02.",title:"V. felolvasóest",place:"Pécs / Nappali",image:drops[0].image}].map(event=><button key={event.date} onClick={()=>setTab("calendar")} className="grid w-full grid-cols-[96px_minmax(0,1fr)_18px] items-center gap-3 py-2.5 text-left transition hover:bg-white/[.03]">
                        <img src={event.image} alt="" className="aspect-[16/10] w-full object-cover grayscale"/>
                        <span className="min-w-0">
                          <strong className="block text-[11px] font-semibold text-[#d9f36b]">{event.date}</strong>
                          <strong className="mt-0.5 block text-[13px] font-semibold leading-[1.25]">{event.title}</strong>
                          <small className="mt-1 block text-[11px] text-[#9ba39c]">{event.place}</small>
                        </span>
                        <Bookmark size={18} strokeWidth={1.4}/>
                      </button>)}
                    </div>
                  </section>

                  <button type="button" onClick={()=>setTab("submit")} className="kal-desktop-paper w-full p-5 text-left text-[#151813] transition hover:brightness-95">
                    <span className="flex items-center justify-between font-serif text-[18px] font-bold">KÜLDJ BE VALAMIT! <ArrowRight size={21}/></span>
                    <span className="mt-2 block font-serif text-[14px] italic leading-5">Írás, fotó, zene, videó, rajz, esemény…</span>
                    <span className="mt-1 block text-[11px]">Légy te is a Kalendárium része.</span>
                  </button>
                </aside>
              </div>
              </>
            )}

            {tab === "calendar" && (
              <div className="space-y-7">
                <div className="flex flex-wrap items-end justify-between gap-4"><h1 className={`${cx.title} text-5xl sm:text-7xl`}>NAPTÁR</h1><div className="flex border border-[#59625b]"><button onClick={()=>setCalendarView("week")} className={`px-5 py-2 text-xs ${calendarView==="week"?"bg-[#e8eae6] text-[#111512]":"text-[#c3cbc4]"}`}>Hét</button><button onClick={()=>setCalendarView("month")} className={`px-5 py-2 text-xs ${calendarView==="month"?"bg-[#e8eae6] text-[#111512]":"text-[#c3cbc4]"}`}>Hónap</button></div></div>
                {calendarView==="week" ? <div className="space-y-3"><div className="flex items-center justify-between border-b border-[#39413b] pb-4"><IconButton label="Előző hét"><ChevronLeft/></IconButton><div className="text-sm font-semibold">13. HÉT / 2027</div><IconButton label="Következő hét"><ChevronRight/></IconButton></div>{[22,23,24,25,26,27,28].map((day,i)=><button key={day} onClick={()=>setSelectedDay(day)} className={`grid w-full grid-cols-[52px_1fr_auto] items-center border-b border-[#39413b] px-3 py-3 text-left ${selectedDay===day?"bg-[#e8eae6] text-[#111512]":"hover:bg-white/5"}`}><span className="text-xs">{weekdays[i]}</span><span className="text-sm">03.{String(day).padStart(2,"0")}.</span><span className="text-xs">{day===27?"2 ESEMÉNY":"·"}</span></button>)}<button onClick={()=>setModal("event")} className={cx.button}><Plus size={14}/> Új esemény</button></div> : <div><div className="mb-5 flex items-center justify-between"><span className="text-sm font-semibold">2027. MÁRCIUS</span><div className="flex"><IconButton label="Előző hónap"><ChevronLeft/></IconButton><IconButton label="Következő hónap"><ChevronRight/></IconButton></div></div><div className="grid grid-cols-7 gap-1">{weekdays.map(day=><div key={day} className="py-2 text-center text-[10px] text-[#9ba39c]">{day}</div>)}{monthGrid.map((day,i)=><button key={i} disabled={!day} onClick={()=>day&&setSelectedDay(day)} className={`aspect-square border border-[#303831] text-xs ${day===selectedDay?"bg-[#e8eae6] text-[#111512]":"text-[#d5dbd5] hover:bg-white/10"} ${!day?"border-transparent":""}`}>{day??""}</button>)}</div><div className="mt-7 border-t border-[#39413b] pt-5"><div className={cx.eyebrow}>KIVÁLASZTOTT NAP</div><h2 className="mt-2 text-xl font-bold">MÁRCIUS {selectedDay}.</h2><div className="mt-4 space-y-3 text-sm">{selectedDay===27?events.map(event=><div key={event.id} className="flex gap-5"><strong>{event.time}</strong>{event.title}</div>):<p className="text-[#879087]">Nincs rögzített esemény.</p>}</div></div></div>}
              </div>
            )}

            {(tab === "discover" || tab === "archive") && (
              <div className="space-y-6"><div className="flex items-end justify-between gap-4"><h1 className={`${cx.title} text-5xl sm:text-7xl`}>{tab === "archive" ? "ARCHÍVUM" : "FELFEDEZÉS"}</h1><span className={cx.eyebrow}>2027 / 365</span></div><div className="flex flex-wrap gap-1 border-b border-[#39413b] pb-3">{["Összes","Mentettek","Alkotók"].map(item=><button key={item} onClick={()=>setFilter(item)} className={`px-4 py-2 text-xs ${filter===item?"bg-[#e8eae6] text-[#111512]":"border border-[#59625b] text-[#c3cbc4]"}`}>{item}</button>)}</div><div className="space-y-1">{drops.filter(drop=>filter!=="Mentettek"||saved.includes(drop.id)).map(drop=><div key={drop.id} className="grid grid-cols-[104px_1fr_auto] gap-3 border-b border-[#39413b] py-4 sm:grid-cols-[150px_1fr_auto]"><button onClick={()=>openDrop(drop.id)} className="overflow-hidden"><img src={drop.image} alt="" className="aspect-square w-full object-cover grayscale"/></button><button onClick={()=>openDrop(drop.id)} className="text-left"><div className={cx.eyebrow}>{drop.date} / {drop.creator}</div><div className="mt-2 text-base font-extrabold leading-tight">{drop.title}</div><div className="mt-2 text-xs text-[#9ba39c]">{drop.format}</div></button><IconButton label="Mentés" onClick={()=>toggleSave(drop.id)}><Bookmark size={18} fill={saved.includes(drop.id)?"currentColor":"none"}/></IconButton></div>)}</div></div>
            )}

            {tab === "creators" && (
              <div className="space-y-7">
                <div className="border-b border-[#39413b] pb-5"><div className={cx.eyebrow}>NÉVMUTATÓ / ALKOTÓI ADATBÁZIS</div><h1 className={cx.title + " mt-3 text-5xl sm:text-7xl"}>ALKOTÓK</h1><p className="mt-4 max-w-2xl font-serif text-[16px] leading-7 text-[#b9c0b7]">Írók, fotósok, zenészek, képzőművészek és más alkotók. Egy helyen, kereshetően.</p></div>
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                  {[{name:"Róka Lilla",field:"FOTÓ / VIZUÁL",city:"Budapest",image:drops[1].image,id:"0326"},{name:"V.",field:"ÍRÁS / SZERKESZTÉS",city:"Budapest",image:drops[0].image,id:"0327"},{name:"Unknown Transmission",field:"ZENE / HANG",city:"Budapest",image:drops[3].image,id:"0324"},{name:"N. K.",field:"FOTÓ / KÉPZŐMŰVÉSZET",city:"Pécs",image:drops[4].image,id:"0323"}].map(person=><button key={person.name} onClick={()=>openDrop(person.id)} className="group border-b border-[#39413b] pb-4 text-left">
                    <img src={person.image} alt="" className="aspect-[5/4] w-full object-cover grayscale transition duration-500 group-hover:grayscale-0"/>
                    <div className="mt-3 text-[9px] uppercase tracking-[.2em] text-[#d9f36b]">{person.field}</div><div className="mt-1 font-serif text-2xl text-[#eeeae0] group-hover:text-[#d9f36b]">{person.name}</div><div className="mt-1 text-[11px] text-[#929c91]">{person.city}</div>
                  </button>)}
                </div>
              </div>
            )}

            {tab === "submit" && (
              <div className="max-w-3xl space-y-7">
                <div className="border-b border-[#39413b] pb-6"><div className={cx.eyebrow}>KÖZÖSSÉGI KÜLDEMÉNY</div><h1 className={cx.title + " mt-3 text-5xl sm:text-7xl"}>KÜLDJ BE<br/>VALAMIT!</h1><p className="mt-5 max-w-xl font-serif text-lg leading-7 text-[#c4c9be]">Van egy történeted, képed, filmed, zenéd vagy egy esemény, amit másoknak is látniuk kellene? Mutasd meg a szerkesztőségnek.</p></div>
                <div className="border border-dashed border-[#667061] bg-white/[.025] p-7 sm:p-10">
                  <div className="mx-auto max-w-md text-center"><div className="mx-auto grid h-14 w-14 place-items-center border border-[#59625b] text-[#d9f36b]"><Send size={23}/></div><h2 className="mt-5 font-serif text-2xl">A te anyagod is helyet kaphat.</h2><p className="mt-3 text-sm leading-6 text-[#9ba39c]">A beküldések szerkesztőségi ellenőrzés után, egy kiválasztott napon jelennek meg. A publikálás nem automatikus.</p><button onClick={()=>setTab("admin")} className={cx.button + " mt-6"}>Beküldési folyamat megtekintése <ArrowRight size={15}/></button></div>
                </div>
              </div>
            )}

            {tab === "market" && (
              <div className="space-y-7">
                <div className="border-b border-[#39413b] pb-5"><div className={cx.eyebrow}>KÜLÖNKIADVÁNYOK / TÁRGYAK</div><h1 className={cx.title + " mt-3 text-5xl sm:text-7xl"}>PIAC</h1><p className="mt-4 max-w-xl font-serif text-[16px] leading-7 text-[#b9c0b7]">Független kiadványok, printek, zinek és olyan tárgyak, amelyeknek történetük van.</p></div>
                <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
                  {[{title:"Évkönyv 2027",type:"NYOMTATOTT KIADVÁNY",image:drops[4].image},{title:"Alkotói printek",type:"LIMITÁLT SOROZAT",image:drops[1].image},{title:"Független zinek",type:"KIS PÉLDÁNYSZÁM",image:drops[3].image}].map(item=><div key={item.title} className="border-b border-[#39413b] pb-4"><img src={item.image} alt="" className="aspect-[4/3] w-full object-cover grayscale"/><div className="mt-3 text-[9px] tracking-[.2em] text-[#d9f36b]">{item.type}</div><h2 className="mt-2 font-serif text-2xl">{item.title}</h2><p className="mt-1 text-xs text-[#9ba39c]">Hamarosan</p></div>)}
                </div>
              </div>
            )}

            {tab === "profile" && (
              <div className="space-y-6"><h1 className={`${cx.title} text-5xl sm:text-7xl`}>PROFIL</h1><div className="aspect-[16/4] overflow-hidden"><img src="https://images.unsplash.com/photo-1518837695005-2083093ee35b?auto=format&fit=crop&w=1200&q=80" alt="" className="h-full w-full object-cover grayscale"/></div>{["Saját adatok","Naptárszinkronizáció","Értesítések","Mentett küldemények","Adatok exportálása"].map((item,i)=><button key={item} onClick={()=>i===3?setTab("archive"):setModal("settings")} className="flex w-full items-center justify-between border-b border-[#39413b] py-4 text-left text-sm"><span>{item}</span><ChevronRight size={17}/></button>)}</div>
            )}

            {tab === "admin" && (
              <div className="space-y-6">
                <div className="flex flex-wrap items-end justify-between gap-4"><div><div className={cx.eyebrow}>2027 / SZERKESZTŐSÉG</div><h1 className={`${cx.title} mt-2 text-5xl sm:text-7xl`}>NAPI TARTALOM</h1><p className="mt-3 max-w-xl text-sm leading-6 text-[#9ba39c]">A szerkesztők előkészítik és jóváhagyásra küldik az anyagokat. Időzíteni és publikálni kizárólag a tulajdonos tud.</p></div><div className="flex flex-wrap gap-2"><label className="flex items-center gap-2 border border-[#59625b] px-3 text-[10px] uppercase tracking-wider text-[#9ba39c]">Demó szerepkör<select aria-label="Demó szerepkör" value={actingRole} onChange={e=>{const nextRole=e.target.value as "Tulajdonos"|"Szerkesztő";setActingRole(nextRole);if(nextRole==="Szerkesztő"&&(adminStatus==="Publikálva"||adminStatus==="Időzítve"))setAdminStatus("Vázlat")}} className="max-w-[130px] bg-transparent py-2 text-xs text-[#e8eae6] outline-none"><option className="bg-[#111512]">Tulajdonos</option><option className="bg-[#111512]">Szerkesztő</option></select></label><button onClick={()=>setAdminPanel("team")} className={cx.button}><UserRound size={15}/> Csapat</button><button onClick={()=>{setAdminStatus("Vázlat");setAdminPanel("editor")}} className={cx.button}><Plus size={15}/> Új küldemény</button></div></div>
                <div className="flex gap-2 border-b border-[#39413b] pb-3">{["overview","editor","team"].map(panel=><button key={panel} onClick={()=>setAdminPanel(panel as typeof adminPanel)} className={`px-3 py-2 text-xs uppercase ${adminPanel===panel?"bg-[#e8eae6] text-[#111512]":"text-[#9ba39c]"}`}>{panel==="overview"?"Naptár":panel==="editor"?"Szerkesztő":"Csapat"}</button>)}</div>
                {adminPanel==="overview"?<div className="space-y-8">
                  {actingRole==="Tulajdonos"?<section className="border border-[#59625b] p-4 sm:p-5"><div className="flex items-center justify-between gap-3"><div><div className={cx.eyebrow}>TULAJDONOSI JÓVÁHAGYÁS</div><h2 className="mt-2 text-xl font-bold">Jóváhagyásra vár</h2></div><span className="border border-[#59625b] px-2 py-1 text-xs tabular-nums">{pendingSubmissions.length}</span></div>{pendingSubmissions.length===0?<p className="mt-4 text-sm text-[#879087]">Nincs várakozó beküldés.</p>:<div className="mt-3 divide-y divide-[#39413b]">{pendingSubmissions.map(item=><div key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-4"><div className="min-w-0"><div className={cx.eyebrow}>{item.date} / {item.author}</div><div className="mt-1 text-sm font-bold">{item.title}</div><div className="mt-1 text-xs text-[#9ba39c]">{item.format}</div></div><button onClick={()=>{setActiveSubmissionId(item.id);setAdminTitle(item.title);setAdminDate(item.date);setAdminType(item.format);setAdminMessage(item.notification);setEditor(item.author);setAdminStatus("Beküldve jóváhagyásra");setAdminPanel("editor")}} className={cx.button}>Átnézem <ArrowRight size={14}/></button></div>)}</div>}</section>:<section className="border border-[#39413b] p-4"><div className={cx.eyebrow}>BEKÜLDÉSEIM</div><p className="mt-2 text-sm leading-6 text-[#9ba39c]">A beküldött anyagokat a tulajdonos ellenőrzi. Publikálás után a küldemény megjelenik a 2027-es naptárban.</p></section>}
                  <section><div className={cx.eyebrow}>MÁR PUBLIKÁLT KÜLDEMÉNYEK</div><div className="mt-2 space-y-2">{drops.map(drop=><button key={drop.id} onClick={()=>{setActiveSubmissionId(null);setAdminTitle(drop.title);setAdminDate("2027-03-"+drop.id.slice(2));setAdminPanel("editor")}} className="grid w-full grid-cols-[100px_1fr_auto] items-center gap-3 border-b border-[#39413b] py-4 text-left"><span className={cx.eyebrow}>{drop.date}</span><span className="text-sm font-bold">{drop.title}</span><span className="text-xs text-[#9ba39c]">Publikálva</span></button>)}</div></section>
                </div>:null}
                {adminPanel==="editor"?<div className="max-w-2xl space-y-5 border border-[#39413b] p-5">
                  <div className="flex justify-between"><h2 className="text-xl font-bold">Küldemény szerkesztése</h2><IconButton label="Bezárás" onClick={()=>setAdminPanel("overview")}><X size={18}/></IconButton></div>
                  <label className="block text-xs text-[#9ba39c]">Cím<input value={adminTitle} onChange={e=>setAdminTitle(e.target.value)} className="mt-2 w-full border-b border-[#59625b] bg-transparent py-3 text-base text-white outline-none"/></label>
                  <label className="block text-xs text-[#9ba39c]">Megjelenés dátuma<input type="date" value={adminDate} onChange={e=>setAdminDate(e.target.value)} className="mt-2 w-full border-b border-[#59625b] bg-transparent py-3 text-base text-white"/></label>
                  <label className="block text-xs text-[#9ba39c]">Tartalomtípus<select value={adminType} onChange={e=>setAdminType(e.target.value)} className="mt-2 w-full border-b border-[#59625b] bg-transparent py-3 text-base"><option>Több formátum</option><option>Szöveg</option><option>Zene</option><option>Fotógaléria</option><option>Videó</option></select></label>
                  <label className="block text-xs text-[#9ba39c]">Értesítés szövege<textarea value={adminMessage} onChange={e=>setAdminMessage(e.target.value)} className="mt-2 min-h-24 w-full border border-[#59625b] bg-transparent p-3 text-sm"/></label>
                  <div><label className="block text-xs text-[#9ba39c]">Állapot<select value={adminStatus} onChange={e=>setAdminStatus(e.target.value)} className="mt-2 w-full border-b border-[#59625b] bg-transparent py-3 text-base"><option>Vázlat</option>{actingRole==="Tulajdonos"?<><option>Időzítve</option><option>Publikálva</option><option>Javítás szükséges</option></>:<><option>Beküldve jóváhagyásra</option></>}</select></label><p className="mt-2 text-xs leading-5 text-[#768078]">{actingRole==="Tulajdonos"?"Tulajdonosként jóváhagyhatod, időzítheted vagy publikálhatod a küldeményt.":"Szerkesztőként vázlatot menthetsz vagy jóváhagyásra küldheted az anyagot. A publikálás nem elérhető."}</p></div>
                  <label className="block text-xs text-[#9ba39c]">Felelős szerkesztő<select value={editor} onChange={e=>setEditor(e.target.value)} className="mt-2 w-full border-b border-[#59625b] bg-transparent py-3 text-base"><option>V.</option><option>Bálint Dorottya</option><option>N. K.</option></select></label>
                  <div className="flex flex-wrap gap-2"><button onClick={()=>{setAdminStatus("Vázlat");setActiveSubmissionId(null);setAdminToast("A vázlat demóként elmentve.");setAdminPanel("overview")}} className={cx.button}>Vázlat mentése</button>{actingRole==="Tulajdonos"?<button onClick={()=>{setAdminStatus("Publikálva");if(activeSubmissionId)setPendingSubmissions(current=>current.filter(item=>item.id!==activeSubmissionId));setActiveSubmissionId(null);setAdminToast("A küldemény publikálva. A jóváhagyási sorból kikerült.");setAdminPanel("overview")}} className={cx.button}>Publikálás</button>:<button onClick={()=>{const submissionId="submission-"+Date.now();setPendingSubmissions(current=>[...current,{id:submissionId,title:adminTitle,author:editor,date:adminDate,format:adminType,notification:adminMessage}]);setAdminStatus("Beküldve jóváhagyásra");setActiveSubmissionId(null);setAdminToast("Az anyag bekerült a tulajdonos jóváhagyási sorába.");setAdminPanel("overview")}} className={cx.button}>Beküldés jóváhagyásra</button>}<button onClick={()=>setAdminToast("Előnézet: "+adminTitle)} className={cx.button}>Előnézet</button></div>{adminToast&&<p aria-live="polite" className="text-xs text-[#c5ccc6]">{adminToast}</p>}
                </div>:null}
                {adminPanel==="team"?<div className="max-w-3xl space-y-5">
                  <div><div className={cx.eyebrow}>SZERKESZTŐSÉGI HOZZÁFÉRÉSEK</div><h2 className="mt-2 text-2xl font-bold">Csapat és jogosultságok</h2><p className="mt-2 max-w-xl text-sm leading-6 text-[#9ba39c]">A tulajdonos kezeli a csapatot, hagyja jóvá a beküldött anyagokat, időzíti és publikálja a küldeményeket. A szerkesztők tartalmat készíthetnek, saját anyagot küldhetnek be, illetve javítást végezhetnek. Publikálási joguk nincs.</p></div>
                  <div className="overflow-x-auto border border-[#39413b]"><table className="w-full min-w-[520px] text-left text-sm"><thead className="bg-white/5 text-[10px] uppercase tracking-wider text-[#9ba39c]"><tr><th className="p-3">Tag</th><th className="p-3">Szerepkör</th><th className="p-3">Állapot</th></tr></thead><tbody>{members.map(member=><tr key={member.email} className="border-t border-[#39413b]"><td className="p-3"><div>{member.name}</div><div className="text-xs text-[#879087]">{member.email}</div></td><td className="p-3">{member.role}</td><td className="p-3 text-xs text-[#9ba39c]">{member.status}</td></tr>)}</tbody></table></div>
                  <div className="border border-[#39413b] p-4"><div className={cx.eyebrow}>ÚJ MEGHÍVÁS</div><div className="mt-3 grid gap-3 sm:grid-cols-[1fr_180px_auto]"><input value={newMember} onChange={e=>setNewMember(e.target.value)} placeholder="Név vagy e-mail-cím" className="min-w-0 border-b border-[#59625b] bg-transparent px-0 py-3 text-sm outline-none"/><select value={role} onChange={e=>setRole(e.target.value)} className="border-b border-[#59625b] bg-[#111512] py-3 text-sm"><option>Szerkesztő</option><option>Olvasó</option></select><button onClick={inviteMember} className={cx.button}>Meghívás</button></div><p className="mt-3 text-xs leading-5 text-[#768078]">Demó: a meghívottak csak helyi prototípus-adatként jelennek meg. Éles hozzáféréshez hitelesítés, meghívási folyamat és adatbázis-szintű jogosultságkezelés szükséges. A szerkesztő nem publikálhat; a publikálási jog kizárólag a tulajdonosé.</p></div>
                </div>:null}
              </div>
            )}
          </section>
        </div>

        <nav className="fixed bottom-0 left-0 right-0 z-40 border-t border-[#39413b] bg-[#090c0a]/98 px-2 pb-[max(env(safe-area-inset-bottom),10px)] backdrop-blur lg:hidden">
          <div className="mx-auto grid min-h-[76px] max-w-lg grid-cols-4">
            {navItems.filter(item=>["today","calendar","discover","profile"].includes(item.id)).map(item=><button key={item.id} onClick={()=>setTab(item.id)} className={"relative flex flex-col items-center justify-center gap-1.5 pb-2 pt-3 text-[10px] tracking-[.08em] " + (tab===item.id?"text-[#eeeae0]":"text-[#899289]")}>
              <span className="scale-[1.12]">{item.id==="today"?<span className="block h-[14px] w-[14px] bg-current"/>:item.icon}</span>
              <span>{item.label}</span>
              {tab===item.id&&<span className="absolute bottom-0 h-[3px] w-11 bg-[#d9f36b]"/>}
            </button>)}
          </div>
        </nav>

        {activeDrop&&<div className="fixed inset-0 z-50 overflow-y-auto bg-[#111512]">
          {dropLoading?(
            <div className="flex min-h-screen flex-col items-center justify-center px-8">
              <Loader2 size={26} className="animate-spin text-[#dce2dc]"/>
              <div className="mt-5 font-mono text-[10px] uppercase tracking-[.24em] text-[#b7beb8]">A küldemény feltárása</div>
              <div className="mt-5 h-px w-40 overflow-hidden bg-[#39413b]"><div className="kalendarium-loader-line h-full w-full bg-[#dce2dc]"/></div>
            </div>
          ):(
            <div key={activeDrop} className="kalendarium-unfold mx-auto min-h-screen max-w-3xl px-5 pb-12 pt-4 sm:px-8">
              <div className="flex items-center justify-between"><IconButton label="Vissza" onClick={()=>setActiveDrop(null)}><ArrowLeft/></IconButton><div className="flex gap-1"><IconButton label="Mentés" onClick={()=>toggleSave(selectedDrop.id)}><Bookmark fill={saved.includes(selectedDrop.id)?"currentColor":"none"}/></IconButton><IconButton label="Továbbiak"><MoreHorizontal/></IconButton></div></div>
              <img src={selectedDrop.image} alt="" className="mt-5 max-h-[48vh] w-full object-cover grayscale" style={selectedDrop.id === "0327" ? { transform: "scaleX(-1)" } : undefined}/>
              <div className={`${cx.eyebrow} mt-5`}>{selectedDrop.date} / MAI KÜLDEMÉNY</div>
              <h1 className={`${cx.title} mt-3 text-4xl sm:text-6xl`}>{selectedDrop.title}</h1>
              <p className="mt-3 text-sm text-[#aeb7af]">{selectedDrop.summary}</p>
              <p className="mt-5 text-xs uppercase tracking-wider text-[#aeb7af]">{selectedDrop.creator} · {selectedDrop.format}</p>
              <div className="mt-8 space-y-4 border-t border-[#39413b] pt-5"><button onClick={()=>setPlaying(!playing)} className="flex w-full items-center gap-3 border border-[#59625b] p-4 text-left"><span className="grid h-10 w-10 place-items-center bg-[#e8eae6] text-[#111512]">{playing?<Pause size={18}/>:<Play size={18}/>}</span><span className="flex-1"><strong className="block text-sm">Unknown Transmission</strong><small className="text-xs text-[#9ba39c]">Hanganyag · 04:32</small></span><span className="text-xs">{playing?"LEJÁTSZÁS":"LEJÁTSZÁS INDÍTÁSA"}</span></button><div className="grid grid-cols-3 gap-2"><div className="border border-[#39413b] p-3"><FileText size={17}/><p className="mt-2 text-xs">Szöveg</p></div><div className="border border-[#39413b] p-3"><ImageIcon size={17}/><p className="mt-2 text-xs">12 kép</p></div><div className="border border-[#39413b] p-3"><Video size={17}/><p className="mt-2 text-xs">Videó</p></div></div></div>
            </div>
          )}
        </div>}

        <style>{`
          @import url("https://fonts.googleapis.com/css2?family=Libre+Baskerville:wght@400;700&family=Roboto+Condensed:wght@700;800&display=swap");
          .kalendarium-demo-shell {
            --font-serif: "Libre Baskerville", Georgia, serif;
            --font-sans: "Roboto Condensed", Arial, sans-serif;
            font-family: var(--font-serif);
            letter-spacing: .005em;
          }
          .kalendarium-demo-shell .kal-feature-display {
            font-family: "Roboto Condensed", Arial, sans-serif;
            font-stretch: normal;
            font-weight: 800;
            font-synthesis: none;
            letter-spacing: -.055em;
          }
          .kalendarium-demo-shell .font-serif { font-family: var(--font-serif); }
          .kalendarium-demo-shell .font-sans { font-family: var(--font-sans); }
          .kalendarium-demo-shell button { -webkit-tap-highlight-color: transparent; }
          .kal-date-wheel { display: inline-block; height: .82em; overflow: hidden; vertical-align: top; }
          .kal-date-wheel > span { display: block; animation: kal-date-reel 1750ms cubic-bezier(.12,.76,.16,1) both; }
          .kal-date-wheel > span > span { display: block; height: .82em; line-height: .82em; }
          .kal-date-wheel-1 > span { animation-delay: 0ms; }
          .kal-date-wheel-2 > span { animation-delay: 100ms; }
          .kal-date-wheel-3 > span { animation-delay: 200ms; }
          .kal-date-wheel-4 > span { animation-delay: 300ms; }
          @keyframes kal-date-reel {
            0% { transform: translateY(0); }
            72% { transform: translateY(-5.74em); }
            84% { transform: translateY(-7.55em); }
            92% { transform: translateY(-7.18em); }
            100% { transform: translateY(-7.38em); }
          }
          .kal-desktop-paper {
            color: #151813;
            background-color: #e7e2d6;
            background-image:
              radial-gradient(rgba(65, 53, 34, .12) .45px, transparent .65px),
              linear-gradient(180deg, rgba(255,255,255,.2), rgba(90,75,48,.04));
            background-size: 4px 4px, 100% 100%;
            clip-path: polygon(.4% 1%, 5% .35%, 12% .8%, 20% .25%, 29% .75%, 38% .3%, 47% .8%, 56% .3%, 65% .75%, 74% .25%, 83% .8%, 92% .3%, 99.6% 1%, 99.2% 99%, 91% 99.5%, 82% 99%, 73% 99.6%, 64% 99%, 55% 99.5%, 46% 99%, 37% 99.6%, 28% 99%, 19% 99.5%, 10% 99%, .5% 99%);
          }
          .kal-mobile-paper {
            color: #151813;
            background-color: #e7e2d6;
            background-image:
              radial-gradient(rgba(65, 53, 34, .12) .45px, transparent .65px),
              linear-gradient(180deg, rgba(255,255,255,.18), rgba(90,75,48,.045));
            background-size: 4px 4px, 100% 100%;
            clip-path: polygon(0.8% 1%, 7% .2%, 13% 1%, 20% .35%, 28% .9%, 36% .25%, 44% .9%, 52% .3%, 60% .9%, 69% .25%, 77% .9%, 86% .25%, 94% .9%, 99.5% .4%, 99.4% 99%, 92% 99.7%, 84% 98.9%, 76% 99.5%, 68% 98.9%, 59% 99.6%, 50% 98.9%, 41% 99.6%, 32% 98.9%, 23% 99.5%, 14% 98.9%, 6% 99.6%, .5% 99%);
          }
          .kal-mobile-paper input[type="checkbox"] { border-radius: 0; position: relative; }
          .kal-mobile-paper input[type="checkbox"]:checked::after {
            content: "";
            position: absolute;
            left: 3px;
            top: 0;
            width: 4px;
            height: 8px;
            border: solid #e7e2d6;
            border-width: 0 1.5px 1.5px 0;
            transform: rotate(45deg);
          }
          .kal-feature-local-shade {
            background: radial-gradient(
              ellipse 92% 78% at 7% 100%,
              rgba(9, 12, 10, .94) 0%,
              rgba(9, 12, 10, .76) 36%,
              rgba(9, 12, 10, .34) 59%,
              transparent 82%
            );
          }
          @media (min-width: 1024px) {
            .kal-feature-local-shade {
              background: radial-gradient(
                ellipse 72% 78% at 5% 100%,
                rgba(9, 12, 10, .94) 0%,
                rgba(9, 12, 10, .72) 33%,
                rgba(9, 12, 10, .28) 55%,
                transparent 76%
              );
            }
          }
          @media (max-width: 639px) {
            .kalendarium-demo-shell .kal-featured h2 { max-width: 94%; }
            .kalendarium-demo-shell .kal-mobile-day { margin-bottom: 4px; }
          }
          @keyframes kalendarium-featured-progress {
            0% { transform: scaleX(0); opacity: .35; }
            78% { transform: scaleX(.88); opacity: 1; }
            100% { transform: scaleX(1); opacity: .9; }
          }
          @keyframes kalendarium-featured-enter {
            0%, 100% { transform: translate(0, 0) scale(1) skewX(0); filter: none; clip-path: inset(0); }
            7% { transform: translate(-9px, 2px) scaleX(1.025) skewX(-1.5deg); filter: contrast(1.8) saturate(1.8) hue-rotate(35deg); clip-path: inset(3% 0 0 0); }
            11% { transform: translate(12px, -1px) scaleX(.97) skewX(1deg); filter: contrast(2.2) saturate(1.5) hue-rotate(-35deg); clip-path: inset(0 0 5% 0); }
            16% { transform: translate(-4px, 0) scaleX(1.01); filter: contrast(1.6) brightness(1.3); clip-path: inset(12% 0 8% 0); }
            20% { transform: none; filter: none; clip-path: inset(0); }
            31% { transform: translate(7px, 1px) scaleX(.985) skewX(.8deg); filter: contrast(2) hue-rotate(70deg); }
            35% { transform: translate(-11px, -2px) scaleX(1.02); filter: contrast(1.8) brightness(.7); clip-path: inset(18% 0 22% 0); }
            39% { transform: none; filter: none; clip-path: inset(0); }
            56% { transform: translate(5px, 0) scaleX(1.012) skewX(-.6deg); filter: contrast(1.7) saturate(1.6) hue-rotate(-25deg); clip-path: inset(5% 0 0 0); }
            60% { transform: translate(-8px, 1px) scaleX(.98); filter: contrast(2.1) brightness(1.2); clip-path: inset(0 0 14% 0); }
            64% { transform: none; filter: none; clip-path: inset(0); }
            78% { transform: translate(10px, -1px) scaleX(1.018) skewX(1.2deg); filter: contrast(2) hue-rotate(45deg); clip-path: inset(24% 0 18% 0); }
            83% { transform: translate(-6px, 0) scaleX(.99); filter: contrast(1.6) brightness(.75); clip-path: inset(0 0 4% 0); }
            88% { transform: none; filter: none; clip-path: inset(0); }
          }
          @keyframes kalendarium-featured-rgb {
            0%, 100% { opacity: 0; transform: translateX(0); }
            7%, 11%, 31%, 35%, 56%, 60%, 78%, 83% { opacity: .8; transform: translateX(10px); }
            9%, 13%, 33%, 37%, 58%, 62%, 80%, 85% { opacity: .55; transform: translateX(-8px); }
            16%, 20%, 39%, 42%, 64%, 68%, 88%, 92% { opacity: 0; transform: translateX(0); }
          }
          @keyframes kalendarium-featured-scanlines {
            0%, 100% { opacity: 0; transform: translateY(0); }
            8%, 12%, 32%, 36%, 57%, 61%, 79%, 84% { opacity: .28; transform: translateY(5px); }
            17%, 21%, 40%, 44%, 65%, 69%, 89%, 93% { opacity: 0; transform: translateY(-3px); }
          }
          @keyframes kalendarium-unfold {
            0% { clip-path: inset(0 0 100% 0); opacity: .25; transform: translateY(-8px); }
            65% { opacity: 1; }
            100% { clip-path: inset(0 0 0 0); opacity: 1; transform: translateY(0); }
          }
          .kal-screen-loader {
            position: fixed;
            inset: 0;
            z-index: 100;
            pointer-events: none;
            opacity: 0;
            visibility: hidden;
            transition: opacity 260ms ease, visibility 0s linear 260ms;
          }
          .kal-screen-loader.is-active {
            opacity: 1;
            visibility: visible;
            transition: opacity 100ms ease, visibility 0s;
          }
          .kal-screen-loader svg {
            display: block;
            width: 100%;
            height: 100%;
            overflow: visible;
          }
          .kal-screen-loader-orbit {
            animation: kal-screen-edge-orbit 2.2s linear infinite;
            filter: drop-shadow(0 0 2px rgba(217,243,107,.55));
          }
          @keyframes kal-screen-edge-orbit {
            to { stroke-dashoffset: -1000; }
          }
          @keyframes kalendarium-loader-line {
            0% { transform: scaleX(0); transform-origin: left; opacity: .45; }
            80% { transform: scaleX(1); transform-origin: left; opacity: 1; }
            100% { transform: scaleX(1); transform-origin: left; opacity: .65; }
          }
          .kalendarium-featured-progress {
            animation: kalendarium-featured-progress 560ms cubic-bezier(.32,.08,.2,1) both;
          }
          .kalendarium-featured-card {
            transform-origin: center;
            animation: kalendarium-featured-enter 700ms steps(1, end) 1s both;
            will-change: transform, filter, clip-path;
          }
          .kalendarium-featured-card::before,
          .kalendarium-featured-card::after {
            position: absolute;
            inset: 0;
            z-index: 20;
            pointer-events: none;
            content: "";
          }
          .kalendarium-featured-card::before {
            background: linear-gradient(90deg, rgba(255,0,85,.75), transparent 34%, rgba(0,240,255,.7));
            mix-blend-mode: screen;
            animation: kalendarium-featured-rgb 700ms steps(1, end) 1s both;
          }
          .kalendarium-featured-card::after {
            background: repeating-linear-gradient(0deg, transparent 0 3px, rgba(220,255,255,.38) 4px 5px, transparent 6px 9px);
            mix-blend-mode: screen;
            animation: kalendarium-featured-scanlines 700ms steps(1, end) 1s both;
          }
          @media (min-width: 1024px) {
            .kalendarium-featured-card { animation: kalendarium-featured-enter 700ms steps(1, end) 1s both; }
            .kalendarium-featured-card::before { animation: kalendarium-featured-rgb 700ms steps(1, end) 1s both; }
            .kalendarium-featured-card::after { animation: kalendarium-featured-scanlines 700ms steps(1, end) 1s both; }
          }
          .kalendarium-unfold { animation: kalendarium-unfold 780ms cubic-bezier(.2,.8,.2,1) both; transform-origin: top center; }
          .kalendarium-loader-line { animation: kalendarium-loader-line 620ms ease-out both; }
          @media (prefers-reduced-motion: reduce) {
            .kalendarium-featured-progress, .kalendarium-unfold, .kalendarium-loader-line {
              animation: none !important;
              opacity: 1 !important;
              transform: none !important;
              will-change: auto !important;
            }
            .kal-screen-loader-orbit {
              animation: none !important;
              stroke-dasharray: none !important;
              filter: none !important;
            }
          }
        `}</style>

        <div className={`kal-screen-loader ${screenLoading ? "is-active" : ""}`} aria-hidden="true">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" focusable="false">
            <rect
              x="0.14"
              y="0.14"
              width="99.72"
              height="99.72"
              pathLength="1000"
              fill="none"
              stroke="#d9f36b"
              strokeWidth="1.5"
              strokeDasharray="76 924"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
              className="kal-screen-loader-orbit"
            />
          </svg>
        </div>

        {modal!=="none"&&<div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/70 p-3 sm:items-center" onClick={()=>setModal("none")}><div className="w-full max-w-md border border-[#59625b] bg-[#1a201b] p-5" onClick={e=>e.stopPropagation()}>
          <div className="mb-5 flex items-center justify-between"><h2 className="text-xl font-bold">{modal==="settings"?"Beállítások":modal==="event"?"Új esemény":modal==="task"?"Új feladat":modal==="note"?"Jegyzet mentése":"Új hozzáadása"}</h2><IconButton label="Bezárás" onClick={()=>setModal("none")}><X size={17}/></IconButton></div>
          {modal==="settings"?<div className="space-y-4 text-sm"><p className="text-[#aeb7af]">A szinkronizáció és értesítések a működő verzióban kapcsolódnak majd külső szolgáltatásokhoz.</p><button className={cx.button} onClick={()=>setModal("none")}>Rendben</button></div>:<div className="space-y-4">
            {(modal==="add"||modal==="event"||modal==="task"||modal==="note")&&<input autoFocus value={newTitle} onChange={e=>setNewTitle(e.target.value)} placeholder={modal==="note"?"Írd ide a jegyzetet…":"Mi legyen a címe?"} className="w-full border-b border-[#59625b] bg-transparent py-3 text-sm outline-none"/>}
            {(modal==="add"||modal==="event")&&<input type="time" value={newTime} onChange={e=>setNewTime(e.target.value)} className="w-full border-b border-[#59625b] bg-transparent py-3 text-sm"/>}
            <div className="flex flex-wrap gap-2">{modal==="add"?<><button onClick={()=>setModal("task")} className={cx.button}>Feladat</button><button onClick={()=>setModal("event")} className={cx.button}>Esemény</button><button onClick={()=>setModal("note")} className={cx.button}>Jegyzet</button></>:<button onClick={()=>{if(modal==="task")addTask();else if(modal==="event")addEvent();else {const content=(newTitle||note).trim();if(content)setNotes(current=>[...current,{id:Date.now(),type:"text",title:content.split(/\s+/).slice(0,5).join(" "),content}]);setNote("");setNewTitle("");setModal("none")}}} className={cx.button}>Mentés</button>}</div>
          </div>}
        </div></div>}
          </div>
        </div>
    </main>
  )
}
