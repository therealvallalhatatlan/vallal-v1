"use client"

import { useEffect, useMemo, useState } from "react"
import {
  ArrowLeft, ArrowRight, Bookmark, CalendarDays, ChevronLeft, ChevronRight,
  FileText, Image as ImageIcon, Layers, Loader2, Mic, MoreHorizontal, Pause, Play,
  Plus, Search, Settings, Trash2, UserRound, Video, X
} from "lucide-react"

type Tab = "today" | "calendar" | "drops" | "profile" | "admin"
type View = "week" | "month"
type DropType = "story" | "music" | "gallery" | "video"
type Task = { id: number; title: string; done: boolean }
type EventItem = { id: number; time: string; title: string; duration: string }
type Submission = { id: string; title: string; author: string; date: string; format: string; notification: string }
type NoteItem = { id: number; type: "text" | "audio"; title: string; content?: string }

const drops = [
  { id: "0327", date: "03.27.", title: "A NEGYEDIK SZOMSZÉD", type: "story" as DropType, creator: "V.", format: "Rövid történet · Zene · Fotósorozat", image: "https://images.unsplash.com/photo-1519608487953-e999c86e7455?auto=format&fit=crop&w=1100&q=85", summary: "Egy rövid történet a lakásokról, amelyek sosem léteztek, mégis emlékszel rájuk." },
  { id: "0326", date: "03.26.", title: "TÚL AZ ERDŐN", type: "story" as DropType, creator: "Bálint Dorottya", format: "Vers · Illusztráció", image: "https://images.unsplash.com/photo-1448375240586-882707db888b?auto=format&fit=crop&w=900&q=80", summary: "Egy vers arról, amit csak akkor találsz meg, amikor már nem keresed." },
  { id: "0325", date: "03.25.", title: "A LASSÚ KAMERA DICSÉRETE", type: "music" as DropType, creator: "Unknown Transmission", format: "Esszé · Zene", image: "https://images.unsplash.com/photo-1511379938547-c1f69419868d?auto=format&fit=crop&w=900&q=80", summary: "Hangok, amelyek hagynak időt a gondolatnak." },
  { id: "0324", date: "03.24.", title: "MINDENEK ELŐTT A CSEND", type: "gallery" as DropType, creator: "N. K.", format: "Fotósorozat · 12 kép", image: "https://images.unsplash.com/photo-1518005020951-eccb494ad742?auto=format&fit=crop&w=900&q=80", summary: "Tizenkét kép a város üresen maradt tereiről." },
]
const initialTasks: Task[] = [
  { id: 1, title: "Leadni a szöveget", done: true },
  { id: 2, title: "Posta", done: false },
  { id: 3, title: "Esemény egyeztetés", done: false },
]
const initialEvents: EventItem[] = [
  { id: 1, time: "14:00", title: "Pszichológus", duration: "14:00–15:00" },
  { id: 2, time: "20:00", title: "Vetítés @ Analog", duration: "20:00–22:00" },
]
const weekdays = ["H", "K", "Sze", "Cs", "P", "Szo", "V"]
const cx = {
  eyebrow: "font-mono text-[9px] uppercase tracking-[.2em] text-[#9ba39c]",
  title: "font-sans font-extrabold uppercase tracking-[-.045em] leading-[.9]",
  button: "inline-flex min-h-11 items-center justify-center gap-2 border border-[#59625b] px-4 text-[11px] font-semibold uppercase tracking-[.12em] transition hover:bg-[#e8eae6] hover:text-[#111512] disabled:opacity-40",
}

function IconButton({ label, children, onClick }: { label: string; children: React.ReactNode; onClick?: () => void }) {
  return <button type="button" aria-label={label} title={label} onClick={onClick} className="grid h-10 w-10 place-items-center text-[#c5cbc5] transition hover:bg-white/10">{children}</button>
}
function Brand() {
  return (
    <div className="flex h-[55px] w-[128px] shrink-0 items-center">
      <img
        src="/img/logo.png?v=20261207-2"
        alt=""
        width={128}
        height={55}
        loading="eager"
        decoding="async"
        fetchPriority="high"
        className="block h-[55px] w-[128px] object-contain object-left"
      />
    </div>
  )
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
  const [playing, setPlaying] = useState(false)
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

  function openDrop(id: string) {
    setDropLoading(true)
    setActiveDrop(id)
  }
  function toggleTask(id: number) { setTasks(current => current.map(task => task.id === id ? { ...task, done: !task.done } : task)) }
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
    setEvents(current => [...current, { id: Date.now(), time: newTime, title: newTitle.trim(), duration: newTime }].sort((a,b)=>a.time.localeCompare(b.time)))
    setNewTitle(""); setModal("none")
  }
  function toggleSave(id: string) { setSaved(current => current.includes(id) ? current.filter(x=>x!==id) : [...current,id]) }
  function inviteMember() {
    if (!newMember.trim()) return
    setMembers(current => [...current, { name: newMember.trim(), email: newMember.trim(), role, status: "Meghívásra vár" }])
    setNewMember("")
  }

  const navItems: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: "today", label: "MA", icon: <span className="text-xl">◼</span> },
    { id: "calendar", label: "NAPTÁR", icon: <CalendarDays size={19} strokeWidth={1.5}/> },
    { id: "drops", label: "KÜLDEMÉNYEK", icon: <Layers size={19} strokeWidth={1.5}/> },
    { id: "profile", label: "PROFIL", icon: <UserRound size={19} strokeWidth={1.5}/> },
  ]

  return (
    <main className="min-h-screen bg-[#111512] text-[#e8eae6] selection:bg-[#dce2dc] selection:text-[#111512]">
      <div className="mx-auto min-h-screen w-full max-w-[1440px]">
        <header className="sticky top-0 z-30 border-b border-[#39413b] bg-[#111512]/95 px-4 py-4 backdrop-blur sm:px-7 lg:px-10">
          <div className="flex items-center justify-between">
            <Brand />
            <div className="flex items-center gap-1">
              <IconButton label="Keresés" onClick={()=>setTab("drops")}><Search size={19}/></IconButton>
              <IconButton label="Beállítások" onClick={()=>setModal("settings")}><Settings size={19}/></IconButton>
            </div>
          </div>
        </header>

        <div className="grid min-h-[calc(100vh-78px)] lg:grid-cols-[220px_minmax(0,1fr)]">
          <aside className="hidden border-r border-[#39413b] p-5 lg:block">
            <div className={cx.eyebrow}>2027 / NAVIGÁCIÓ</div>
            <nav className="mt-7 space-y-1">
              {navItems.map(item=><button key={item.id} onClick={()=>setTab(item.id)} className={`flex w-full items-center gap-3 px-3 py-3 text-left text-sm transition ${tab===item.id?"bg-[#e8eae6] text-[#111512]":"text-[#aeb7af] hover:bg-white/5"}`}>{item.icon}<span>{item.label}</span></button>)}
            </nav>
            <div className="mt-12 border-t border-[#39413b] pt-4">
              <div className={cx.eyebrow}>GYORS MŰVELET</div>
              <button className="mt-4 flex w-full items-center gap-3 py-2 text-sm text-[#d1d7d1]" onClick={()=>setModal("add")}><Plus size={16}/> Új hozzáadása</button>
            </div>
            <button onClick={()=>setTab("admin")} className="mt-12 w-full border-t border-[#39413b] pt-4 text-left text-[10px] uppercase tracking-widest text-[#788079]">Szerkesztőség ↗</button>
          </aside>

          <section className="mx-auto w-full max-w-5xl px-4 pb-28 pt-6 sm:px-7 lg:px-10 lg:pb-12">
            {tab === "today" && (
              <div className="space-y-6">
                <div className="grid grid-cols-[1fr_auto] items-end gap-3 border-b border-[#39413b] pb-5 sm:grid-cols-[auto_1fr_auto]">
                  <div className={`${cx.title} text-[clamp(4.5rem,17vw,9rem)] tabular-nums`}>03.27.</div>
                  <div className="pb-2 text-[12px] uppercase tracking-wider text-[#c6cdc7]">SZOMBAT<br/>13. HÉT<br/>2027</div>
                  <div className="hidden h-20 w-20 items-center justify-center bg-[#e8eae6] text-4xl font-black text-[#111512] sm:flex">V.</div>
                </div>
                <div className="kalendarium-featured-shell relative w-full overflow-hidden pt-[2px]">
                  <span className="kalendarium-featured-track absolute inset-x-0 top-0 h-[2px] overflow-hidden bg-[#39413b]" aria-hidden="true">
                    <span className="kalendarium-featured-progress block h-full w-full origin-left scale-x-0 bg-[#e8eae6]" />
                  </span>
                  <button onClick={()=>openDrop("0327")} className="group kalendarium-featured-box relative block w-full overflow-hidden border-b border-[#59625b] text-left">
                    <div className="absolute inset-0"><img src={drops[0].image} alt="" className="h-full w-full object-cover opacity-45 grayscale transition duration-500 group-hover:scale-[1.02] group-hover:opacity-60"/><div className="absolute inset-0 bg-gradient-to-r from-[#111512] via-[#111512]/80 to-transparent"/></div>
                    <div className="relative flex min-h-[260px] flex-col justify-end px-0 py-5 sm:min-h-[320px] sm:py-8">
                      <div className={cx.eyebrow}>MAI KÜLDEMÉNY / 03.27.</div><div className={`${cx.title} mt-3 max-w-xl text-4xl sm:text-6xl`}>A NEGYEDIK<br/>SZOMSZÉD</div><div className="mt-3 text-xs text-[#c3cbc4]">Rövid történet&nbsp;&nbsp; / &nbsp;&nbsp;Zene&nbsp;&nbsp; / &nbsp;&nbsp;Fotósorozat</div><div className="mt-5 flex items-center gap-2 text-xs uppercase tracking-widest">Megnyitás <ArrowRight size={15}/></div>
                    </div>
                  </button>
                </div>
                <div className="grid gap-3 border-b border-[#39413b] pb-5 sm:grid-cols-[150px_1fr]">
                  <div>
                    <div className={cx.eyebrow}>NAPI FELADATOK</div>
                    <div className="mt-1 text-sm tabular-nums">{tasks.filter(task=>task.done).length} / {tasks.length} KÉSZ</div>
                  </div>
                  <div className="space-y-2">
                    {tasks.map(task=>(
                      <div key={task.id} className="flex items-center gap-2">
                        <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 py-1 text-sm text-[#dce1dc]">
                          <input type="checkbox" checked={task.done} onChange={()=>toggleTask(task.id)} className="h-4 w-4 shrink-0 accent-[#e8eae6]"/>
                          <span className={task.done?"text-[#818a82] line-through":"truncate"}>{task.title}</span>
                        </label>
                        <IconButton label={`Feladat törlése: ${task.title}`} onClick={()=>removeTask(task.id)}><Trash2 size={15}/></IconButton>
                      </div>
                    ))}
                    <button onClick={()=>setModal("task")} className="flex items-center gap-2 pt-1 text-xs text-[#969f97] hover:text-white"><Plus size={14}/> Új napi feladat</button>
                  </div>
                </div>
                <div className="grid gap-3 border-b border-[#39413b] pb-5 sm:grid-cols-[150px_1fr]">
                  <div><div className={cx.eyebrow}>ESEMÉNYEK</div><div className="mt-1 text-sm">MA</div></div>
                  <div className="space-y-2">
                    {events.map(event=>(
                      <div key={event.id} className="grid grid-cols-[66px_minmax(0,1fr)_40px] items-center gap-2 text-sm">
                        <strong className="tabular-nums">{event.time}</strong>
                        <span className="min-w-0">{event.title}</span>
                        <IconButton label={`Esemény törlése: ${event.title}`} onClick={()=>removeEvent(event.id)}><Trash2 size={15}/></IconButton>
                      </div>
                    ))}
                    <button onClick={()=>setModal("event")} className="flex items-center gap-2 pt-1 text-xs text-[#969f97] hover:text-white"><Plus size={14}/> Esemény hozzáadása</button>
                  </div>
                </div>
                <div className="grid gap-3 pb-3 sm:grid-cols-[150px_1fr]">
                  <div><div className={cx.eyebrow}>JEGYZETEK</div><div className="mt-1 text-sm">SAJÁT TÉR</div></div>
                  <div className="space-y-4">
                    <div className="flex flex-wrap gap-2 border-b border-[#39413b] pb-3">
                      <button onClick={()=>setNoteMode("text")} className={`inline-flex items-center gap-2 px-3 py-2 text-[10px] uppercase tracking-[.14em] ${noteMode==="text"?"bg-[#e8eae6] text-[#111512]":"border border-[#59625b] text-[#aeb7af]"}`}><FileText size={14}/> Szöveges jegyzet</button>
                      <button onClick={()=>setNoteMode("audio")} className={`inline-flex items-center gap-2 px-3 py-2 text-[10px] uppercase tracking-[.14em] ${noteMode==="audio"?"bg-[#e8eae6] text-[#111512]":"border border-[#59625b] text-[#aeb7af]"}`}><Mic size={14}/> Hangjegyzet</button>
                    </div>
                    {noteMode==="text"?(
                      <div className="space-y-3">
                        <textarea value={note} onChange={e=>setNote(e.target.value)} placeholder="Gondolat, ötlet, emlékeztető…" rows={3} className="w-full resize-y border border-[#59625b] bg-transparent p-3 text-sm outline-none placeholder:text-[#7b847c] focus:border-[#e8eae6]"/>
                        <div className="flex justify-end"><button onClick={saveTextNote} disabled={!note.trim()} className={cx.button}><Plus size={14}/> Szöveges jegyzet hozzáadása</button></div>
                      </div>
                    ):(
                      <div className="border border-[#39413b] p-4">
                        <div className="flex items-center gap-3">
                          <span className="grid h-11 w-11 shrink-0 place-items-center border border-[#59625b] text-[#e8eae6]"><Mic size={19}/></span>
                          <div className="min-w-0 flex-1"><div className="text-sm font-semibold">Hangjegyzet</div><p className="mt-1 text-xs leading-5 text-[#899289]">Rögzíts egy gondolatot útközben. A hangrögzítés kezelése hamarosan érkezik.</p></div>
                        </div>
                        <div className="my-4 flex h-8 items-center justify-center gap-1 opacity-70" aria-hidden="true">
                          {Array.from({length:24},(_,i)=><span key={i} className="w-1 rounded-full bg-[#aeb7af]" style={{height:`${6+((i*13)%21)}px`}}/>)}
                        </div>
                        <button onClick={addAudioNotePlaceholder} className={cx.button}><Mic size={14}/> Hangjegyzet létrehozása</button>
                      </div>
                    )}
                    {notes.length>0&&<div className="space-y-2 border-t border-[#39413b] pt-3">
                      <div className={cx.eyebrow}>ELMENTETT JEGYZETEK</div>
                      {notes.map(item=><div key={item.id} className="flex items-start gap-3 border-b border-[#303831] py-3">
                        <span className="mt-0.5 text-[#9ba39c]">{item.type==="audio"?<Mic size={15}/>:<FileText size={15}/>}</span>
                        <div className="min-w-0 flex-1"><div className="text-sm font-semibold">{item.title}</div>{item.content&&<p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-[#899289]">{item.content}</p>}</div>
                        <IconButton label="Jegyzet törlése" onClick={()=>removeNote(item.id)}><Trash2 size={14}/></IconButton>
                      </div>)}
                    </div>}
                  </div>
                </div>
              </div>
            )}

            {tab === "calendar" && (
              <div className="space-y-7">
                <div className="flex flex-wrap items-end justify-between gap-4"><h1 className={`${cx.title} text-5xl sm:text-7xl`}>NAPTÁR</h1><div className="flex border border-[#59625b]"><button onClick={()=>setCalendarView("week")} className={`px-5 py-2 text-xs ${calendarView==="week"?"bg-[#e8eae6] text-[#111512]":"text-[#c3cbc4]"}`}>Hét</button><button onClick={()=>setCalendarView("month")} className={`px-5 py-2 text-xs ${calendarView==="month"?"bg-[#e8eae6] text-[#111512]":"text-[#c3cbc4]"}`}>Hónap</button></div></div>
                {calendarView==="week" ? <div className="space-y-3"><div className="flex items-center justify-between border-b border-[#39413b] pb-4"><IconButton label="Előző hét"><ChevronLeft/></IconButton><div className="text-sm font-semibold">13. HÉT / 2027</div><IconButton label="Következő hét"><ChevronRight/></IconButton></div>{[22,23,24,25,26,27,28].map((day,i)=><button key={day} onClick={()=>setSelectedDay(day)} className={`grid w-full grid-cols-[52px_1fr_auto] items-center border-b border-[#39413b] px-3 py-3 text-left ${selectedDay===day?"bg-[#e8eae6] text-[#111512]":"hover:bg-white/5"}`}><span className="text-xs">{weekdays[i]}</span><span className="text-sm">03.{String(day).padStart(2,"0")}.</span><span className="text-xs">{day===27?"2 ESEMÉNY":"·"}</span></button>)}<button onClick={()=>setModal("event")} className={cx.button}><Plus size={14}/> Új esemény</button></div> : <div><div className="mb-5 flex items-center justify-between"><span className="text-sm font-semibold">2027. MÁRCIUS</span><div className="flex"><IconButton label="Előző hónap"><ChevronLeft/></IconButton><IconButton label="Következő hónap"><ChevronRight/></IconButton></div></div><div className="grid grid-cols-7 gap-1">{weekdays.map(day=><div key={day} className="py-2 text-center text-[10px] text-[#9ba39c]">{day}</div>)}{monthGrid.map((day,i)=><button key={i} disabled={!day} onClick={()=>day&&setSelectedDay(day)} className={`aspect-square border border-[#303831] text-xs ${day===selectedDay?"bg-[#e8eae6] text-[#111512]":"text-[#d5dbd5] hover:bg-white/10"} ${!day?"border-transparent":""}`}>{day??""}</button>)}</div><div className="mt-7 border-t border-[#39413b] pt-5"><div className={cx.eyebrow}>KIVÁLASZTOTT NAP</div><h2 className="mt-2 text-xl font-bold">MÁRCIUS {selectedDay}.</h2><div className="mt-4 space-y-3 text-sm">{selectedDay===27?events.map(event=><div key={event.id} className="flex gap-5"><strong>{event.time}</strong>{event.title}</div>):<p className="text-[#879087]">Nincs rögzített esemény.</p>}</div></div></div>}
              </div>
            )}

            {tab === "drops" && (
              <div className="space-y-6"><div className="flex items-end justify-between gap-4"><h1 className={`${cx.title} text-5xl sm:text-7xl`}>KÜLDEMÉNYEK</h1><span className={cx.eyebrow}>2027 / 365</span></div><div className="flex flex-wrap gap-1 border-b border-[#39413b] pb-3">{["Összes","Mentettek","Alkotók"].map(item=><button key={item} onClick={()=>setFilter(item)} className={`px-4 py-2 text-xs ${filter===item?"bg-[#e8eae6] text-[#111512]":"border border-[#59625b] text-[#c3cbc4]"}`}>{item}</button>)}</div><div className="space-y-1">{drops.filter(drop=>filter!=="Mentettek"||saved.includes(drop.id)).map(drop=><div key={drop.id} className="grid grid-cols-[104px_1fr_auto] gap-3 border-b border-[#39413b] py-4 sm:grid-cols-[150px_1fr_auto]"><button onClick={()=>openDrop(drop.id)} className="overflow-hidden"><img src={drop.image} alt="" className="aspect-square w-full object-cover grayscale"/></button><button onClick={()=>openDrop(drop.id)} className="text-left"><div className={cx.eyebrow}>{drop.date} / {drop.creator}</div><div className="mt-2 text-base font-extrabold leading-tight">{drop.title}</div><div className="mt-2 text-xs text-[#9ba39c]">{drop.format}</div></button><IconButton label="Mentés" onClick={()=>toggleSave(drop.id)}><Bookmark size={18} fill={saved.includes(drop.id)?"currentColor":"none"}/></IconButton></div>)}</div></div>
            )}

            {tab === "profile" && (
              <div className="space-y-6"><h1 className={`${cx.title} text-5xl sm:text-7xl`}>PROFIL</h1><div className="aspect-[16/4] overflow-hidden"><img src="https://images.unsplash.com/photo-1518837695005-2083093ee35b?auto=format&fit=crop&w=1200&q=80" alt="" className="h-full w-full object-cover grayscale"/></div>{["Saját adatok","Naptárszinkronizáció","Értesítések","Mentett küldemények","Adatok exportálása"].map((item,i)=><button key={item} onClick={()=>i===3?setTab("drops"):setModal("settings")} className="flex w-full items-center justify-between border-b border-[#39413b] py-4 text-left text-sm"><span>{item}</span><ChevronRight size={17}/></button>)}</div>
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

        <nav className="fixed bottom-0 left-0 right-0 z-40 border-t border-[#39413b] bg-[#111512]/95 px-2 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"><div className="mx-auto grid max-w-lg grid-cols-4">{navItems.map(item=><button key={item.id} onClick={()=>setTab(item.id)} className={`flex flex-col items-center gap-1 py-3 text-[9px] tracking-wide ${tab===item.id?"text-white":"text-[#899289]"}`}>{item.icon}<span>{item.label}</span></button>)}</div></nav>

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
              <img src={selectedDrop.image} alt="" className="mt-5 max-h-[48vh] w-full object-cover grayscale"/>
              <div className={`${cx.eyebrow} mt-5`}>{selectedDrop.date} / MAI KÜLDEMÉNY</div>
              <h1 className={`${cx.title} mt-3 text-4xl sm:text-6xl`}>{selectedDrop.title}</h1>
              <p className="mt-3 text-sm text-[#aeb7af]">{selectedDrop.summary}</p>
              <p className="mt-5 text-xs uppercase tracking-wider text-[#aeb7af]">{selectedDrop.creator} · {selectedDrop.format}</p>
              <div className="mt-8 space-y-4 border-t border-[#39413b] pt-5"><button onClick={()=>setPlaying(!playing)} className="flex w-full items-center gap-3 border border-[#59625b] p-4 text-left"><span className="grid h-10 w-10 place-items-center bg-[#e8eae6] text-[#111512]">{playing?<Pause size={18}/>:<Play size={18}/>}</span><span className="flex-1"><strong className="block text-sm">Unknown Transmission</strong><small className="text-xs text-[#9ba39c]">Hanganyag · 04:32</small></span><span className="text-xs">{playing?"LEJÁTSZÁS":"LEJÁTSZÁS INDÍTÁSA"}</span></button><div className="grid grid-cols-3 gap-2"><div className="border border-[#39413b] p-3"><FileText size={17}/><p className="mt-2 text-xs">Szöveg</p></div><div className="border border-[#39413b] p-3"><ImageIcon size={17}/><p className="mt-2 text-xs">12 kép</p></div><div className="border border-[#39413b] p-3"><Video size={17}/><p className="mt-2 text-xs">Videó</p></div></div></div>
            </div>
          )}
        </div>}

        <style>{`
          @keyframes kalendarium-featured-progress {
            0% { transform: scaleX(0); opacity: .35; }
            78% { transform: scaleX(.88); opacity: 1; }
            100% { transform: scaleX(1); opacity: .9; }
          }
          @keyframes kalendarium-featured-open {
            0% {
              clip-path: inset(0 0 100% 0 round 3px 3px 0 0);
              opacity: .24;
              transform: scaleY(.965) translateY(-5px);
            }
            48% {
              clip-path: inset(0 0 57% 0 round 2px 2px 0 0);
              opacity: .9;
              transform: scaleY(.99) translateY(-1px);
            }
            74% {
              clip-path: inset(0 0 13% 0 round 1px 1px 0 0);
              transform: scaleY(1.006) translateY(1px);
            }
            88% {
              clip-path: inset(0 0 -1.5% 0);
              transform: scaleY(1.012) translateY(0);
            }
            100% {
              clip-path: inset(0 0 0 0);
              opacity: 1;
              transform: scaleY(1) translateY(0);
            }
          }
          @keyframes kalendarium-unfold {
            0% { clip-path: inset(0 0 100% 0); opacity: .25; transform: translateY(-8px); }
            65% { opacity: 1; }
            100% { clip-path: inset(0 0 0 0); opacity: 1; transform: translateY(0); }
          }
          @keyframes kalendarium-loader-line {
            0% { transform: scaleX(0); transform-origin: left; opacity: .45; }
            80% { transform: scaleX(1); transform-origin: left; opacity: 1; }
            100% { transform: scaleX(1); transform-origin: left; opacity: .65; }
          }
          .kalendarium-featured-progress {
            animation: kalendarium-featured-progress 560ms cubic-bezier(.32,.08,.2,1) both;
          }
          .kalendarium-featured-box {
            transform-origin: top center;
            animation: kalendarium-featured-open 1120ms cubic-bezier(.2,.78,.22,1) 600ms both;
            will-change: clip-path, transform, opacity;
          }
          .kalendarium-unfold { animation: kalendarium-unfold 780ms cubic-bezier(.2,.8,.2,1) both; transform-origin: top center; }
          .kalendarium-loader-line { animation: kalendarium-loader-line 620ms ease-out both; }
          @media (prefers-reduced-motion: reduce) {
            .kalendarium-featured-progress, .kalendarium-featured-box, .kalendarium-unfold, .kalendarium-loader-line {
              animation: none !important;
              clip-path: none !important;
              opacity: 1 !important;
              transform: none !important;
              will-change: auto !important;
            }
          }
        `}</style>

        {modal!=="none"&&<div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/70 p-3 sm:items-center" onClick={()=>setModal("none")}><div className="w-full max-w-md border border-[#59625b] bg-[#1a201b] p-5" onClick={e=>e.stopPropagation()}>
          <div className="mb-5 flex items-center justify-between"><h2 className="text-xl font-bold">{modal==="settings"?"Beállítások":modal==="event"?"Új esemény":modal==="task"?"Új feladat":modal==="note"?"Jegyzet mentése":"Új hozzáadása"}</h2><IconButton label="Bezárás" onClick={()=>setModal("none")}><X size={17}/></IconButton></div>
          {modal==="settings"?<div className="space-y-4 text-sm"><p className="text-[#aeb7af]">A szinkronizáció és értesítések a működő verzióban kapcsolódnak majd külső szolgáltatásokhoz.</p><button className={cx.button} onClick={()=>setModal("none")}>Rendben</button></div>:<div className="space-y-4">
            {(modal==="add"||modal==="event"||modal==="task"||modal==="note")&&<input autoFocus value={newTitle} onChange={e=>setNewTitle(e.target.value)} placeholder={modal==="note"?"Írd ide a jegyzetet…":"Mi legyen a címe?"} className="w-full border-b border-[#59625b] bg-transparent py-3 text-sm outline-none"/>}
            {(modal==="add"||modal==="event")&&<input type="time" value={newTime} onChange={e=>setNewTime(e.target.value)} className="w-full border-b border-[#59625b] bg-transparent py-3 text-sm"/>}
            <div className="flex flex-wrap gap-2">{modal==="add"?<><button onClick={()=>setModal("task")} className={cx.button}>Feladat</button><button onClick={()=>setModal("event")} className={cx.button}>Esemény</button><button onClick={()=>setModal("note")} className={cx.button}>Jegyzet</button></>:<button onClick={()=>{if(modal==="task")addTask();else if(modal==="event")addEvent();else {const content=(newTitle||note).trim();if(content)setNotes(current=>[...current,{id:Date.now(),type:"text",title:content.split(/\s+/).slice(0,5).join(" "),content}]);setNote("");setNewTitle("");setModal("none")}}} className={cx.button}>Mentés</button>}</div>
          </div>}
        </div></div>}
      </div>
    </main>
  )
}
