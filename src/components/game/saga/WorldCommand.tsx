"use client";

import {useEffect,useRef,useState} from "react";
import {notifyLedgerChanged} from "@/core/game/ledger-bus";
import {routeDeclaration,type WorldDeclaration} from "@/core/game/world-command";
import type {ShadowPlan} from "@/core/game/shadow-intent";
import {RainDeclaration} from "./RainAuction";
import s from "./WorldCommand.module.css";

type Offer={
  ok:boolean;handled?:boolean;plan?:ShadowPlan;token?:string;masked?:boolean;hasMask?:boolean;
  near?:boolean;free?:boolean;tried?:boolean;alone?:boolean;stock?:boolean;blocked?:boolean;
  warning?:string;line?:string;reaction?:string;error?:string;battleId?:string;sagaId?:string;
};
type Ticket=WorldDeclaration & {id:string;resolve:(ok:boolean)=>void};

export function useWorldCommand(sessionId?:string|null) {
  const [ticket,show]=useState<Ticket>();
  const active=useRef<Ticket|undefined>(undefined);
  const changed=useRef(false);
  useEffect(() => {
    show(undefined);
    return () => {
      active.current?.resolve(changed.current);
      active.current = undefined;
    };
  }, [sessionId]);
  function run(text:string,me:string,names:string[],target?:string):Promise<boolean>|undefined{
    // 只有玩家主动指定入口才能接管输入。原话、选项和填入的草稿一律交回正文。
    const command = /^\/(暗中|交易)\s+([\s\S]+)$/.exec(text.trim());
    if (!sessionId || !me || !command) return;
    const input = routeDeclaration(command[2], me, names, target);
    if (!input || input.type !== (command[1] === "暗中" ? "shadow" : "market")) return;
    if(active.current)return Promise.resolve(false);
    return new Promise<boolean>(resolve=>{
      changed.current=false;
      const next={...input,id:sessionId,resolve};
      active.current=next;
      show(next);
    });
  }
  function record() {
    changed.current=true;
    notifyLedgerChanged("interact",ticket?.who);
  }
  function close(){
    active.current?.resolve(changed.current);
    active.current=undefined;
    show(undefined);
  }
  const panel=ticket && ticket.id===sessionId && (ticket.type==="market" ?
    <RainDeclaration sessionId={ticket.id} initialText={ticket.text} initialTarget={ticket.who}
      onClose={close} onChanged={record}/> : <ConfirmShadow ticket={ticket} close={close} record={record}/>);
  return {run,panel};
}

function ConfirmShadow({ticket,close,record}:{ticket:Ticket;close:()=>void;record:()=>void}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [who,pick]=useState(ticket.who);
  const [names,setNames]=useState<string[]|null>(null);
  const [offer,read]=useState<Offer>();
  const [note,tell]=useState("");
  const [done,finish]=useState(false);
  const [busy,lock]=useState(false);
  const [retry,again]=useState(0);
  const sending=useRef(false);
  const endpoint="/api/game/world/shadow";
  const body={sessionId:ticket.id,targetName:who};
  const plan=offer?.plan;
  const me=who===ticket.me;
  const stealing=plan?.op==="cash"||plan?.op==="item";
  const attacking=plan?.op==="strike"||plan?.op==="challenge";
  const warning=offer && (!offer.free?"眼下不便行动。" : !me&&!offer.near?"此人已不在场。" :
    offer.blocked&&plan?.op!=="unmask"?offer.warning || "此处须露面。" :
    (plan?.op==="mask"||plan?.maskFirst)&&!offer.masked&&!offer.hasMask?"身上没有面具。黑市巷口有卖。":
    stealing&&offer.tried?"他今天已有防备。":"");
  useEffect(()=>{
    const d=dialog.current;
    if(!d)return;
    d.showModal();
    return ()=>d.close();
  },[]);
  useEffect(()=>{
    if(who)return;
    const stop=new AbortController();
    const q=new URLSearchParams({sessionId:ticket.id,targetName:ticket.me});
    fetch(endpoint+"?"+q,{signal:stop.signal,cache:"no-store"}).then(r=>r.json()).then(r=>{
      if(stop.signal.aborted)return;
      const present:string[]=Array.isArray(r.people)?r.people:[];
      const known=routeDeclaration(ticket.text,ticket.me,present);
      setNames(present);
      if(known?.who)pick(known.who);
    }).catch(()=>{if(!stop.signal.aborted)setNames(ticket.people);});
    return ()=>stop.abort();
  },[who,ticket]);
  useEffect(()=>{
    if(!who)return;
    const stop=new AbortController();
    read(undefined);
    tell("");
    fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},signal:stop.signal,
      body:JSON.stringify({sessionId:ticket.id,targetName:who,op:"preview",text:ticket.text})})
      .then(r=>r.json()).then((v:Offer)=>{
        if(stop.signal.aborted)return;
        if(!v.ok || !v.plan || !v.handled)tell(v.error || "没听明白，请换句话。");
        else read(v);
      }).catch(()=>{if(!stop.signal.aborted)tell("眼下联络不上。");});
    return ()=>stop.abort();
  },[who,ticket,retry]);

  async function confirm(){
    if(!plan || !offer?.token || warning || sending.current || done)return;
    sending.current=true;
    lock(true);
    try {
      const r=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({...body,op:plan.op,maskFirst:plan.maskFirst,targetItem:plan.targetItem,token:offer.token})});
      const result:Offer=await r.json();
      if(!r.ok||!result.ok){
        tell(result.error || "场上有变，请重看。");
        read(undefined);
        return;
      }
      record();
      finish(true);
      read({...offer,stock:result.stock});
      tell([result.line,typeof result.reaction==="string"?result.reaction:""].filter(Boolean).join(" "));
      if(result.battleId) {
        close();
        window.dispatchEvent(new CustomEvent("storyloom:shadow-battle",
          {detail:{sessionId:ticket.id,sagaId:result.sagaId,battleId:result.battleId}}));
      }
    } catch { read(undefined);tell("先核对行囊与案卷。"); }
    finally {sending.current=false;lock(false);}
  }
  return <dialog ref={dialog} className={s.dialog} aria-label="行动确认"
    onCancel={e=>{e.preventDefault();if(!busy)close();}}>
    <header><strong>{done?"回音":plan?.label||"暗中"}</strong>{offer?.stock&&<small>保底演出中</small>}</header>
    {!done&&<p>{ticket.text}</p>}
    {!who && !names && <p>正在看清局势…</p>}
    {!who && names && <section><strong>对谁</strong>
      {names.length ? names.map(n=><button type="button" key={n} onClick={()=>pick(n)}>{n}</button>) : <p>眼前无人。</p>}
    </section>}
    {who && !done && !me && <p>{who}{offer?.near&&!offer.alone?" · 旁边还有人":""}</p>}
    {plan && !done && !warning && <p>{stealing?"失手可能被人认出，面具也可能掉落。":attacking?"动手就会交锋，旁人可能作证。":
      plan.op==="scout"?"要在此处留一阵。":plan.op==="unmask"?"旧案仍在。":offer?.warning||""}</p>}
    <p role="status">{note || (done?"":warning || (who&&!offer?"正在看清局势…":""))}</p>
    <footer>
      <button type="button" disabled={busy} onClick={close}>{done?"收起":"撤销"}</button>
      {!done && note && !offer && <button type="button" disabled={busy} onClick={()=>again(v=>v+1)}>重看</button>}
      {!done && plan && !warning && <button type="button" disabled={busy} onClick={confirm}>{busy?"稍候":"确认"}</button>}
    </footer>
  </dialog>;
}

