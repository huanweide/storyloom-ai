"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { GameItem } from "@/core/game/types";
import { notifyLedgerChanged } from "@/core/game/ledger-bus";

type Stock = {sessionId:string;gear:GameItem[];revision:number};
const endpoint="/api/game/world/workshop";

export function useWorkshopWardrobe(sessionId:string,active:boolean) {
  const [gear,setGear]=useState<GameItem[]>([]);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const stock=useRef<Stock|null>(null);
  const seq=useRef(0);
  const saving=useRef(false);
  const accept=useCallback((data:Stock)=>{
    if (!Array.isArray(data?.gear) || !Number.isSafeInteger(data.revision)) return false;
    stock.current={sessionId,gear:data.gear,revision:data.revision};
    setGear(data.gear);
    return true;
  },[sessionId]);

  const refresh=useCallback(async()=>{
    if (!active || !sessionId) return;
    const current=++seq.current;
    try {
      const res=await fetch(endpoint+"?sessionId="+encodeURIComponent(sessionId),{cache:"no-store"});
      const data=await res.json();
      if (current!==seq.current) return;
      if (!res.ok || !accept(data)) throw Error(data?.error||"工坊账目未能读取。");
      setError("");
    } catch(e) {
      if (current===seq.current) setError(e instanceof Error?e.message:"工坊账目未能读取。");
    }
  },[sessionId,active,accept]);
  useEffect(()=>{
    stock.current=null;
    setGear([]); setError("");
    void refresh();
    return ()=>{seq.current++};
  },[refresh]);

  const change=useCallback(async(id:string,equip:boolean)=>{
    if (!active || !sessionId || saving.current) return false;
    const before=stock.current;
    if (!before || before.sessionId!==sessionId || !before.gear.some(i=>i.craft?.id===id)) {
      await refresh();
      setError("衣物清单已更新，请重新选择。");
      return false;
    }
    saving.current=true;
    setBusy(true); setError("");
    const current=++seq.current;
    try {
      const res=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({sessionId,revision:before.revision,id,op:equip?"equip":"unequip"})});
      const data=await res.json();
      if (current!==seq.current) return false;
      if (!res.ok || data.error) throw Error(data?.error||"换装失败。");
      if (!accept(data)) await refresh();
      notifyLedgerChanged("attire");
      return true;
    } catch(e) {
      if (current===seq.current) {
        await refresh();
        setError(e instanceof Error?e.message:"换装失败。");
      }
      return false;
    } finally { saving.current=false; setBusy(false); }
  },[active,sessionId,refresh,accept]);
  return {gear,error,busy,refresh,change};
}
