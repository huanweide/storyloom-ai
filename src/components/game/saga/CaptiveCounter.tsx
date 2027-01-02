"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { onLedgerChanged } from "@/core/game/ledger-bus";
import { CaptiveCard } from "./CaptiveCard";
import styles from "./CaptiveCounter.module.css";

type Person = { id:string; name:string; avatarUrl:string; role:string; realm:string };
type Props = { sessionId:string; disabled?:boolean; compact?:boolean };

// 名单只查本人持有的凭据。此处不开价、不泄露人名给掌柜。
function Roster({sessionId, select, close}: {
  sessionId:string; select:(id:string)=>void; close:()=>void;
}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [people,setPeople]=useState<Person[]>();
  const [error,setError]=useState(false);
  const [version,refresh]=useState(0);
  useEffect(()=>{
    const box=dialog.current;
    if(box?.showModal)box.showModal();
    else if(box)box.open=true;
    return ()=>box?.close?.();
  },[]);
  useEffect(()=>onLedgerChanged(()=>refresh(n=>n+1)),[]);
  useEffect(()=>{
    const abort=new AbortController();
    setError(false);
    setPeople(undefined);
    fetch("/api/game/world/captive?"+new URLSearchParams({sessionId}),{signal:abort.signal,cache:"no-store"})
      .then(r=>r.json()).then(j=>{
        if(abort.signal.aborted)return;
        if(!j.ok||!Array.isArray(j.captives))setError(true);
        else setPeople(j.captives);
      }).catch(()=>{if(!abort.signal.aborted)setError(true)});
    return ()=>abort.abort();
  },[sessionId,version]);
  return createPortal(<dialog ref={dialog} className={styles.roster} aria-label="抓获名单"
    onKeyDown={e=>{e.stopPropagation();if(e.key==="Escape"){e.preventDefault();close()}}}
    onCancel={e=>{e.preventDefault();close()}}
    onClick={e=>{e.stopPropagation();if(e.target===e.currentTarget)close()}}>
    <section>
      <header><strong>抓获 {people?.length}</strong><button type="button" onClick={close} aria-label="关闭抓获名单">✕</button></header>
      {error?<button type="button" onClick={()=>refresh(n=>n+1)}>重查名单</button>
        :!people?<p role="status">查阅中…</p>
        :!people.length?<p>暂无在押人物</p>
        :people.map(person=><button type="button" className={styles.person} key={person.id}
          aria-label={"向掌柜询价 · "+person.name} onClick={()=>select(person.id)}>
          <span>{person.name.slice(0,1)}{person.avatarUrl&&<img src={person.avatarUrl} alt="" onError={e=>{e.currentTarget.hidden=true}}/>}</span>
          <b>{person.name}<small>{[person.role,person.realm].filter(Boolean).join(" · ")}</small></b>
          <em>问价</em>
        </button>)}
    </section>
  </dialog>,document.body);
}

export function CaptiveCounter({sessionId,disabled,compact}:Props){
  const [open,show]=useState(false);
  const [id,pick]=useState("");
  return <>
    <button type="button" className={compact?"ts-close":styles.action} disabled={disabled}
      aria-haspopup="dialog" onClick={()=>show(true)}>抓获 · 问价</button>
    {open && <Roster sessionId={sessionId} close={()=>show(false)} select={value=>{show(false);pick(value)}}/>}
    {id && <CaptiveCard key={sessionId+id} id={id} sessionId={sessionId} startOpen={false} startTrade close={()=>pick("")}/>}
  </>;
}
