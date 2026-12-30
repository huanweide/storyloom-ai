"use client";

import {useState} from "react";
import {wishAcknowledgment} from "@/core/game/world-wish-data";

export function WorldWish({sagaId,sessionId}:{sagaId:string;sessionId:string|null}){
  const [open,setOpen]=useState(false);
  const [text,setText]=useState("");
  const [files,setFiles]=useState<File[]>([]);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  async function submit(){
    if(!sessionId || busy || !(text.trim() || files.length)) return;
    setBusy(true);
    setMessage("");
    try{
      if(files.length>24 || files.reduce((total,file)=>total+file.size,0)>320000) throw Error("愿笺过长，请分开写。");
      const sources=await Promise.all(files.map(file=>file.text()));
      const response=await fetch("/api/game/world/wish",{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({sessionId,sagaId,action:"entrust",text,files:sources}),
      });
      const result=await response.json();
      if(!response.ok || !result.ok) throw Error(result.error||"愿笺未收妥，请重试。");
      setMessage(wishAcknowledgment);
      setText("");
      setFiles([]);
      setOpen(false);
    }catch(e){
      setMessage(e instanceof Error?e.message:"愿笺未收妥，请重试。");
    }finally{setBusy(false);}
  }
  return <div className="mt-2 min-w-0 text-xs">
    <button type="button" disabled={!sessionId||busy} aria-expanded={open}
      className="rounded border border-[var(--nv-creative)]/50 px-3 py-1 font-serif tracking-wider text-[var(--nv-creative)] disabled:opacity-50"
      onClick={()=>{setOpen(!open); setMessage("");}}>许愿</button>
    {open && <div className="mt-2 max-h-[42dvh] space-y-2 overflow-y-auto">
      <textarea aria-label="详细愿望" rows={4} value={text} disabled={busy} onChange={e=>setText(e.target.value)}
        placeholder="写下你的详细愿望。可写姓名、身份、势力、来历、外貌、关系、境界、已会的功法、随身物品与用途，以及想在何时何地相遇。"
        className="block w-full resize-y rounded border border-[var(--nv-border-2)] bg-[var(--nv-surface-1)] p-2 text-sm leading-6 text-[var(--nv-text-primary)]"/>
      <div className="flex flex-wrap items-center gap-3">
        <label className="cursor-pointer text-[var(--nv-creative)]">
          附上卡片{files.length?" · "+files.length:""}
          <input className="sr-only" type="file" multiple accept=".md,.txt,.json" disabled={busy}
            onChange={e=>setFiles(Array.from(e.currentTarget.files||[]))}/>
        </label>
        {files.length>0 && <button type="button" disabled={busy} onClick={()=>setFiles([])}>撤下</button>}
        <button type="button" className="ml-auto rounded bg-[var(--nv-creative)] px-4 py-2 text-white disabled:opacity-50"
          disabled={busy || (!text.trim() && !files.length)} onClick={()=>void submit()}>{busy?"寄愿中…":"寄愿"}</button>
      </div>
    </div>}
    {message && <p role="status" className="mt-2 break-words leading-5 text-[var(--nv-text-primary)]">{message}</p>}
  </div>;
}
