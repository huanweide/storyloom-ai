"use client";
import {useEffect,useState} from "react";
import {notifyLedgerChanged} from "@/core/game/ledger-bus";
import {OathSummary,type WrittenOath} from "./OathForm";
import style from "./CaptiveCard.module.css";

type Ledger={oaths:WrittenOath[];me:string;names:string[]};
export function OathJournal({session}:{session:string}){
 const [data,setData]=useState<Ledger>(),[refresh,reload]=useState(0);
 const [notice,setNotice]=useState(""),[busy,setBusy]=useState(false);
 const [pending,choose]=useState(""),[reason,write]=useState("");
 const url="/api/game/world/captive/oaths";
 useEffect(()=>{
  const controller=new AbortController();
  fetch(url+"?"+new URLSearchParams({sessionId:session}),{signal:controller.signal,cache:"no-store"})
   .then(r=>r.json()).then(r=>{if(r.ok)setData(r);else setNotice(r.error)})
   .catch(()=>{if(!controller.signal.aborted)setNotice("约书暂时未能取出。")});
  return ()=>controller.abort();
 },[session,refresh]);
 async function act(id:string,to?:string){
  if(busy)return;
  setBusy(true);
  try{
   const r=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},
     body:JSON.stringify({sessionId:session,id,mode:to?"reveal":"break",to,reason,confirm:!to})}).then(r=>r.json());
   if(!r.ok){setNotice(r.error);return}
   setNotice(to?"已向"+to+"出示原约。":"已背约。");choose("");write("");reload(n=>n+1);notifyLedgerChanged("interact");
  }catch{setNotice("未能核实约书。")}finally{setBusy(false)}
 }
 if(!data?.oaths.length && !notice)return null;
 return <section className={style.journal} aria-label="双方约书">
  <h3>双方约书</h3>
  {notice&&<p role="status">{notice}</p>}
  {data?.oaths.map(o=>{
    const third=data.names.filter(n=>n!==data.me && (o.status==="broken" || (n!==o.partyA&&n!==o.partyB)));
    return <div key={o.id}>
     <OathSummary o={o}/>
     <div className={style.row}>
      <details><summary>出示原约</summary>{third.length?third.map(n=><button type="button" key={n} disabled={busy}
        onClick={()=>void act(o.id,n)}>向{n}出示</button>):<p>暂无旁人在场。</p>}</details>
      {o.status==="active" && !o.heaven&&<button type="button" disabled={busy}
       onClick={()=>{choose(o.id===pending?"":o.id);write("")}}>{pending===o.id?"取消":"背约"}</button>}
     </div>
     {pending===o.id&&<div className={style.row}><input aria-label="背约缘由" maxLength={90} placeholder="背约缘由" value={reason} onChange={e=>write(e.target.value)}/>
       <button type="button" disabled={!reason.trim()||busy} onClick={()=>void act(o.id)}>确认背约</button></div>}
    </div>
  })}
 </section>
}
