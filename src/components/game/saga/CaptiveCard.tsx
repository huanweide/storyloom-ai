"use client";
import {useEffect,useRef,useState} from "react";
import {notifyLedgerChanged,onLedgerChanged} from "@/core/game/ledger-bus";
import {toastSuccess} from "@/components/ui/toast";
import {ShowPossession} from "./WorldCommissions";
import style from "./CaptiveCard.module.css";

import {shouldSendOnKey} from "@/core/game/action-input";
import {OathForm,type Draft,type WrittenOath} from "./OathForm";
const modes={talk:"对话",oath:"立约",trade:"问价",action:"处置"};
const status={open:"待履行",kept:"已兑现",due:"到期",broken:"失约"};
const decisions={release:"放人",castrate:"阉割",kill:"击杀"};
type Decision=keyof typeof decisions;
const locations={blackmarket:"黑市",rain:"听雨楼",brothel:"青楼"};
type Venue=keyof typeof locations;
type Mode=keyof typeof modes;
type Quote={venue:Venue;buyer:string;price:number;available:boolean;reason:string};
type View={
 name:string;me:string;revision:string;item:string;role:string;realm:string;faction:string;avatarUrl:string;
 description:string;personality:string;abilities:string[];fear:number;price:number;currency:string;
 draft?:Draft;oaths?:WrittenOath[];actions?:string[];
 messages:{by:string;text:string;round?:number;id?:string}[];history:string[];shown:string[];
 markets:{venue:Venue;buyer:string;reason:string;here:boolean}[];
 promises:{by:string;what:string;status:keyof typeof status;dueRound:number}[];
};
interface Props {sessionId:string;id:string;startOpen:boolean;startTrade?:boolean;close:()=>void}
export function CaptiveCard({sessionId,id,startOpen,startTrade,close}:Props){
 const [card,setCard]=useState<View>(),[mode,setMode]=useState<Mode>(startTrade?"trade":startOpen?"action":"talk");
 const [text,setText]=useState(""),[busy,setBusy]=useState(false),[confirm,setConfirm]=useState<Decision|null>(null);
 const [error,setError]=useState(""),[notice,setNotice]=useState("");
 const [refresh,reload]=useState(0),[quote,setQuote]=useState<Quote>(),[noPhoto,setNoPhoto]=useState(false);
 const actionLock=useRef(false);
 const composing=useRef(false);
 const dialog=useRef<HTMLDialogElement>(null),log=useRef<HTMLDivElement>(null);
 const endpoint="/api/game/world/captive";
 const queued=useRef(false);
 useEffect(()=>onLedgerChanged(change=>{
   if(change?.source!=="external" && !(change?.source==="chat" && change.name===card?.name))return;
   if(busy)queued.current=true;
   else reload(n=>n+1);
 }),[card?.name,busy]);
 useEffect(()=>{if(!busy && queued.current){queued.current=false;reload(n=>n+1)}},[busy]);
 useEffect(()=>{
   const el=dialog.current!;
   if(typeof el.showModal==="function") el.showModal();
   else el.setAttribute("open","");
   return ()=>el.close?.();
 },[]);
 useEffect(()=>{
   const controller=new AbortController();
   setBusy(true);setError("");setQuote(undefined);
   fetch(endpoint+"?"+new URLSearchParams({sessionId,id}),{cache:"no-store",signal:controller.signal})
     .then(r=>r.json()).then(r=>{if(controller.signal.aborted)return;if(r.ok)setCard(r.card);else setError(r.error||"查无此人。")})
     .catch(()=>{if(!controller.signal.aborted)setError("暂时无法查阅。")})
     .finally(()=>{if(!controller.signal.aborted)setBusy(false)});
   return ()=>controller.abort();
 },[sessionId,id,refresh]);
 useEffect(()=>{if(log.current)log.current.scrollTop=log.current.scrollHeight},[card,mode,busy]);
 async function send(action:"talk"|"release"|"quote"|"sell"|"propose"|"sign"|"withdraw",venue?:Venue,fields?:Record<string,unknown>){
   const writing=action==="talk";
   if(!card || busy || (writing && !text.trim()))return;
   setBusy(true);setError("");setNotice("");
   try{
     const r=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},
       body:JSON.stringify({...fields,id,sessionId,revision:card.revision,mode:action,venue,
         ...(action==="sell"?{price:quote?.price,buyer:quote?.buyer}:{}),...(writing?{text:text.trim()}:{})})}).then(r=>r.json());
     if(!r.ok){setConfirm(null);setQuote(undefined);setError(r.error||"未能办成。");return}
     notifyLedgerChanged("interact",r.sold?"captive-sale":undefined);
     if(r.released||r.sold){toastSuccess(r.message||"已放走"+card.name);close();return}
     setCard(r.card);setQuote(r.quote);
     if(action==="sign")setNotice("双方已签定。");
     if(writing){setText("");setMode("talk");setNotice(r.fallback?"传音不稳，未谈妥条件。":r.notes?.join(" · ")||"")}
   }catch{setError("未收到回音，请刷新核对。")}
   finally{setBusy(false)}
 }
 async function dispose(){
   if(!confirm||busy||!card||actionLock.current)return;
   if(confirm==="release"){await send("release");return}
   actionLock.current=true;
   setBusy(true);setError("");setNotice("");
   try{
     const r=await fetch(endpoint+"/actions",{method:"POST",headers:{"Content-Type":"application/json"},
       body:JSON.stringify({sessionId,id,mode:confirm,confirm:true})}).then(r=>r.json());
     if(!r.ok){setError(r.error||"处置未能生效。");return}
     notifyLedgerChanged("interact");
     if(r.killed){
       const items=(r.loot||[]).map((i:{name:string;quantity:number})=>i.name+" ×"+i.quantity);
       toastSuccess(r.message+(items.length?"　已收取 "+items.join("、"):"　没有遗物。"));
       close();
     }else{
       setNotice(r.message);reload(n=>n+1);
     }
   }catch{setError("结果未确认，请先刷新。")}
   finally{setConfirm(null);actionLock.current=false;setBusy(false)}
 }
 function leave(){
   if(!busy)close();
 }
 return <dialog ref={dialog} className={style.panel} aria-label="在押人物" aria-modal="true"
   onCancel={e=>{e.preventDefault();leave()}}
   onKeyDown={e=>{e.stopPropagation();if(e.key==="Escape"){e.preventDefault();leave()}}}
   onClick={e=>{e.stopPropagation();if(e.target===e.currentTarget)leave()}}>
  <div className={style.paper}>
   <header><span>抓获</span><b>在押人物</b><button type="button" onClick={leave} disabled={busy} aria-label="关闭">✕</button></header>
   {error && <p role="alert" className={style.error}>{error} <button disabled={busy} onClick={()=>reload(n=>n+1)}>刷新</button></p>}
   {!card && !error && <p>查阅中…</p>}
   {card && <>
     <div className={style.profile}>
       <div className={style.photo}>{card.avatarUrl&&!noPhoto?
         <img src={card.avatarUrl} alt={card.name+"头像"} onError={()=>setNoPhoto(true)}/>:card.name.slice(0,1)}</div>
       <div><h2>{card.name}</h2><p>{[card.faction,card.role,card.realm].filter(Boolean).join(" · ")}</p>
       <div className={style.facts}><strong>畏惧 {card.fear}</strong><span>估价 {card.price.toLocaleString("zh-CN")} {card.currency}</span></div></div>
     </div>
     <div className={style.sub}>{card.me}看守{card.shown.length>0 && <> · 已向{card.shown.join("、")}出示本人</>}</div>
     <nav aria-label="抓获交互">{(Object.keys(modes) as Mode[]).map(k=><button key={k} type="button" disabled={busy} aria-pressed={mode===k} onClick={()=>{setMode(k);setConfirm(null);setNotice("")}}>{modes[k]}</button>)}</nav>
     {mode==="oath"?<OathForm me={card.me} name={card.name} busy={busy} draft={card.draft} oaths={card.oaths??[]} send={(op,value)=>void send(op,undefined,value)}/>
       :mode==="action"?<div className={style.options}>
         {confirm?<div>
           <p>{confirm==="kill"?"击杀"+card.name+"后无法撤回，遗物将收入行囊。":confirm==="castrate"?"确认阉割"+card.name+"？此举不可撤回。":"确定解缚放走"+card.name+"？"}</p>
           <div className={style.row}>
             <button type="button" disabled={busy} onClick={()=>setConfirm(null)}>取消</button>
             <button type="button" className={style.submit} disabled={busy} onClick={()=>void dispose()}>确认{decisions[confirm]}</button>
           </div>
         </div>:<div className={style.row}>{(Object.keys(decisions) as Decision[]).filter(op=>op==="release" || card.actions?.includes(op)).map(op=><button key={op} type="button" disabled={busy} className={op!=="release"?style.alert:""} onClick={()=>setConfirm(op)}>{decisions[op]}</button>)}</div>}
         <ShowPossession captive onShown={()=>reload(n=>n+1)} startOpen={startOpen} sessionId={sessionId} item={card.item}/>
       </div>:mode==="trade"?<div className={style.trade}>
       {card.markets.map(m=><div key={m.venue} className={style.store}>
         <div className={style.row}><b>{locations[m.venue]}</b>{m.here&&<span>{m.buyer}</span>}
          {m.here&&<button type="button" disabled={busy} aria-label={"向"+m.buyer+"问价"} onClick={()=>void send("quote",m.venue)}>问掌柜</button>}
         </div>
         {!m.here?<p>{m.reason}</p>:quote?.venue!==m.venue?<p>问价后，{m.buyer}就知道你抓了{card.name}。</p>:<>
           <p role="status">{quote.reason}</p>
           {quote.available?<div className={style.row}><strong>出价 {quote.price.toLocaleString("zh-CN")} {card.currency}</strong>
             <button type="button" className={style.submit} disabled={busy} onClick={()=>void send("sell",m.venue)}>确认交人</button>
           </div>:<strong>拒收</strong>}
         </>}
       </div>)}
       {!startTrade && !card.markets.some(m=>m.here) && <button className={style.submit} type="button" disabled={busy} onClick={()=>{
         window.dispatchEvent(new CustomEvent("storyloom:captive-town",{detail:{sessionId}}));close();
       }}>去坊市</button>}
     </div>:<>
       <div className={"zc-scroll "+style.log} role="log" aria-label="对话往来" ref={log}>
         {!card.messages.length && <p>{card.name}正被{card.me}押在身边。</p>}
         {card.messages.map((m,i)=><div key={m.id??i} className={"zc-m"+(m.by==="player"?" me":"")}>
           {m.by!=="player"&&card.avatarUrl&&!noPhoto&&<img src={card.avatarUrl} alt="" className={style.mini}/>}
           <div className="zc-bub"><p className="zc-bub-t">{m.text}</p>
             <span className="zc-bub-m">{m.by==="player"?"你":card.name}{m.round!==undefined?" · 第 "+m.round+" 轮":""}</span></div>
         </div>)}
         {busy&&text.trim()&&<div className="zc-m me"><div className="zc-bub"><p className="zc-bub-t">{text}</p><span className="zc-bub-m">等回话…</span></div></div>}
       </div>
       <form onSubmit={e=>{e.preventDefault();void send("talk")}}>
         <textarea aria-label="对话内容" placeholder={"对"+card.name+"说…"}
           onCompositionStart={()=>{composing.current=true}} onCompositionEnd={()=>{composing.current=false}}
           onKeyDown={e=>{if(shouldSendOnKey(e,composing.current)==="send"){e.preventDefault();void send("talk")}}} maxLength={240} value={text} disabled={busy} rows={2} onChange={e=>setText(e.target.value)} />
         <div className={style.row}>
           <button type="button" disabled={busy} onClick={()=>setMode("oath")}>{card.draft?.decision==="accept"?"待签定":"拟约"}</button>
           <button className={style.submit} disabled={busy||!text.trim()}>{busy?"稍候…":"发送"}</button>
         </div>
       </form>
     </>}
     {notice && <p role="status">{notice}</p>}
     {card.promises.length>0 && <details open><summary>彼此承诺 · {card.promises.length}</summary>
       {card.promises.map((p,i)=><p key={i}><strong>{status[p.status]}</strong>　{p.by}应下「{p.what}」 · 第{p.dueRound}回合</p>)}
     </details>}
     <details><summary>底细与经历</summary>
       {card.description && <p>{card.description}</p>}{card.personality && <p>{card.personality}</p>}
       {card.abilities.length>0 && <p>{card.abilities.join(" · ")}</p>}
       {card.history.map((line,i)=><p key={i}>{line}</p>)}
     </details>
   </>}
  </div>
 </dialog>
}
