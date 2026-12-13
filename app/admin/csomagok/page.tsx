"use client";

import { useCallback, useEffect, useState } from "react";
import QRCode from "qrcode";
import { createClient } from "@/lib/supabase/browser";

type PackageRow = { id:string; serial_number:number; title:string; status:string; created_at:string };
type CreatedPackage = { package:PackageRow; token:string; url:string };

export default function VoicePackagesAdmin() {
  const [items,setItems] = useState<PackageRow[]>([]);
  const [title,setTitle] = useState("Karácsonyi üzenet");
  const [file,setFile] = useState<File|null>(null);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [created,setCreated] = useState<CreatedPackage|null>(null);
  const [qr,setQr] = useState("");

  const token = useCallback(async()=> {
    const {data} = await createClient().auth.getSession();
    return data.session?.access_token || "";
  },[]);

  const load = useCallback(async()=>{
    const access = await token();
    if(!access){setError("Jelentkezz be admin fiókkal.");return;}
    const res = await fetch("/api/voice-packages",{headers:{Authorization:`Bearer ${access}`}});
    const body = await res.json();
    if(!res.ok){setError(res.status===401?"Ehhez admin jogosultság szükséges.":body.error||"Hiba történt.");return;}
    setItems(body.packages||[]);
  },[token]);

  useEffect(()=>{void load()},[load]);
  useEffect(()=>{if(created?.url) void QRCode.toDataURL(created.url,{width:480,margin:2,color:{dark:"#111111",light:"#ffffff"}}).then(setQr)},[created]);

  async function submit(e:React.FormEvent){
    e.preventDefault();setError("");setCreated(null);
    if(!file){setError("Válassz ki egy hangfájlt.");return;}
    setBusy(true);
    try{
      const access=await token();
      const form=new FormData();form.set("title",title);form.set("audio",file);
      const res=await fetch("/api/voice-packages",{method:"POST",headers:{Authorization:`Bearer ${access}`},body:form});
      const body=await res.json();
      if(!res.ok)throw new Error(body.error||"A csomag létrehozása nem sikerült.");
      setCreated(body);setFile(null);setTitle("Karácsonyi üzenet");await load();
    }catch(err){setError(err instanceof Error?err.message:"Ismeretlen hiba");}
    finally{setBusy(false);}
  }

  async function downloadQr(url:string,name:string){
    const data=await QRCode.toDataURL(url,{width:900,margin:3});
    const a=document.createElement("a");a.href=data;a.download=`vallalhatatlan-${name}-qr.png`;a.click();
  }

  return <main className="min-h-screen bg-[#090b09] text-[#edf1ea] p-5 md:p-10">
    <div className="max-w-5xl mx-auto">
      <header className="flex flex-wrap justify-between items-end gap-4 mb-8">
        <div><div className="text-3xl italic" style={{fontFamily:"Georgia,serif"}}>Vállalhatatlan / ADMIN</div><h1 className="text-2xl font-semibold mt-5">Hangüzenet-csomagok</h1><p className="text-sm text-white/55 mt-1">Egyedi hozzáférési linkek és QR-kódok kezelése.</p></div>
        <button onClick={()=>void load()} className="border border-white/25 rounded-xl px-4 py-2 text-sm">Frissítés</button>
      </header>
      <form onSubmit={submit} className="border border-white/15 rounded-2xl p-5 md:p-7 mb-8 bg-white/[.025]">
        <h2 className="text-lg font-semibold mb-5">Új csomag</h2>
        <label className="block text-xs text-white/60 mb-2">Csomag címe</label>
        <input value={title} onChange={e=>setTitle(e.target.value)} maxLength={120} className="w-full bg-black/40 border border-white/20 rounded-lg p-3 mb-4 outline-none focus:border-white/60"/>
        <label className="block text-xs text-white/60 mb-2">Hangfájl (MP3, M4A vagy AAC, max. 50 MB)</label>
        <input type="file" accept="audio/mpeg,audio/mp3,audio/mp4,audio/x-m4a,audio/aac,.mp3,.m4a,.aac" onChange={e=>setFile(e.target.files?.[0]||null)} className="block w-full text-sm text-white/70 file:mr-4 file:rounded-lg file:border-0 file:bg-[#e5eee0] file:px-4 file:py-2 file:text-black"/>
        {error&&<p role="alert" className="text-sm text-red-300 mt-4">{error}</p>}
        <button disabled={busy} className="mt-6 rounded-xl bg-[#e5eee0] text-black font-semibold px-5 py-3 disabled:opacity-50">{busy?"Feltöltés...":"Csomag létrehozása és QR generálása"}</button>
      </form>
      {created&&<section className="border border-[#a7c39d]/50 rounded-2xl p-5 mb-8 flex flex-wrap gap-6 items-center">
        <div><h2 className="font-semibold">Elkészült: {String(created.package.serial_number).padStart(3,"0")}</h2><p className="text-sm text-white/60 mt-1 break-all">{created.url}</p><p className="text-xs text-[#b8cdb0] mt-2">A teljes titkos linket most másold vagy nyomtasd ki. Később a rendszer csak a csomag sorszámát tárolja a listában.</p><button onClick={()=>void navigator.clipboard.writeText(created.url)} className="mt-3 mr-2 border border-white/25 rounded-lg px-3 py-2 text-sm">Link másolása</button><button onClick={()=>void downloadQr(created.url,String(created.package.serial_number).padStart(3,"0"))} className="mt-3 border border-white/25 rounded-lg px-3 py-2 text-sm">QR letöltése</button></div>
        {qr&&<img src={qr} alt="A létrehozott csomag QR-kódja" className="w-40 h-40 bg-white p-2 rounded-lg"/>}
      </section>}
      <section className="border border-white/15 rounded-2xl overflow-hidden">
        <div className="p-5 border-b border-white/10 flex justify-between"><h2 className="font-semibold">Csomagok</h2><span className="text-xs text-white/50">{items.length} db</span></div>
        {items.length===0?<p className="p-6 text-sm text-white/50">Még nincs létrehozott csomag.</p>:<div className="divide-y divide-white/10">{items.map(item=><div key={item.id} className="p-4 flex flex-wrap items-center justify-between gap-3"><div><div className="font-semibold">{String(item.serial_number).padStart(3,"0")} · {item.title}</div><div className="text-xs text-white/45 mt-1">{new Date(item.created_at).toLocaleString("hu-HU")} · {item.status==="active"?"Aktív":"Archivált"}</div></div><span className="text-xs rounded-full border border-white/20 px-3 py-1">{item.status}</span></div>)}</div>}
      </section>
    </div>
  </main>;
}
