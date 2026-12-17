"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/browser";

type PackageRow = { id:string; serial_number:number; title:string; status:string; created_at:string; qrUrl:string|null };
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
type IndividualEntry = {
  token:string;
  recipientName:string;
  url:string;
  createdAt:string;
  audioReady:boolean;
  serialNumber:number;
};

export default function VoicePackagesAdmin() {
  const [items,setItems] = useState<PackageRow[]>([]);
  const [replies,setReplies] = useState<ReplyRow[]>([]);
  const [title,setTitle] = useState("Karácsonyi üzenet");
  const [file,setFile] = useState<File|null>(null);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [printOnlyQrKey,setPrintOnlyQrKey] = useState<string|null>(null);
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
    let packageRows:PackageRow[]=body.packages||[];
    if(packageRows.some(item=>item.status==="active"&&!item.qrUrl)){
      const qrRes=await fetch("/api/voice-packages/qr",{method:"POST",headers});
      if(qrRes.ok){
        const qrBody=await qrRes.json();
        packageRows=qrBody.packages||packageRows;
      }else{
        const qrBody=await qrRes.json().catch(()=>({}));
        setError(qrBody.error||"A csomagok QR-kódjainak létrehozása nem sikerült.");
      }
    }
    setItems(packageRows);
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
      setFile(null);setTitle("Karácsonyi üzenet");await load();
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
      await load();
      setIndividualNotice("Elkészült az egyedi QR-kód. A közös csomaglistában már letölthető és nyomtatható.");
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
      setIndividualEntries(current=>current.map(item=>item.token===entry.token?{...body.message,serialNumber:item.serialNumber}:item));
      setIndividualNotice("A hangüzenet feltöltve. A QR-kód mostantól közvetlenül a lejátszóhoz vezet.");
    }catch(err){
      setIndividualNotice(err instanceof Error?err.message:"A hangüzenet feltöltése nem sikerült.");
    }finally{
      setIndividualUploading(null);
    }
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

  async function downloadQrCard(entry:{url:string;serialLabel:string;name:string;kind:"package"|"individual"}){
    const qrUrl="https://api.qrserver.com/v1/create-qr-code/?size=600x600&margin=18&data="+encodeURIComponent(entry.url);
    try{
      const response=await fetch(qrUrl);
      if(!response.ok)throw new Error("QR letöltési hiba");
      const qrBlob=await response.blob();
      const qrImage=await createImageBitmap(qrBlob);
      const canvas=document.createElement("canvas");
      canvas.width=696;
      canvas.height=984;
      const context=canvas.getContext("2d");
      if(!context)throw new Error("A kártya vászna nem érhető el.");

      context.fillStyle="#fbfcf8";
      context.fillRect(0,0,canvas.width,canvas.height);
      context.strokeStyle="#222";
      context.lineWidth=2;
      context.strokeRect(10,10,676,964);

      context.fillStyle="#555";
      context.textAlign="left";
      context.font="600 12px Arial,Helvetica,sans-serif";
      context.fillText("VÁLLALHATATLAN",48,60);
      context.textAlign="right";
      context.fillText("HANGÜZENET",648,60);
      context.strokeStyle="#ccc";
      context.lineWidth=1;
      context.beginPath();
      context.moveTo(48,82);
      context.lineTo(648,82);
      context.stroke();

      context.textAlign="center";
      context.fillStyle="#555";
      context.font="500 12px Arial,Helvetica,sans-serif";
      context.fillText(entry.kind==="individual"?"SZEMÉLYES ÜZENET":"CSOMAG SORSZÁMA",348,142);

      context.fillStyle="#111";
      context.font="600 42px Georgia,serif";
      context.fillText(entry.serialLabel,348,208);

      context.font="600 24px Arial,Helvetica,sans-serif";
      const words=entry.name.split(/\s+/);
      const lines:string[]=[];
      let line="";
      for(const word of words){
        const candidate=line?line+" "+word:word;
        if(context.measureText(candidate).width>590&&line){
          lines.push(line);
          line=word;
        }else{
          line=candidate;
        }
      }
      if(line)lines.push(line);
      const visibleLines=lines.slice(0,2);
      visibleLines.forEach((value,index)=>context.fillText(value,348,258+index*32,590));

      context.drawImage(qrImage,98,330,500,500);
      context.strokeStyle="#ddd";
      context.beginPath();
      context.moveTo(48,874);
      context.lineTo(648,874);
      context.stroke();

      context.fillStyle="#111";
      context.font="600 12px Arial,Helvetica,sans-serif";
      context.fillText("OLVASD BE A KAMERÁDDAL",348,910);
      context.fillStyle="#666";
      context.font="10px Arial,Helvetica,sans-serif";
      context.fillText("vallalhatatlan.online",348,936);

      const image=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/png"));
      if(!image)throw new Error("A kártyakép nem készíthető el.");
      const objectUrl=URL.createObjectURL(image);
      const safeName=(entry.serialLabel+"-"+entry.name).toLowerCase().replace(/[^a-z0-9-]+/g,"-");
      const a=document.createElement("a");
      a.href=objectUrl;
      a.download="vallalhatatlan-"+safeName+"-kartya.png";
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(()=>URL.revokeObjectURL(objectUrl),30000);
      qrImage.close();
    }catch{
      window.open(qrUrl,"_blank","noopener,noreferrer");
    }
  }

  function printQrCards(key?:string){
    setPrintOnlyQrKey(key||null);
    document.body.classList.add("print-package-qr");
    window.addEventListener("afterprint",()=>{
      document.body.classList.remove("print-package-qr");
      setPrintOnlyQrKey(null);
    },{once:true});
    window.setTimeout(async()=>{
      const sheet=document.getElementById("package-qr-print-sheet");
      const images=Array.from(sheet?.querySelectorAll("img")||[]);
      await Promise.all(images.map(image=>image.complete
        ? Promise.resolve()
        : new Promise<void>(resolve=>{
            image.onload=()=>resolve();
            image.onerror=()=>resolve();
          })
      ));
      window.print();
    },100);
  }

  const qrEntries = [
    ...items.map(item=>({
      key:"package-"+item.id,
      kind:"package" as const,
      serialLabel:"#"+String(item.serial_number).padStart(3,"0"),
      name:item.title,
      url:item.qrUrl,
      status:item.status==="active"?"Aktív":"Archivált",
      detail:new Date(item.created_at).toLocaleString("hu-HU")
    })),
    ...individualEntries.map(entry=>({
      key:"individual-"+entry.token,
      kind:"individual" as const,
      serialLabel:"E-"+String(entry.serialNumber).padStart(3,"0"),
      name:entry.recipientName,
      url:entry.url,
      status:entry.audioReady?"Hang feltöltve":"Hang még nincs feltöltve",
      detail:new Date(entry.createdAt).toLocaleString("hu-HU")
    }))
  ];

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
      <section className="border border-white/15 rounded-2xl overflow-hidden">
        <div className="p-5 border-b border-white/10 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold">Csomagok és személyes üzenetek</h2>
            <p className="mt-1 text-xs text-white/45">Minden névhez külön QR-kód, letöltés és nyomtatható kártya.</p>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-white/50">{qrEntries.length} db</span>
            <button type="button" onClick={()=>printQrCards()} disabled={!qrEntries.some(entry=>!!entry.url)} className="rounded-lg bg-[#e5eee0] px-4 py-2.5 text-xs font-semibold text-black disabled:opacity-40 print:hidden">
              Összes QR-kártya nyomtatása
            </button>
          </div>
        </div>
        {qrEntries.length===0 ? (
          <p className="p-6 text-sm text-white/50">Még nincs létrehozott csomag vagy személyes üzenet.</p>
        ) : (
          <div className="divide-y divide-white/10">
            {qrEntries.map(entry=>{
              const qrSrc=entry.url
                ? "https://api.qrserver.com/v1/create-qr-code/?size=240x240&margin=12&data="+encodeURIComponent(entry.url)
                : "";
              const individual=entry.kind==="individual";
              const source=individualEntries.find(item=>item.token===entry.key.replace("individual-",""));
              return (
                <article key={entry.key} className="flex flex-col gap-4 p-4 md:flex-row md:items-center md:justify-between">
                  <div className="flex min-w-0 items-center gap-4">
                    {entry.url ? (
                      <img src={qrSrc} alt={"QR-kód: "+entry.name+", "+entry.serialLabel} className="h-20 w-20 shrink-0 bg-white p-1"/>
                    ) : (
                      <div className="flex h-20 w-20 shrink-0 items-center justify-center border border-white/15 text-[9px] text-white/35">NINCS QR</div>
                    )}
                    <div className="min-w-0">
                      <div className="font-semibold">{entry.serialLabel} · {entry.name}</div>
                      <div className="mt-1 text-xs text-white/45">{entry.status} · {entry.detail}</div>
                      {entry.url&&<a href={entry.url} target="_blank" rel="noreferrer" className="mt-1 block max-w-xl truncate text-[11px] text-white/35 underline">{entry.url}</a>}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {individual&&source&&(
                      <label className="cursor-pointer rounded-lg border border-white/25 px-3 py-2 text-xs text-white/80 hover:bg-white/10">
                        {individualUploading===source.token?"Feltöltés…":source.audioReady?"Hang cseréje":"Hang feltöltése"}
                        <input
                          type="file"
                          accept="audio/mpeg,audio/mp3,audio/mp4,audio/x-m4a,audio/aac,.mp3,.m4a,.aac"
                          disabled={individualUploading===source.token}
                          className="hidden"
                          onChange={e=>{const selected=e.currentTarget.files?.[0];e.currentTarget.value="";if(selected)void uploadIndividualAudio(source,selected);}}
                        />
                      </label>
                    )}
                    <button type="button" disabled={!entry.url} onClick={()=>entry.url&&void downloadQrCard({...entry,url:entry.url})} className="rounded-lg border border-white/25 px-3 py-2 text-xs text-white/80 hover:bg-white/10 disabled:opacity-30">
                      Kártya letöltése
                    </button>
                    <button type="button" disabled={!entry.url} onClick={()=>printQrCards(entry.key)} className="rounded-lg border border-white/25 px-3 py-2 text-xs text-white/80 hover:bg-white/10 disabled:opacity-30">
                      Nyomtatás
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
        <div id="package-qr-print-sheet" aria-hidden="true">
          <div className="package-qr-print-grid">
            {qrEntries.filter(entry=>!!entry.url&&(!printOnlyQrKey||entry.key===printOnlyQrKey)).map(entry=>{
              const qrSrc="https://api.qrserver.com/v1/create-qr-code/?size=480x480&margin=12&data="+encodeURIComponent(entry.url||"");
              const individual=entry.kind==="individual";
              return (
                <article key={entry.key} className="package-qr-print-card">
                  <div className="package-qr-print-header">
                    <span>VÁLLALHATATLAN</span><span>HANGÜZENET</span>
                  </div>
                  <p className="package-qr-print-kind">{individual?"SZEMÉLYES ÜZENET":"CSOMAG SORSZÁMA"}</p>
                  <p className="package-qr-print-serial">{entry.serialLabel}</p>
                  <p className="package-qr-print-name">{entry.name}</p>
                  <img src={qrSrc} alt={"QR-kód: "+entry.name+", "+entry.serialLabel}/>
                  <div className="package-qr-print-footer">
                    <p>OLVASD BE A KAMERÁDDAL</p>
                    <span>vallalhatatlan.online</span>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
        <style jsx global>{`
          #package-qr-print-sheet { display:none; }
          @media print {
            @page { size:A4 portrait; margin:10mm; }
            body.print-package-qr * { visibility:hidden !important; }
            body.print-package-qr #package-qr-print-sheet,
            body.print-package-qr #package-qr-print-sheet * { visibility:visible !important; }
            body.print-package-qr #package-qr-print-sheet {
              display:block !important; position:absolute !important; left:0 !important; top:0 !important;
              width:100% !important; margin:0 !important; padding:0 !important; background:#fff !important;
            }
            body.print-package-qr #package-qr-print-sheet .package-qr-print-grid {
              display:grid !important; grid-template-columns:repeat(3,58mm) !important;
              justify-content:center !important; align-content:start !important; gap:5mm 4mm !important;
            }
            body.print-package-qr #package-qr-print-sheet .package-qr-print-card {
              display:flex !important; width:58mm !important; min-width:58mm !important; max-width:58mm !important;
              height:82mm !important; min-height:82mm !important; max-height:82mm !important;
              padding:3.5mm !important; border:.25mm solid #222 !important; border-radius:2mm !important;
              box-shadow:none !important; break-inside:avoid !important; page-break-inside:avoid !important;
              background:#fff !important; color:#111 !important; align-items:center !important;
              flex-direction:column !important; justify-content:space-between !important; text-align:center !important;
            }
            body.print-package-qr #package-qr-print-sheet .package-qr-print-card * { color:#111 !important; }
            body.print-package-qr #package-qr-print-sheet .package-qr-print-header {
              display:flex !important; width:100% !important; justify-content:space-between !important;
              border-bottom:.2mm solid #ccc !important; padding-bottom:2mm !important;
              font:600 8px Arial,sans-serif !important; letter-spacing:.19em !important;
            }
            body.print-package-qr #package-qr-print-sheet .package-qr-print-kind {
              margin-top:3mm !important; font:500 8px Arial,sans-serif !important; letter-spacing:.2em !important;
            }
            body.print-package-qr #package-qr-print-sheet .package-qr-print-serial {
              margin-top:1mm !important; font:600 27px Georgia,serif !important; line-height:1 !important;
            }
            body.print-package-qr #package-qr-print-sheet .package-qr-print-name {
              margin-top:2mm !important; max-width:48mm !important; font:600 11px Arial,sans-serif !important;
            }
            body.print-package-qr #package-qr-print-sheet .package-qr-print-card img {
              display:block !important; width:41mm !important; height:41mm !important;
              margin:2mm auto !important; padding:1mm !important; background:#fff !important;
            }
            body.print-package-qr #package-qr-print-sheet .package-qr-print-footer {
              width:100% !important; border-top:.2mm solid #ccc !important; padding-top:2mm !important;
            }
            body.print-package-qr #package-qr-print-sheet .package-qr-print-footer p {
              font:600 8px Arial,sans-serif !important; letter-spacing:.2em !important;
            }
            body.print-package-qr #package-qr-print-sheet .package-qr-print-footer span {
              display:block !important; margin-top:1mm !important; font:7px Arial,sans-serif !important;
              letter-spacing:.12em !important;
            }
          }
        `}</style>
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
