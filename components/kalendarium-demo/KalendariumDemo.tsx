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