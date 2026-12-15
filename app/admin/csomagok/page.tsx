"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/browser";

type PackageRow = { id:string; serial_number:number; title:string; status:string; created_at:string };
type ReplyRow = {
  id:string;
  package_id:string;
  duration_seconds:number;
  file_size_bytes:number;
  status:"new"|"listened"|"archived";
  created_at:string;
  listened_at:string|null;
  audio_url:string|null;
  package:{serial_number:number;title:string}|null;
};
type CreatedPackage = { package:PackageRow; token:string; url:string };
type IndividualEntry = {
  token:string;
  recipientName:string;
  url:string;
  createdAt:string;
  audioReady:boolean;
};

export default function VoicePackagesAdmin() {
  const [items,setItems] = useState<PackageRow[]>([]);
  const [replies,setReplies] = useState<ReplyRow[]>([]);
  const [title,setTitle] = useState("Karácsonyi üzenet");
  const [file,setFile] = useState<File|null>(null);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [createdPackages,setCreatedPackages] = useState<CreatedPackage[]>([]);
  const [deletingReplyId,setDeletingReplyId] = useState<string|null>(null);
  const [demoFile,setDemoFile] = useState<File|null>(null);
  const [demoBusy,setDemoBusy] = useState(false);
  const [demoNotice,setDemoNotice] = useState("");
  const [individualRecipient,setIndividualRecipient] = useState("Richolm András");
  const [individualEntries,setIndividualEntries] = useState<IndividualEntry[]>([]);
  const [individualBusy,setIndividualBusy] = useState(false);
  const [individualNotice,setIndividualNotice] = useState("");
  const [individualUploading,setIndividualUploading] = useState<string|null>(null);

  const token = useCallback(async()=> {
    const {data} = await createClient().auth.getSession();
    return data.session?.access_token || "";
  },[]);

  const load = useCallback(async()=>{
    const access = await token();
    if(!access){setError("Jelentkezz be admin fiókkal.");return;}
    const headers={Authorization:`Bearer ${access}`};
    const [res,repliesRes,individualRes] = await Promise.all([
      fetch("/api/voice-packages",{headers}),
      fetch("/api/voice-packages/replies",{headers,cache:"no-store"}),
      fetch("/api/individual-voice",{headers,cache:"no-store"})
    ]);
    const body = await res.json();
    if(!res.ok){setError(res.status===401?"Ehhez admin jogosultság szükséges.":body.error||"Hiba történt.");return;}
    setItems(body.packages||[]);
    if(repliesRes.ok){
      const replyBody=await repliesRes.json();
      setReplies(replyBody.replies||[]);
    } else {
      setError("A hangüzenet-válaszok betöltése nem sikerült.");
    }
    if(individualRes.ok){
      const individualBody=await individualRes.json();
      setIndividualEntries(individualBody.messages||[]);
    } else {
      setIndividualNotice("Az egyedi QR-kódok listája nem tölthető be.");
    }
  },[token]);

  useEffect(()=>{void load()},[load]);

  async function submit(e:React.FormEvent){
    e.preventDefault();setError("");
    if(!file){setError("Válassz ki egy hangfájlt.");return;}
    setBusy(true);
    try{
      const access=await token();
      const form=new FormData();form.set("title",title);form.set("audio",file);
      const res=await fetch("/api/voice-packages",{method:"POST",headers:{Authorization:`Bearer ${access}`},body:form});
      const body=await res.json();
      if(!res.ok)throw new Error(body.error||"A csomag létrehozása nem sikerült.");
      setCreatedPackages(current=>[...current,body]);setFile(null);setTitle("Karácsonyi üzenet");await load();
    }catch(err){setError(err instanceof Error?err.message:"Ismeretlen hiba");}
    finally{setBusy(false);}
  }

  async function uploadDemo(e:React.FormEvent){
    e.preventDefault();
    setDemoNotice("");
    if(!demoFile){setDemoNotice("Válassz ki egy MP3-fájlt.");return;}
    setDemoBusy(true);
    try{
      const access=await token();
      if(!access)throw new Error("Jelentkezz be admin fiókkal.");
      const form=new FormData();
      form.set("audio",demoFile);
      const res=await fetch("/api/voice-demo",{method:"POST",headers:{Authorization:`Bearer ${access}`},body:form});
      const body=await res.json();
      if(!res.ok)throw new Error(body.error||"A feltöltés nem sikerült.");
      setDemoNotice("A bemutatóhang frissült. A publikus link változatlan maradt: https://vallalhatatlan.online/karacsony-bemutato");
      setDemoFile(null);
    }catch(err){
      setDemoNotice(err instanceof Error?err.message:"A feltöltés nem sikerült.");
    }finally{
      setDemoBusy(false);
    }
  }

  async function createIndividualMessage(e:React.FormEvent){
    e.preventDefault();
    setIndividualNotice("");
    const recipientName=individualRecipient.trim();
    if(!recipientName){setIndividualNotice("Add meg a címzett nevét.");return;}
    setIndividualBusy(true);
    try{
      const access=await token();
      if(!access)throw new Error("Jelentkezz be admin fiókkal.");
      const res=await fetch("/api/individual-voice",{
        method:"POST",
        headers:{Authorization:`Bearer ${access}`,"Content-Type":"application/json"},
        body:JSON.stringify({recipientName})
      });
      const body=await res.json();
      if(!res.ok)throw new Error(body.error||"Az egyedi QR létrehozása nem sikerült.");
      setIndividualEntries(current=>[body.message,...current]);
      setIndividualNotice("Elkészült az egyedi QR-kód. Kinyomtathatod, a hangüzenetet később is feltöltheted.");
    }catch(err){
      setIndividualNotice(err instanceof Error?err.message:"Az egyedi QR létrehozása nem sikerült.");
    }finally{
      setIndividualBusy(false);
    }
  }

  async function uploadIndividualAudio(entry:IndividualEntry,file:File){
    setIndividualNotice("");
    setIndividualUploading(entry.token);
    try{
      const access=await token();
      if(!access)throw new Error("Jelentkezz be admin fiókkal.");
      const form=new FormData();
      form.set("audio",file);
      const res=await fetch("/api/individual-voice/"+encodeURIComponent(entry.token),{
        method:"POST",
        headers:{Authorization:`Bearer ${access}`},
        body:form
      });
      const body=await res.json();
      if(!res.ok)throw new Error(body.error||"A hangüzenet feltöltése nem sikerült.");
      setIndividualEntries(current=>current.map(item=>item.token===entry.token?body.message:item));
      setIndividualNotice("A hangüzenet feltöltve. A QR-kód mostantól közvetlenül a lejátszóhoz vezet.");
    }catch(err){
      setIndividualNotice(err instanceof Error?err.message:"A hangüzenet feltöltése nem sikerült.");
    }finally{
      setIndividualUploading(null);
    }
  }

  function printIndividualCards(){
    document.body.classList.add("print-individual-voice");
    window.addEventListener("afterprint",()=>document.body.classList.remove("print-individual-voice"),{once:true});
    window.print();
  }

  async function markListened(replyId:string){
    setError("");
    try{
      const access=await token();
      const res=await fetch(`/api/voice-packages/replies/${replyId}`,{
        method:"PATCH",
        headers:{Authorization:`Bearer ${access}`}
      });
      const body=await res.json();
      if(!res.ok)throw new Error(body.error||"Az állapot módosítása nem sikerült.");
      await load();
    }catch(err){
      setError(err instanceof Error?err.message:"Az állapot módosítása nem sikerült.");
    }
  }

  async function deleteReply(reply:ReplyRow){
    const serial=reply.package?.serial_number;
    const label=serial ? "#"+String(serial).padStart(3,"0") : "ehhez az ajándékhoz";
    const confirmed=window.confirm(
      "Végleg törlöd a "+label+" tartozó hangválaszt? A hangfájl és a válaszrekord is törlődik, az ajándék újra válaszolható lesz."
    );
    if(!confirmed)return;

    setError("");
    setDeletingReplyId(reply.id);
    try{
      const access=await token();
      const res=await fetch(`/api/voice-packages/replies/${reply.id}`,{
        method:"DELETE",
        headers:{Authorization:`Bearer ${access}`}
      });
      const body=await res.json();
      if(!res.ok)throw new Error(
        body.error==="storage_delete_failed"
          ? "A hangfájl törlése nem sikerült. A válaszrekordot nem töröltük."
          : body.error==="row_delete_failed"
            ? "A hangfájl törlődött, de az adatbázisrekord törlése nem sikerült."
            : body.error||"A válasz törlése nem sikerült."
      );
      await load();
    }catch(err){
      setError(err instanceof Error?err.message:"A válasz törlése nem sikerült.");
    }finally{
      setDeletingReplyId(null);
    }
  }

  async function downloadQr(url:string,name:string){
    const data = `https://api.qrserver.com/v1/create-qr-code/?size=900x900&margin=24&data=${encodeURIComponent(url)}`;
    const a=document.createElement("a");a.href=data;a.target="_blank";a.rel="noreferrer";a.download=`vallalhatatlan-${name}-qr.png`;a.click();
  }

  return <main className="min-h-screen bg-[#090b09] text-[#edf1ea] p-5 md:p-10">
    <div className="max-w-5xl mx-auto">
      <header className="flex flex-wrap justify-between items-end gap-4 mb-8">
        <div><div className="text-3xl italic" style={{fontFamily:"Georgia,serif"}}>Vállalhatatlan / ADMIN</div><h1 className="text-2xl font-semibold mt-5">Hangüzenet-csomagok</h1><p className="text-sm text-white/55 mt-1">Egyedi hozzáférési linkek és QR-kódok kezelése.</p></div>
        <button onClick={()=>void load()} className="border border-white/25 rounded-xl px-4 py-2 text-sm">Frissítés</button>
      </header>
      <section className="mb-8 rounded-2xl border border-[#a7c39d]/35 bg-white/[.025] p-5 md:p-7">
        <div className="mb-5">
          <h2 className="text-lg font-semibold">Egyedi QR · hangüzenet későbbi feltöltéssel</h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/55">
            A QR-kódot most létrehozhatod és kinyomtathatod. A hangfájlt később ugyanitt töltheted fel.
            Ez a külön rendszer nem foglal csomagsorszámot, és nem módosítja a számozott ajándékokat.
          </p>
        </div>
        <form onSubmit={createIndividualMessage} className="flex flex-col gap-3 sm:flex-row">
          <label className="sr-only" htmlFor="individual-recipient">Címzett neve</label>
          <input
            id="individual-recipient"
            value={individualRecipient}
            onChange={e=>setIndividualRecipient(e.target.value)}
            maxLength={120}
            placeholder="Címzett neve"
            className="min-w-0 flex-1 rounded-lg border border-white/20 bg-black/40 p-3 outline-none focus:border-white/60"
          />
          <button type="submit" disabled={individualBusy} className="rounded-xl bg-[#e5eee0] px-5 py-3 font-semibold text-black disabled:opacity-50">
            {individualBusy?"Létrehozás…":"Egyedi QR létrehozása"}
          </button>
        </form>
        {individualNotice&&<p role="status" className="mt-4 text-sm text-white/75">{individualNotice}</p>}
        {individualEntries.length>0&&(
          <>
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-5 print:hidden">
              <div>
                <h3 className="font-semibold">Egyedi üzenetek</h3>
                <p className="mt-1 text-xs text-white/50">{individualEntries.length} létrehozott QR-kód</p>
              </div>
              <button type="button" onClick={printIndividualCards} className="rounded-lg bg-[#e5eee0] px-4 py-2.5 text-sm font-semibold text-black">
                Egyedi QR-kártyák nyomtatása
              </button>
            </div>
            <div id="individual-voice-print-sheet" className="mt-5">
              <div className="individual-qr-grid grid grid-cols-1 justify-items-center gap-4 sm:grid-cols-2 md:grid-cols-3 md:justify-items-start">
                {individualEntries.map(entry=>{
                  const qrSrc=`https://api.qrserver.com/v1/create-qr-code/?size=480x480&margin=12&data=${encodeURIComponent(entry.url)}`;
                  return <article key={entry.token} className="individual-qr-card flex min-h-[310px] w-full max-w-[220px] flex-col items-center justify-between border border-black/15 bg-[#fbfcf8] px-5 py-5 text-center text-[#111510] shadow-sm">
                    <div className="w-full">
                      <div className="flex items-center justify-between border-b border-black/15 pb-2 text-[8px] font-semibold tracking-[.19em] text-black/55">
                        <span>VÁLLALHATATLAN</span><span>HANGÜZENET</span>
                      </div>
                      <p className="mt-4 text-[8px] font-medium tracking-[.2em] text-black/45">SZEMÉLYES ÜZENET</p>
                      <p className="mt-2 text-[19px] font-semibold leading-tight" style={{fontFamily:"Georgia,serif"}}>{entry.recipientName}</p>
                    </div>
                    <img src={qrSrc} alt={`Személyes QR-kód: ${entry.recipientName}`} className="individual-qr-image my-3 h-40 w-40 bg-white p-1.5"/>
                    <div className="w-full border-t border-black/15 pt-2">
                      <p className="text-[8px] font-semibold tracking-[.2em]">OLVASD BE A KAMERÁDDAL</p>
                      <p className="mt-1 text-[7px] tracking-[.12em] text-black/45">vallalhatatlan.online</p>
                    </div>
                  </article>;
                })}
              </div>
            </div>
            <div className="mt-5 space-y-3 print:hidden">
              {individualEntries.map(entry=>(
                <div key={entry.token} className="flex flex-col gap-3 rounded-xl border border-white/10 p-4 md:flex-row md:items-center md:justify-between">
                  <div className="min-w-0">
                    <div className="font-semibold">{entry.recipientName}</div>
                    <a href={entry.url} target="_blank" rel="noreferrer" className="mt-1 block truncate text-xs text-white/45 underline">{entry.url}</a>
                    <p className="mt-1 text-xs text-white/55">{entry.audioReady?"Hangüzenet feltöltve":"A hangüzenet még nincs feltöltve"} · {new Date(entry.createdAt).toLocaleString("hu-HU")}</p>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <label className="cursor-pointer rounded-lg border border-white/25 px-3 py-2 text-xs text-white/80 hover:bg-white/10">
                      {individualUploading===entry.token?"Feltöltés…":entry.audioReady?"Hang cseréje":"Hang feltöltése"}
                      <input
                        type="file"
                        accept="audio/mpeg,audio/mp3,audio/mp4,audio/x-m4a,audio/aac,.mp3,.m4a,.aac"
                        disabled={individualUploading===entry.token}
                        className="hidden"
                        onChange={e=>{const selected=e.currentTarget.files?.[0];e.currentTarget.value="";if(selected)void uploadIndividualAudio(entry,selected);}}
                      />
                    </label>
                    <button type="button" onClick={()=>void downloadQr(entry.url,entry.recipientName.toLowerCase().replace(/[^a-z0-9]+/g,"-"))} className="rounded-lg border border-white/25 px-3 py-2 text-xs text-white/80 hover:bg-white/10">
                      QR letöltése
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
        <style jsx global>{`
          @media print {
            body.print-individual-voice * { visibility: hidden !important; }
            body.print-individual-voice #voice-package-print-sheet,
            body.print-individual-voice #voice-package-print-sheet * { visibility: hidden !important; }
            body.print-individual-voice #individual-voice-print-sheet,
            body.print-individual-voice #individual-voice-print-sheet * { visibility: visible !important; }
            body.print-individual-voice #individual-voice-print-sheet {
              position: absolute !important; left: 0 !important; top: 0 !important;
              width: 100% !important; margin: 0 !important; padding: 0 !important;
              background: #fff !important;
            }
            body.print-individual-voice #individual-voice-print-sheet .individual-qr-grid {
              display: grid !important; grid-template-columns: repeat(3, 58mm) !important;
              justify-content: center !important; align-content: start !important; gap: 5mm 4mm !important;
            }
            body.print-individual-voice #individual-voice-print-sheet .individual-qr-card {
              display: flex !important; width: 58mm !important; min-width: 58mm !important;
              max-width: 58mm !important; height: 82mm !important; min-height: 82mm !important;
              max-height: 82mm !important; padding: 3.5mm !important; border: .25mm solid #222 !important;
              border-radius: 2mm !important; box-shadow: none !important; break-inside: avoid !important;
              page-break-inside: avoid !important; background: #fff !important; color: #111 !important;
            }
            body.print-individual-voice #individual-voice-print-sheet .individual-qr-card * { color: #111 !important; }
            body.print-individual-voice #individual-voice-print-sheet .individual-qr-image {
              width: 41mm !important; height: 41mm !important; margin-top: 2mm !important;
              margin-bottom: 2mm !important; padding: 1mm !important;
            }
          }
        `}</style>
      </section>
      <section className="border border-white/15 rounded-2xl p-5 md:p-7 mb-8 bg-white/[.025]">
        <h2 className="text-lg font-semibold">Reklám-bemutató hang</h2>
        <p className="mt-2 mb-4 text-sm leading-relaxed text-white/55">
          Külön publikus lejátszóoldal. A feltöltés Vercel Blobba kerül, nem hoz létre csomagot, QR-kódot vagy sorszámot.
        </p>
        <form onSubmit={uploadDemo}>
          <label className="block text-xs text-white/60 mb-2">Bemutatóhang (MP3, max. 50 MB)</label>
          <input type="file" accept="audio/mpeg,audio/mp3,.mp3" onChange={e=>setDemoFile(e.target.files?.[0]||null)} className="block w-full text-sm text-white/70 file:mr-4 file:rounded-lg file:border-0 file:bg-[#e5eee0] file:px-4 file:py-2 file:text-black"/>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button type="submit" disabled={demoBusy||!demoFile} className="rounded-xl bg-[#e5eee0] text-black font-semibold px-5 py-3 disabled:opacity-50">
              {demoBusy?"Feltöltés…":"Bemutatóhang feltöltése / cseréje"}
            </button>
            <a href="/karacsony-bemutato" target="_blank" rel="noreferrer" className="border border-white/25 rounded-xl px-4 py-3 text-sm text-white/80 hover:bg-white/10">
              Publikus bemutató megnyitása
            </a>
          </div>
          {demoNotice&&<p role="status" className="mt-4 text-sm text-white/75">{demoNotice}</p>}
          <p className="mt-3 text-xs text-white/45">Állandó reklámlink: https://vallalhatatlan.online/karacsony-bemutato</p>
        </form>
      </section>
      <form onSubmit={submit} className="border border-white/15 rounded-2xl p-5 md:p-7 mb-8 bg-white/[.025]">
        <h2 className="text-lg font-semibold mb-5">Új csomag</h2>
        <label className="block text-xs text-white/60 mb-2">Csomag címe</label>
        <input value={title} onChange={e=>setTitle(e.target.value)} maxLength={120} className="w-full bg-black/40 border border-white/20 rounded-lg p-3 mb-4 outline-none focus:border-white/60"/>
        <label className="block text-xs text-white/60 mb-2">Hangfájl (MP3, M4A vagy AAC, max. 50 MB)</label>
        <input type="file" accept="audio/mpeg,audio/mp3,audio/mp4,audio/x-m4a,audio/aac,.mp3,.m4a,.aac" onChange={e=>setFile(e.target.files?.[0]||null)} className="block w-full text-sm text-white/70 file:mr-4 file:rounded-lg file:border-0 file:bg-[#e5eee0] file:px-4 file:py-2 file:text-black"/>
        {error&&<p role="alert" className="text-sm text-red-300 mt-4">{error}</p>}
        <button disabled={busy} className="mt-6 rounded-xl bg-[#e5eee0] text-black font-semibold px-5 py-3 disabled:opacity-50">{busy?"Feltöltés...":"Csomag létrehozása és QR generálása"}</button>
      </form>
      {createdPackages.length>0&&<section className="border border-[#a7c39d]/50 rounded-2xl p-5 mb-8">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 print:hidden">
          <div>
            <h2 className="font-semibold">Nyomtatható QR-kártyák</h2>
            <p className="mt-1 text-xs text-white/55">Az ezen a munkameneten belül létrehozott csomagok egy közös nyomtatási íven.</p>
          </div>
          <button type="button" onClick={()=>window.print()} className="rounded-lg bg-[#e5eee0] px-4 py-2.5 text-sm font-semibold text-black hover:bg-white">
            Kártyák nyomtatása
          </button>
        </div>

        <div id="voice-package-print-sheet">
          <div className="qr-print-grid grid grid-cols-1 justify-items-center gap-4 sm:grid-cols-2 md:grid-cols-3 md:justify-items-start">
            {createdPackages.map(entry=>{
              const serial=String(entry.package.serial_number).padStart(3,"0");
              const qrSrc=`https://api.qrserver.com/v1/create-qr-code/?size=480x480&margin=12&data=${encodeURIComponent(entry.url)}`;
              return <article key={entry.package.id} className="qr-print-card flex min-h-[310px] w-full max-w-[220px] flex-col items-center justify-between border border-black/15 bg-[#fbfcf8] px-5 py-5 text-center text-[#111510] shadow-sm">
                <div className="w-full">
                  <div className="flex items-center justify-between border-b border-black/15 pb-2 text-[8px] font-semibold tracking-[.19em] text-black/55">
                    <span>VÁLLALHATATLAN</span>
                    <span>HANGÜZENET</span>
                  </div>
                  <p className="mt-4 text-[8px] font-medium tracking-[.2em] text-black/45">CSOMAG SORSZÁMA</p>
                  <p className="mt-1 text-[31px] font-semibold leading-none tracking-[.04em]" style={{fontFamily:"Georgia,serif"}}>#{serial}</p>
                  <p className="mx-auto mt-2 max-w-[170px] text-[10px] leading-snug text-black/65">{entry.package.title}</p>
                </div>
                <img src={qrSrc} alt={`QR-kód a ${serial} sorszámú csomaghoz`} className="qr-print-image my-3 h-40 w-40 bg-white p-1.5"/>
                <div className="w-full border-t border-black/15 pt-2">
                  <p className="text-[8px] font-semibold tracking-[.2em]">OLVASD BE A KAMERÁDDAL</p>
                  <p className="mt-1 text-[7px] tracking-[.12em] text-black/45">vallalhatatlan.online</p>
                </div>
              </article>;
            })}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2 print:hidden">
          {createdPackages.map(entry=>{
            const serial=String(entry.package.serial_number).padStart(3,"0");
            return <button key={entry.package.id} type="button" onClick={()=>void downloadQr(entry.url,serial)} className="border border-white/25 rounded-lg px-3 py-2 text-xs text-white/75 hover:bg-white/10">
              QR letöltése · #{serial}
            </button>;
          })}
        </div>
        <style jsx global>{`
          @media print {
            @page { size: A4 portrait; margin: 10mm; }
            html, body { background: #fff !important; }
            body * { visibility: hidden !important; }
            #voice-package-print-sheet,
            #voice-package-print-sheet * { visibility: visible !important; }
            #voice-package-print-sheet {
              position: absolute !important;
              left: 0 !important;
              top: 0 !important;
              width: 100% !important;
              margin: 0 !important;
              padding: 0 !important;
              background: #fff !important;
            }
            #voice-package-print-sheet .qr-print-grid {
              display: grid !important;
              grid-template-columns: repeat(3, 58mm) !important;
              justify-content: center !important;
              align-content: start !important;
              gap: 5mm 4mm !important;
            }
            #voice-package-print-sheet .qr-print-card {
              display: flex !important;
              width: 58mm !important;
              min-width: 58mm !important;
              max-width: 58mm !important;
              height: 82mm !important;
              min-height: 82mm !important;
              max-height: 82mm !important;
              padding: 3.5mm !important;
              border: .25mm solid #222 !important;
              border-radius: 2mm !important;
              box-shadow: none !important;
              break-inside: avoid !important;
              page-break-inside: avoid !important;
              background: #fff !important;
              color: #111 !important;
            }
            #voice-package-print-sheet .qr-print-card * {
              color: #111 !important;
            }
            #voice-package-print-sheet .qr-print-image {
              width: 41mm !important;
              height: 41mm !important;
              margin-top: 2mm !important;
              margin-bottom: 2mm !important;
              padding: 1mm !important;
            }
          }
        `}</style>
      </section>}
      <section className="border border-white/15 rounded-2xl overflow-hidden">
        <div className="p-5 border-b border-white/10 flex justify-between"><h2 className="font-semibold">Csomagok</h2><span className="text-xs text-white/50">{items.length} db</span></div>
        {items.length===0?<p className="p-6 text-sm text-white/50">Még nincs létrehozott csomag.</p>:<div className="divide-y divide-white/10">{items.map(item=><div key={item.id} className="p-4 flex flex-wrap items-center justify-between gap-3"><div><div className="font-semibold">{String(item.serial_number).padStart(3,"0")} · {item.title}</div><div className="text-xs text-white/45 mt-1">{new Date(item.created_at).toLocaleString("hu-HU")} · {item.status==="active"?"Aktív":"Archivált"}</div></div><span className="text-xs rounded-full border border-white/20 px-3 py-1">{item.status}</span></div>)}</div>}
      </section>
      <section className="border border-white/15 rounded-2xl overflow-hidden mt-8">
        <div className="p-5 border-b border-white/10 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold">Visszaüzenetek</h2>
            <p className="mt-1 text-xs text-white/45">A csomag címzettjeitől érkező privát hangfelvételek.</p>
          </div>
          <span className="text-xs text-white/55">{replies.filter(reply=>reply.status==="new").length} új · {replies.length} összesen</span>
        </div>
        {replies.length===0 ? (
          <p className="p-6 text-sm text-white/50">Még nem érkezett visszaüzenet.</p>
        ) : (
          <div className="divide-y divide-white/10">
            {replies.map(reply=>(
              <article key={reply.id} className="p-4 md:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="font-semibold">
                      {reply.package
                        ? String(reply.package.serial_number).padStart(3,"0")+" · "+reply.package.title
                        : "Ismeretlen csomag"}
                    </div>
                    <div className="mt-1 text-xs text-white/45">
                      {new Date(reply.created_at).toLocaleString("hu-HU")} · {Math.floor(reply.duration_seconds/60)}:{String(reply.duration_seconds%60).padStart(2,"0")} · {(reply.file_size_bytes/1024).toFixed(0)} KB
                    </div>
                  </div>
                  <span className={reply.status==="new"?"rounded-full border border-white/50 px-3 py-1 text-[10px] tracking-wide":"rounded-full border border-white/15 px-3 py-1 text-[10px] tracking-wide text-white/45"}>
                    {reply.status==="new"?"ÚJ":reply.status==="listened"?"MEGHALLGATVA":"ARCHIVÁLVA"}
                  </span>
                </div>
                {reply.audio_url ? (
                  <audio controls preload="none" src={reply.audio_url} className="mt-4 w-full"/>
                ) : (
                  <p className="mt-4 text-xs text-amber-200/80">A lejátszási link nem készült el. Frissítsd a listát.</p>
                )}
                <div className="mt-3 flex flex-wrap gap-2">
                  {reply.status==="new" && (
                    <button
                      type="button"
                      onClick={()=>void markListened(reply.id)}
                      className="border border-white/30 px-3 py-2 text-xs text-white/80 hover:bg-white/10"
                    >
                      Meghallgattam
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={deletingReplyId===reply.id}
                    onClick={()=>void deleteReply(reply)}
                    className="border border-red-300/40 px-3 py-2 text-xs text-red-200/90 hover:bg-red-300/10 disabled:opacity-50"
                  >
                    {deletingReplyId===reply.id?"Törlés…":"Válasz törlése"}
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  </main>;
}