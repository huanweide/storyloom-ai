"use client";
import {useState} from "react";
import style from "./CaptiveCard.module.css";

const kinds={disciple:"拜师",settlement:"和解",custom:"自拟"};
export type Draft={id:string;terms:string;kind:keyof typeof kinds;heaven:boolean;decision:"accept"|"refuse";reply:string};
export type WrittenOath={id:string;partyA:string;partyB:string;terms:string;kind:keyof typeof kinds;heaven:boolean;round:number;status:string;breach?:{by:string;reason:string}};
export function OathSummary({o}:{o:WrittenOath}){
 return <div className={style.document}>
   <div className={style.row}><b>{o.heaven?"天道誓言":"约书"} · {kinds[o.kind]}</b>
     <strong>{o.status==="broken"?"已背约":o.status==="active"?"已生效":"已解除"}</strong></div>
   <p>{o.terms}</p>
   {o.breach&&<p>{o.breach.by} · {o.breach.reason}</p>}
   <small>{o.partyA}　{ o.partyB } · 第 {o.round} 轮</small>
 </div>
}
type Props={me:string;name:string;busy:boolean;draft?:Draft;oaths:WrittenOath[];
 send:(mode:"propose"|"sign"|"withdraw",fields:Record<string,unknown>)=>void};
export function OathForm({me,name,busy,draft,oaths,send}:Props){
 const [kind,setKind]=useState<keyof typeof kinds>("disciple");
 const [mine,setMine]=useState(""),[terms,setTerms]=useState(""),[heaven,setHeaven]=useState(false);
 return <>
 {draft?<div className={style.document}>
  <b>{draft.heaven?"天道誓言":"约书"} · {kinds[draft.kind]}</b>
  <p>{draft.terms}</p>
  <p>{name}「{draft.reply}」</p>
  <div className={style.row}>
   <strong>{draft.decision==="accept"?"对方已应允":"对方未应允"}</strong>
   <button type="button" disabled={busy} onClick={()=>send("withdraw",{draftId:draft.id})}>{draft.decision==="accept"?"撤回":"重拟"}</button>
   {draft.decision==="accept"&&<button className={style.submit} type="button" disabled={busy} onClick={()=>send("sign",{draftId:draft.id})}>签定</button>}
  </div>
 </div>:<form className={style.draft} onSubmit={e=>{e.preventDefault();send("propose",{kind,mine,terms,heaven})}}>
   <div className={style.row}>{(Object.keys(kinds) as (keyof typeof kinds)[]).map(k=><button key={k} disabled={busy} type="button" aria-pressed={kind===k} onClick={()=>setKind(k)}>{kinds[k]}</button>)}</div>
   {kind!=="custom"&&<p>{kind==="disciple"?name+"拜"+me+"为师，"+me+"收"+name+"为徒。":name+"不再追究"+me+"此次擒拿之事。"}</p>}
   <label>{name}应允<textarea maxLength={160} rows={3} disabled={busy} value={terms} onChange={e=>setTerms(e.target.value)} placeholder="写明他答应的事"/></label>
   <label>{me}应允<textarea maxLength={160} rows={3} disabled={busy} value={mine} onChange={e=>setMine(e.target.value)} placeholder="写明你答应的事"/></label>
   <div className={style.row}><label><input type="checkbox" checked={heaven} disabled={busy} onChange={e=>setHeaven(e.target.checked)}/> 天道誓言</label>
   <button className={style.submit} disabled={busy||kind==="custom"&&!(mine.trim()||terms.trim())}>{busy?"等回话…":"递约"}</button></div>
 </form>}
 {oaths.map(o=><OathSummary key={o.id} o={o}/>)}
 </>
}
