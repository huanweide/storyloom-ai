"use client";
import {useEffect,useState} from "react";
import type {Offices} from "@/core/game/cast-world";

export function CastOffices({names,projectId,value,onChange}:{
  names?:string[]; projectId?:string; value:Offices; onChange:(next:Offices)=>void;
}) {
  const [cast,setCast]=useState<string[]>([]);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    if(!projectId) return;
    const abort=new AbortController();
    setFailed(false);
    setCast([]);
    fetch("/api/characters?approved=1&projectId="+encodeURIComponent(projectId),{signal:abort.signal})
      .then(res=>res.json()).then(data=>{
        if(!Array.isArray(data)) throw Error();
        if(!abort.signal.aborted) setCast(data.map(p=>p.name));
      }).catch(()=>{if(!abort.signal.aborted)setFailed(true);});
    return ()=>abort.abort();
  },[projectId]);
  const candidates=Array.from(new Set(names||cast)).filter(Boolean);
  if(failed) return <p role="alert">人物册暂未取到</p>;
  if(!candidates.length) return null;
  return <details className="my-2 rounded-xl border border-[var(--nv-border-2)] p-3 text-xs">
    <summary className="cursor-pointer">安排人选</summary>
    {(["emperor","owner"] as const).map(key=>
      <label key={key} className="mt-2 flex items-center gap-2">
        {key==="emperor"?"皇帝":"楼主"}
        <select className="min-w-0 flex-1 rounded-lg border border-[var(--nv-border-2)] bg-[var(--nv-surface-1)] p-2"
          value={candidates.includes(value[key]||"")?value[key]:""}
          onChange={e=>onChange({...value,[key]:e.target.value})}>
          <option value="">随设定</option>
          {candidates.map(name=><option key={name} value={name}>{name}</option>)}
        </select>
      </label>)}
  </details>;
}
