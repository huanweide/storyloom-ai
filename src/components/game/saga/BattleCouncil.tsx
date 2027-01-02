"use client";
import {useEffect,useRef,useState} from "react";
import type {FieldView} from "@/core/game/battle-formation";
import "./battle-council.css";

type Props={field:FieldView;busy:boolean;error?:string;send:(cmd:{kind:string;target?:string;text?:string})=>Promise<void>};
export function BattleCouncil({field:f,busy,error,send}:Props){
  const [entering,advance]=useState(0);
  const entry=f.entrances?.[entering];
  useEffect(()=>{advance(0)},[f.id,f.revision]);
  useEffect(()=>{
    if(!entry)return;
    const timer=window.setTimeout(()=>advance(i=>i+1),Math.min(4500,1800+entry.line.length*65));
    return ()=>clearTimeout(timer);
  },[entry,entering,f.revision]);
  const [selected,pick]=useState(""),[words,write]=useState("");
  const scroll=useRef<HTMLDivElement>(null);
  useEffect(()=>{if(scroll.current)scroll.current.scrollTop=scroll.current.scrollHeight},[f.revision,busy,entering]);
  const me=f.fighters.find(p=>p.id===f.me);
  const active=f.fighters.filter(p=>p!==me&&p.hp>0&&!p.out);
  const crowd=f.crowd||[];
  const all=[...active,...crowd];
  const target=all.find(p=>p.id===selected)||active.find(p=>p.side!==me?.side)||all[0];
  const fighter=active.find(p=>p.id===target?.id);
  const agreed=f.parley?.agreed||[];
  const submit=()=>{if(!busy&&target&&words.trim())void send({kind:"discuss",target:target.id,text:words.trim()})};
  useEffect(()=>{write("")},[f.revision]);
  if(entry)return <div className="bc-shade" role="status" aria-live="assertive">
    <button type="button" key={entry.id} className="bc-entry" data-arrive={entry.from} aria-label="听完宣言" onClick={()=>advance(i=>i+1)}>
      <span className="bc-face">{entry.portrait?<img src={entry.portrait} alt=""/>:entry.name.slice(0,1)}</span>
      <span><b>{entry.name}</b><strong>「{entry.line}」</strong></span>
    </button></div>;
  return <div className="bc-shade"><section className="bc-talk" role="dialog" aria-label="阵前交涉">
    {f.displaced?<><h2>来人已不在场</h2><p>此处接不上先前那场交锋。</p>
      <button disabled={busy} onClick={()=>void send({kind:"withdrawScene"})}>收场</button></>:<>
    <header><h2>且慢</h2><span>{f.place}</span>{me?.covered&&<button disabled={busy} onClick={()=>void send({kind:"showFace"})}>摘面</button>}</header>
    <div className="bc-voices" ref={scroll} aria-live="polite">{f.rounds.slice(-36).map(r=><p key={r.index}>{r.narration}</p>)}{busy&&words.trim()&&<p>{me?.name}：「{words.trim()}」</p>}{busy&&<small role="status">{target?.name}听着…</small>}</div>
    {([["交锋",active],["旁观",crowd]] as const).map(([label,list])=>list.length>0&&<div key={label} className="bc-people"><small>{label}</small>
      {list.map(p=><button type="button" key={p.id} aria-pressed={p.id===target?.id} disabled={busy} onClick={()=>pick(p.id)}>{p.name}{agreed.includes(p.id)?" · 已应":""}</button>)}</div>)}
    <div className="bc-choices">
      {fighter?.covered&&<button disabled={busy} onClick={()=>write("你蒙着脸，我凭什么信你？摘下来，当面把话说清楚。")}>问身份</button>}
      {fighter&&fighter.side!==me?.side&&<button disabled={busy} onClick={()=>write("今日各退一步，你肯收手吗？")}>劝和</button>}
      {!fighter&&<button disabled={busy} onClick={()=>write("兄台，方才那一招你看得清楚，可否替我作个证？")}>请作证</button>}
      <button disabled={busy} onClick={()=>write("你若不想再打，何不先行离开？")}>劝离</button>
      <button disabled={busy} onClick={()=>write("我以自己的名声作保，先听他把话说完。")}>作保</button>
      <button disabled={busy} onClick={()=>write("兄台，愿不愿站到我这边，帮我拦住他们？")}>求援</button>
    </div>
    <form onSubmit={e=>{e.preventDefault();submit()}}><input aria-label="当面说" maxLength={140} disabled={busy} placeholder={"对"+(target?.name||"众人")+"说…"} value={words} onChange={e=>write(e.target.value)}/>
      <button disabled={busy||!target||!words.trim()}>{busy?"等回话":"开口"}</button></form>
    <footer><button disabled={busy} onClick={()=>void send({kind:"leavePeace"})}>退出</button><button disabled={busy} onClick={()=>void send({kind:"resume"})}>再战</button>
      {active.filter(p=>p.side!==me?.side).every(p=>agreed.includes(p.id))&&<button disabled={busy} onClick={()=>void send({kind:"settlePeace"})}>各自收手</button>}</footer>
    </>}{error&&<p role="alert">{error}</p>}
  </section></div>;
}
