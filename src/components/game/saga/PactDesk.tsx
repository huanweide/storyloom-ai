"use client";

import { formatCalendarDay } from "@/core/game/world-clock";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, CircleCheck, Feather, Landmark, MapPin, ScrollText, Send, Megaphone, Users } from "lucide-react";
import { notifyLedgerChanged, onLedgerChanged } from "@/core/game/ledger-bus";
import type { Pact, PactTerms } from "@/core/game/pact-ledger";
import type { PactView, PactRequest } from "@/core/game/pact-service";
import { currentStep, goals, modes, other, payText, stages, targetText } from "@/core/game/pact-news";
import "./pact-desk.css";

import {OathJournal} from "./OathJournal";
type Menu="board"|"journal"|"draft"|"public";
type Action=PactRequest["action"];
const aims={find:"寻人",fight:"击败",kill:"追杀"};
type OnScene=(name:string,line:string)=>void;
type Post=Omit<PactRequest,"sessionId"|"requestId">;
type Answer={ok:boolean;id?:string;message?:string;error?:string;draft?:Partial<PactTerms>&{amount:number};view:PactView};
const url="/api/game/world/pacts";
export function usePacts(session:string|null,round:number,playing:boolean,city?:PactRequest["city"]) {
  const contact=city?.name, revision=city?.revision;
  const [view,setView]=useState<PactView|null>(null);
  const [busy,setBusy]=useState<Action|null>(null);
  const [notice,setNotice]=useState("");
  const [error,setError]=useState("");
  const [menu,setMenu]=useState<Menu>("board");
  const [picked,setPicked]=useState("");
  const [seed,setSeed]=useState("");
  const [editing,setEditing]=useState<Pact|undefined>();
  const locked=useRef(false), seq=useRef(0);
  const refresh=useCallback(async()=>{
    if(!session)return;
    const token=++seq.current;
    try {
      const params=new URLSearchParams({sessionId:session});
      if(contact){params.set("name",contact);params.set("revision",String(revision))}
      const res=await fetch(url+"?"+params,{cache:"no-store"});
      const a=await res.json();
      if(token!==seq.current)return;
      if(a.ok)setView(a.view);
      else {if(contact)setView(null);setError(a.error||"约定簿暂时打不开")}
    }catch{if(token===seq.current)setError("暂时无法读取约定");}
  },[session,contact,revision]);
  useEffect(()=>{setView(null);setPicked("");setMenu("board");setError("");setNotice("");setEditing(undefined);setSeed("");
    return ()=>{seq.current++};
  },[session]);
  useEffect(()=>{
    if(!session||!playing)return;
    void refresh();
    return onLedgerChanged(d=>{if(!locked.current&&d.source!=="task")void refresh()});
  },[session,round,playing,refresh]);
  const post=useCallback(async(b:Post)=>{
    if(!session||locked.current||!playing)return;
    setError("");setBusy(b.action);locked.current=true;
    const token=++seq.current;
    try{
      const res=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({...b,city:contact?{name:contact,revision}:undefined,sessionId:session,requestId:crypto.randomUUID()})});
      const a:Answer=await res.json();
      if(seq.current!==token)return;
      if(!res.ok||!a.ok)throw new Error(a.error||"没有收到回信");
      setView(a.view);
      if(a.message)setNotice(a.message);
      if(a.id&&b.action!=="tick"){
        setPicked(a.id);
        if(b.action==="draft"&&b.publish)setMenu("board");
        else setMenu("journal");
        setEditing(undefined);
      }
      if(b.action!=="interpret")notifyLedgerChanged("world");
      return a;
    }catch(e){
      if(token===seq.current){setError(e instanceof Error?e.message:"操作暂不可用");void refresh()}
    }finally{locked.current=false;setBusy(null)}
  },[session,playing,refresh,contact,revision]);
  // 翻看旧档不请求模型。只有在本页实际推进一轮才会听一次人物榜动静。
  const observed=useRef({session,round});
  useEffect(()=>{
    if(contact||!session||!playing||!view||!view.stamp.startsWith(session+"/"+round+"/"))return;
    const prev=observed.current;
    observed.current={session,round};
    if(prev.session===session&&prev.round>0&&round>prev.round&&view.autoHunt&&!locked.current)
      void post({action:"tick",automatic:true});
  },[contact,session,playing,round,view,post]);
  const start=(next:Menu,text="",job?:Pact)=>{
    setSeed(text);setEditing(job);setMenu(next);setError("");setNotice("");
  };
  return {session,view,post,busy,notice,error,menu,start,editing,seed,picked,setPicked,refresh,contact};
}
type Desk=ReturnType<typeof usePacts>;

export function PactBar({desk,onOpen,text}:{desk:Desk;onOpen:(page:Menu,text?:string)=>void;text:string}){
  const v=desk.view, items=v?.jobs.filter(j=>["active","draft","proved","due"].includes(currentStep(j)))||[];
  const msg=desk.error||desk.notice||items[0]?.log.at(-1)?.line;
  return <div className="pc-bar">
    <button onClick={()=>onOpen("draft",text)} title="把行动框里的话带入草案"><Feather/>提出约定</button>
    <button onClick={()=>onOpen("journal")}><ScrollText/>约定簿{items.length?" · "+items.length:""}</button>
    <button onClick={()=>onOpen("public",text)}><Megaphone/>发悬赏</button>
    {msg&&<button className="pc-last" onClick={()=>onOpen("journal")} title={msg}>{desk.busy?"正在听回信…":msg}</button>}
  </div>
}

function CityForm({desk,v}:{desk:Desk;v:PactView}){
  const old=desk.editing, city=v.city!;
  const [kind,setKind]=useState<"sale"|"loan"|"task">(old?.terms.exchange||"task");
  const [payer,setPayer]=useState(!old||old.terms.issuer===v.me);
  const [amount,setAmount]=useState(old?.terms.reward.kind==="money"?old.terms.reward.amount:10);
  const [until,setUntil]=useState(old?.terms.until??v.day+3);
  const [item,setItem]=useState(old?.terms.subject||"");
  const [memo,setMemo]=useState(old?.terms.text||desk.seed);
  const issuer=payer?v.me:city.name, holder=payer?city.name:v.me;
  const goods=Array.from(new Set(payer?city.theirs:city.mine));
  const loan=kind==="loan";
  const line=loan?issuer+"向"+holder+"借 "+amount+v.currency+"，"+formatCalendarDay(until)+" 还清本金，不计利息。":
    issuer+"支付 "+amount+v.currency+"，向"+holder+"买入「"+(item||"待选物品")+"」一件，确认后钱货两清。";
  return <>
    {!old&&<div className="pc-mode">{(["task","loan","sale"] as const).map(k=>
      <button key={k} type="button" disabled={!!desk.busy} aria-pressed={kind===k} onClick={()=>setKind(k)}>
        {{task:"委托办事",loan:"借款",sale:"物品买卖"}[k]}</button>)}</div>}
    {kind==="task"?<Form desk={desk} v={v}/>:<form className="pc-form" onSubmit={e=>{
      e.preventDefault();
      const terms:PactTerms={exchange:kind,issuer,holder,kind:loan?"deed":"collect",mode:loan?"credit":"escrow",
        title:loan?"借款 · "+amount+v.currency:"买卖 · "+item,text:memo.trim()||line,name:v.place,parent:"",
        subject:loan?"归还本金":item,until:loan?until:null,reward:{kind:"money",amount},returnProof:false};
      void desk.post({action:old?"revise":"draft",terms,id:old?.id,version:old?.version});
    }}>
      <fieldset disabled={!!desk.busy}>
        <div className="pc-pair">
          <label>与{city.name}商议<select disabled={!!old} value={payer?"yes":"no"} onChange={e=>{setPayer(e.target.value==="yes");setItem("")}}>
            <option value="yes">{loan?"我借入":"我买入"}</option><option value="no">{loan?"我借出":"我卖出"}</option>
          </select></label>
          <label>{loan?"本金":"成交价"}（{v.currency}）<input required type="number" min={1} max={10000000} step={1} value={amount||""} onChange={e=>setAmount(Number(e.target.value))}/></label>
          {loan?<label>还款日（今天 {formatCalendarDay(v.day)}）<input type="number" required min={v.day+1} step={1} value={until||""} onChange={e=>setUntil(Number(e.target.value))}/></label>:
            <label>交付一件<select required value={goods.includes(item)?item:""} onChange={e=>setItem(e.target.value)}>
              <option value="">{goods.length?"选择卖方持有的物品":"暂无可出售的实物"}</option>
              {goods.map(g=><option key={g} value={g}>{g}</option>)}
            </select></label>}
        </div>
        <p>{line}</p>
        <label>商议原话（可选）<textarea rows={3} maxLength={800} value={memo} onChange={e=>setMemo(e.target.value)}/></label>
        <button className="pc-ink" type="submit" disabled={!loan&&!goods.includes(item)}>写成草案</button>
        <p>草案不动钱物。对方答应后，还需你确认。</p>
      </fieldset>
    </form>}
  </>;
}

function Form({desk,v}:{desk:Desk;v:PactView}){
  const {editing,seed}=desk;
  const pub=desk.menu==="public";
  const [freeform,setFreeform]=useState<boolean>(()=>!!editing?.terms.freeform);
  const [freeTarget,setFreeTarget]=useState<string>(()=>editing?other(editing,v.me):(v.contacts[0]||""));
  const [t,set]=useState<PactTerms>(()=>editing?.terms||{issuer:pub?v.me:v.contacts[0]||"",holder:pub?"":v.me,
    name:"",parent:"",title:"",text:seed,kind:"visit",subject:"",recipient:"",reward:{kind:"money",amount:10},
    returnProof:false,mode:"escrow",until:null,witnesses:[]});
  const change=(p:Partial<PactTerms>)=>set(s=>({...s,...p}));
  const byMe=t.issuer===v.me,n=byMe?t.holder:t.issuer,r=t.reward;
  const payoff={advance:"成约就付清。对方失约，需要自己追讨。",escrow:"钱物交给任务栏保管，验收通过就给付。",credit:"先办事再兑现。任一方可以拒绝信用担保。"};
  async function interpret(){
    const a=await desk.post({action:"interpret",text:t.text});
    if(a?.draft){const {name,title,parent,kind,subject,recipient,returnProof,until,mode,amount}=a.draft;
      const hunt=a.draft.hunt?{...a.draft.hunt,together:byMe&&a.draft.hunt.together}:undefined;
      change({name,title,parent:parent||"",kind,subject,recipient,returnProof,until,mode,reward:{kind:"money",amount},hunt})}
  }
  const nameList=(id:string,names:string[])=><datalist id={id}>{names.map(k=><option key={k} value={k}/>)}</datalist>;
  const target=pub?"":(freeTarget||v.contacts[0]||"");
  return <form className="pc-form" onSubmit={e=>{
    e.preventDefault();
    if(freeform){
      const text=t.text.trim();
      const title=text.replace(/\s+/g," ").slice(0,22)||"自由约定";
      const terms:PactTerms={
        freeform:true,
        issuer:editing?editing.terms.issuer:v.me,
        holder:pub?"":(editing?editing.terms.holder:target),
        title,text,name:"",parent:"",subject:"",recipient:"",
        kind:"deed",mode:"credit",returnProof:false,until:null,
        reward:{kind:"promise",text:"依原话约定"},
      };
      void desk.post({
        action:editing?"revise":"draft",
        terms,
        id:editing?.id,
        version:editing?.version,
        ...(pub&&!editing?{publish:true}:{}),
      });
      return;
    }
    const terms={...t,freeform:undefined,hunt:t.hunt?{...t.hunt,together:byMe&&t.hunt.together}:undefined,name:t.name.trim(),parent:t.parent.trim(),title:t.title.trim()||t.text.slice(0,22),subject:t.subject.trim()||t.name.trim(),recipient:t.kind==="delivery"?t.recipient?.trim():""};
    void desk.post({action:editing?"revise":"draft",terms,id:editing?.id,version:editing?.version});
  }}>
    <header><h3>{editing?"另拟一版":pub?"写一张悬赏":"把话说定"}</h3><span>{freeform?"自由模式 · 无需填表":"草案 · 还未生效"}</span></header>
    <div className="pc-mode" role="group" aria-label="填写模式">
      <button type="button" disabled={!!desk.busy} aria-pressed={!freeform} onClick={()=>setFreeform(false)}>详细模式</button>
      <button type="button" disabled={!!desk.busy} aria-pressed={freeform} onClick={()=>setFreeform(true)}>自由模式</button>
    </div>
    <fieldset disabled={!!desk.busy}>
    {freeform ? <>
      {!pub && <label>和谁约定<select required value={target} disabled={!!editing} onChange={e=>setFreeTarget(e.target.value)}>
        <option value="">先见面或接通传音</option>{v.contacts.map(k=><option key={k} value={k}>{k}{v.present.includes(k)?" · 在场":""}</option>)}
      </select></label>}
      <label>{pub?"悬赏什么事":"约定什么"}<textarea required rows={4} value={t.text} maxLength={800} placeholder={pub?"直接写清楚你要悬赏什么事，贴上榜后 NPC 可以看见并来问你。":"直接写清楚你们约定什么，发给对方后即可在约定簿里跟进。"} onChange={e=>change({text:e.target.value})}/></label>
      <div className="pc-row"><button type="submit" className="pc-ink"><ScrollText/>{pub?(editing?"更新悬赏":"贴上悬赏榜"):(editing?"保存修改":"发出约定")}</button>
      <button type="button" onClick={()=>desk.start(pub?"board":"journal")}>{pub?"返回悬赏榜":"返回约定簿"}</button></div>
    </> : <>
    {!pub&&<div className="pc-pair">
      <label>和谁商议<select required value={n} disabled={!!editing} onChange={e=>change(byMe?{holder:e.target.value}:{issuer:e.target.value})}>
        <option value="">先见面或接通传音</option>{v.contacts.map(k=><option key={k} value={k}>{k}{v.present.includes(k)?" · 在场":""}</option>)}
      </select></label>
      <label>谁来办<select value={byMe?"them":"me"} disabled={!!editing} onChange={e=>change(e.target.value==="me"?{holder:v.me,issuer:n}:{issuer:v.me,holder:n})}>
        <option value="me">我替对方办</option><option value="them">我托对方办</option></select></label>
    </div>}
    <label>{pub?"榜文":"约定原话"}<textarea required rows={3} value={t.text} maxLength={800} placeholder="例如，把封匣送到桃花宗照水阁，带回沈掌事的收条。押三十灵石。" onChange={e=>change({text:e.target.value})}/></label>
    <div className="pc-row"><button type="button" disabled={!t.text.trim()} onClick={()=>void interpret()}><Feather/>从原话整理</button>
      <button type="button" onClick={()=>change({text:v.story})} disabled={!v.story}>带入刚才的对话</button>
      {!t.hunt&&<button type="button" className="pc-ink" onClick={()=>change({kind:"deed",subject:"",returnProof:false,hunt:{source:v.targets.length?"card":"rumor",aim:"find",together:false}})}>人物悬赏</button>}</div>
    <label>题签<input value={t.title} maxLength={40} onChange={e=>change({title:e.target.value})} placeholder="留空取原话开头"/></label>
    <div className="pc-pair">
      <label>所属区域<input list="pc-addresses" maxLength={24} value={t.parent} placeholder="如桃花宗，可不填" onChange={e=>change({parent:e.target.value})}/></label>
      <label>具体终点<input list="pc-addresses" maxLength={24} required value={t.name} placeholder="如照水阁" onChange={e=>change({name:e.target.value})}/></label>
      <label>办什么<select value={t.hunt?"hunt":t.kind} onChange={e=>change(e.target.value==="hunt"?{kind:"deed",subject:"",returnProof:false,hunt:{source:v.targets.length?"card":"rumor",aim:"find",together:false}}:{kind:e.target.value as PactTerms["kind"],subject:"",returnProof:e.target.value==="collect",hunt:undefined})}>
      <option value="hunt">人物悬赏</option>{Object.entries(goals).map(([k,x])=><option value={k} key={k}>{x}</option>)}</select></label>
      {!t.hunt&&<label>{t.kind==="visit"?"要见的人（可选）":t.kind==="deed"?"行动对象":"物品原名"}<input list={t.kind==="delivery"||t.kind==="collect"?"pc-goods":"pc-people"} required={t.kind!=="visit"} value={t.subject} maxLength={55} onChange={e=>change({subject:e.target.value})} placeholder={t.kind==="visit"?"留空则只核对到访":"写下原名"}/></label>}
      {t.kind==="delivery"&&<label>收件人<input required list="pc-people" maxLength={40} value={t.recipient||""} onChange={e=>change({recipient:e.target.value})}/></label>}
      <label>期限（今天 {formatCalendarDay(v.day)}）<input type="number" min={v.day} placeholder="不限期" value={t.until??""} onChange={e=>change({until:e.target.value?Number(e.target.value):null})}/></label>
    </div>
    {t.hunt&&<section className="pc-track">
      <strong>寻人帖　·　{aims[t.hunt.aim]}</strong>
      <div className="pc-mode">{(Object.keys(aims) as Array<keyof typeof aims>).map(k=><button type="button" key={k} aria-pressed={t.hunt!.aim===k} onClick={()=>change({hunt:{...t.hunt!,aim:k}})}>{aims[k]}</button>)}</div>
      <div className="pc-pair">
        <label>凭什么认人<select value={t.hunt.source} onChange={e=>change({subject:"",hunt:{...t.hunt!,source:e.target.value==="card"?"card":"rumor"}})}>
          <option value="card">指认已有角色卡</option><option value="rumor">只凭我的说法</option></select></label>
        {t.hunt.source==="card"?<label>指认对象<select required value={t.subject} onChange={e=>change({subject:e.target.value})}><option value="">选择认识的人</option>{v.targets.filter(x=>x!==n&&!v.party.includes(x)).map(x=><option key={x}>{x}</option>)}</select></label>:
         <label>传闻中的人<input required maxLength={24} value={t.subject} onChange={e=>change({subject:e.target.value})} placeholder="姓名或虚构的称呼"/></label>}
      </div>
      <p>{t.hunt.source==="card"?"只认这张原卡。终点是线索，人在不在要到场核实。":"可以说谎。接榜人可能起疑，口述不会自动造人或作为领赏凭据。"}</p>
      {byMe&&<label className="pc-check"><input type="checkbox" checked={t.hunt.together} onChange={e=>change({hunt:{...t.hunt!,together:e.target.checked}})}/>约好与揭榜人一起找</label>}
    </section>}
    {nameList("pc-addresses",v.places)}{nameList("pc-people",v.contacts)}{nameList("pc-goods",v.goods)}
    <label className="pc-check"><input type="checkbox" checked={!!t.returnProof} onChange={e=>change({returnProof:e.target.checked})}/>带回凭据，当面交差</label>
    <div className="pc-pair">
      <label>酬劳<select value={r.kind} onChange={e=>{
        const k=e.target.value;change({reward:k==="item"?{kind:k,item:""}:k==="guest"?{kind:k,forged:false}:k==="promise"?{kind:k,text:""}:{kind:"money",amount:10},mode:["guest","promise"].includes(k)?"credit":"escrow"})}}>
        <option value="money">{v.currency}</option><option value="item">实物</option><option value="promise">一个承诺</option><option value="guest">永久客卿</option></select></label>
      {r.kind==="money"?<label>数额<input required type="number" min={1} max={10000000} value={r.amount||""} onChange={e=>change({reward:{kind:"money",amount:Number(e.target.value)}})}/></label>:
      r.kind==="item"?<label>物品<input list="pc-goods" required maxLength={60} value={r.item} onChange={e=>change({reward:{kind:"item",item:e.target.value}})}/></label>:
      r.kind==="guest"?<label>势力<input required maxLength={34} value={t.faction||""} onChange={e=>change({faction:e.target.value})}/></label>:
      <label>承诺内容<input required maxLength={40} value={r.text} onChange={e=>change({reward:{kind:"promise",text:e.target.value}})}/></label>}
    </div>
    <div className="pc-mode">{Object.entries(modes).map(([k,x])=><button type="button" aria-pressed={t.mode===k} key={k} disabled={["guest","promise"].includes(r.kind)&&k!=="credit"} onClick={()=>change({mode:k as PactTerms["mode"]})}>{x}</button>)}</div>
    <p>{payoff[t.mode]}</p>
    {v.present.some(x=>x!==n)&&<details><summary>在场见证 · {t.witnesses?.length||0}</summary><div className="pc-row">{v.present.filter(x=>x!==n).map(x=><button key={x} type="button" aria-pressed={t.witnesses?.includes(x)} onClick={()=>change({witnesses:t.witnesses?.includes(x)?t.witnesses.filter(y=>y!==x):[...t.witnesses||[],x]})}>{x}</button>)}</div></details>}
    <div className="pc-row"><button type="submit" className="pc-ink"><ScrollText/>{editing?"提交新版本":"写成草案"}</button>
    <button type="button" onClick={()=>desk.start("journal")}>返回约定簿</button></div>
    </>}
    </fieldset>
  </form>
}

function Detail({desk,v,j,onMap,onScene}:{desk:Desk;v:PactView;j:Pact;onMap:()=>void;onScene?:OnScene}){
  const [confirm,setConfirm]=useState(false);
  const [to,setTo]=useState("");
  const [lead,setLead]=useState("");
  const t=j.terms,n=other(j,v.me),mine=t.holder===v.me,s=currentStep(j),moving=!!v.journey;
  const publicDraft=!t.holder;
  const assigned=s==="active"||s==="proved";
  const someone=!!n&&j.agreed.includes(n);
  const job=(action:Action,more:Partial<Post>={})=>{setConfirm(false);void desk.post({action,id:j.id,version:j.version,...more})};
  const needPickup=t.kind==="delivery"&&!j.picked;
  const h=j.trail;
  const at=s==="proved"||needPickup?j.origin:h?.lead||t.name;
  const wrong=!!at&&at!==v.place;
  const owed=j.payment==="owed";
  const payment={none:"尚未给付",held:"赏在任务栏",paid:"已给付",owed:"尚欠报酬",refunded:"押赏已退"};
  const draft=s==="draft"||s==="open";
  const mustMeet=t.onsite&&!v.city;
  const loan=t.exchange==="loan", sale=t.exchange==="sale";
  const canBreak=(assigned&&j.breacher!==v.me)||(s==="due"&&!mine);
  return <article className="pc-sheet">
    <header><div><small>{t.issuer}{t.exchange?" 向 ":" 托 "}{t.holder||"有缘人"}{loan?" 借款":sale?" 购入":""}　·　第 {j.version} 版</small><h3>{t.title}</h3></div>
      <strong className="pc-seal">{loan&&owed?"待归还":stages[j.stage]}</strong></header>
    <p className="pc-prose">{j.version>1&&<small>商议原话　·　给付按下方第 {j.version} 版条款<br/></small>}{t.text}</p>
    <dl>
      {t.freeform?<>
        <dt>类型</dt><dd>自由约定</dd>
      </>:<>
        <dt>去处</dt><dd>{targetText(t)}</dd>
        <dt>{loan?"还款":sale?"货物":"验收"}</dt><dd>{loan?t.issuer+"还给"+t.holder+"，不计利息":sale?t.holder+"交付「"+t.subject+"」一件":goals[t.kind]+"「"+t.subject+"」"+(t.returnProof?"，带回"+(j.origin||"原处")+"交差":"")}</dd>
        <dt>{loan?"本金":sale?"成交价":"报酬"}</dt><dd>{payText(t.reward,j.currency)} · {loan?(owed?"已放款，待归还":j.payment==="paid"?"本金已还":"确认后放款"):sale?(j.stage==="done"?"钱货两清":"确认后同时交割"):modes[t.mode]+(!draft?" · "+payment[j.payment]:"")}</dd>
        <dt>期限</dt><dd>{t.until?"最迟 "+formatCalendarDay(t.until):"不限期"}{j.xp?"　行旅历练 +"+j.xp:""}</dd>
      </>}
      <dt>知情</dt><dd>{[...new Set([t.issuer,t.holder,...(t.witnesses||[])].filter(Boolean))].join("、")}{s==="open"?" · 公开榜文":""}</dd>
    </dl>
    {j.proof&&<p className="pc-proof"><CircleCheck/>{j.proof}</p>}
    {j.log.length>0&&<div className="pc-reply"><b>最近动静</b><p>{j.log.at(-1)?.line}</p></div>}
    {s==="draft"&&!publicDraft&&<p>{mustMeet?"请回到"+n+"面前继续商议。":t.freeform?(someone?n+"已同意第 "+j.version+" 版。确认后双方照原话立约。":"先听听"+n+"的意见。改动条款后，双方都要重新同意。"):someone?n+"已同意第 "+j.version+" 版。"+(loan?"确认后，"+t.holder+"借出本金给"+t.issuer+"。":sale?"确认后钱货同时交割。":"确认后按"+modes[t.mode]+"给付 "+payText(t.reward,j.currency)+"，条款封存。"):"先听听"+n+"的意见。改动条款后，双方都要重新同意。"}</p>}
    {s==="open"&&<p>随时辰和行程传开。询价不占名额，也可能无人接榜。</p>}
    {assigned&&mine&&<p>{t.freeform?"办妥后可点「标记办成」。":moving?"还在路上。先处理途中事件。":wrong?"下一站 · "+at:"人在"+v.place+"，可以核对现场条件。"}</p>}
    {assigned&&!mine&&!h?.incoming&&<p>等{n}回信。{t.returnProof||needPickup?"请在"+j.origin+"交接。":""}</p>}
    {h&&t.hunt&&<fieldset className="pc-track" disabled={!!desk.busy}>
      <strong>{h.incoming?"有人悬赏你":aims[t.hunt.aim]+" · "+t.subject}</strong>
      <p>{h.description}　·　线索在{h.lead}</p>
      {s==="proved"&&h.joined&&<button onClick={onMap}>回{j.origin}交差</button>}
      {s==="active"&&j.stage!=="broken"&&<div className="pc-row">
        {h.incoming?<>{h.identified?<><span>{t.holder}追到这里了</span><button onClick={()=>onScene?.(t.holder,"我拦住"+t.holder+"，问清是谁出的赏钱。")}>交涉</button><button onClick={()=>onScene?.(t.holder,"我迎战"+t.holder+"，设法击退对方。")}>迎战</button></>:<span>留意追兵的动静</span>}<button onClick={onMap}>另寻去处</button></>:<>
        {h.joined&&<span>同行 · {v.party.join("、")}</span>}
        {t.hunt.together&&!h.joined&&<button onClick={()=>job("join")}>与{t.holder}会合</button>}
        {(h.joined||mine)&&<><button onClick={onMap}>循迹前往</button>
          {!h.result&&<button className="pc-ink" disabled={wrong||moving} onClick={()=>job("inspect")}>当面辨认</button>}</>}
        {h.identified&&!h.result&&onScene&&<>
          <button onClick={()=>onScene(t.subject,"我上前与"+t.subject+"交涉，问清这桩委托的来由。")}>先谈谈</button>
          {t.hunt.aim!=="find"&&<button onClick={()=>onScene(t.subject,"我尝试"+(t.hunt?.aim==="kill"?"击杀":"击败")+t.subject+"。")}>写入行动</button>}
          {h.joined&&<button disabled={h.began!=null} onClick={()=>job("inspect",{to:"assist"})}>请{t.holder}出手</button>}</>}
        {h.joined&&onScene&&<button onClick={()=>onScene(t.holder,"我转向"+t.holder+"，")}>另作打算</button>}
        {!h.result&&<><select aria-label="提供追索线索" value={lead} onChange={e=>setLead(e.target.value)}><option value="">另有线索…</option>{v.places.filter(p=>p!==h.lead).map(p=><option key={p}>{p}</option>)}</select><button disabled={!lead||moving} onClick={()=>{job("lead",{to:lead});setLead("")}}>更新去处</button></>}
        {h.result&&<b>{h.result}</b>}</>}
      </div>}
    </fieldset>}
    {!h?.incoming&&<fieldset className="pc-row" disabled={!!desk.busy}>
      {s==="draft"&&!mustMeet&&(publicDraft?<button className="pc-ink" onClick={()=>job("post")}><Megaphone/>确认挂榜</button>:
        someone?<button className="pc-ink" onClick={()=>job("agree")}><CircleCheck/>确认这版</button>:<button className="pc-ink" onClick={()=>job("respond")}><Send/>请{n}答复</button>)}
      {draft&&!mustMeet&&<button onClick={()=>desk.start(publicDraft?"public":"draft","",j)}>修改草案</button>}
      {draft&&<button onClick={()=>job("withdraw")}>{s==="open"?"撤榜":"撤回"}</button>}
      {assigned&&mine&&(!h||h.result||s==="proved")&&<>{!t.freeform&&!v.city&&<button onClick={onMap}><MapPin/>地图</button>}
        <button className="pc-ink" disabled={!t.freeform&&(moving||wrong)} onClick={()=>job(s==="proved"?"deliver":needPickup?"pickup":"perform")}>{t.freeform?"标记办成":s==="proved"?"带凭据交差":needPickup?"领取托付物":t.kind==="delivery"?"交给收件人":t.kind==="collect"?"交验实物":"核验行动"}</button></>}
      {owed&&!mine&&<button className="pc-ink" onClick={()=>job("pay")}>{loan?"归还本金":"如约给付"}</button>}
      {canBreak&&<button className="pc-red" onClick={()=>setConfirm(x=>!x)}>毁约</button>}
      {confirm&&<div className="pc-alert">原约和责任人会保留下来。{j.payment==="paid"?"先付的钱不自动退。":j.payment==="held"?(mine?"押赏会退给委托人。":"押赏继续保管，对方履约仍可领。"):"欠款不会抹去。"}
        <div className="pc-row"><button onClick={()=>setConfirm(false)}>继续履约</button><button className="pc-red" onClick={()=>job("breach")}>确认毁约</button></div></div>}
    </fieldset>}
    <details><summary>看约定记录 · {j.log.length} 条</summary>
      {j.history?.map((prev,i)=><p key={i}>旧稿 · {prev.text}　{payText(prev.reward,j.currency)} · {modes[prev.mode]}</p>)}
      {j.log.map((e,i)=><p key={i}>{formatCalendarDay(e.day)}　{e.line}<small>知情者　{e.knownBy.join("、")}</small></p>)}
      {!h?.incoming&&!draft&&v.present.length>0&&<div className="pc-row"><select value={to} aria-label="告诉在场的人" onChange={e=>setTo(e.target.value)}><option value="">选择听众</option>{v.present.map(x=><option key={x}>{x}</option>)}</select>
        <button disabled={!!desk.busy||!to} onClick={()=>job("tell",{to})}>转述近况</button></div>}
    </details>
  </article>;
}

export function PactWorkspace({desk,onMap,onScene,onChat,children}:{desk:Desk;onMap:()=>void;onScene?:OnScene;onChat?:(name:string)=>void;children:ReactNode}){
  const v=desk.view, menu=desk.menu;
  const selected=v?.jobs.find(j=>j.id===desk.picked)||v?.jobs[0];
  const myBounties=(v?.jobs||[]).filter(j=>j.terms.issuer===v?.me&&(j.stage==="open"||(j.stage==="active"&&(!j.terms.exchange))));
  return <>
    <div className="pc-work">
      <div className="pc-nav" style={desk.contact?{gridTemplateColumns:"1fr 1fr"}:undefined}>
        {!desk.contact&&<button aria-pressed={menu==="board"} onClick={()=>desk.start("board")}><Landmark/>悬赏榜</button>}
        <button aria-pressed={menu==="journal"} onClick={()=>desk.start("journal")}><ScrollText/>约定簿{v?.jobs.length?" · "+v.jobs.length:""}</button>
        <button aria-pressed={menu==="draft"} onClick={()=>desk.start("draft")}><Users/>提出约定</button>
        {!desk.contact&&<button aria-pressed={menu==="public"} onClick={()=>desk.start("public")}><Megaphone/>我发悬赏</button>}
      </div>
      {menu==="board"&&!desk.contact&&myBounties.length>0&&v&&(
        <section className="pc-board-posts" data-testid="my-posted-bounties" aria-label="我贴的悬赏">
          <div className="pc-board-posts-h">
            <b>我贴的悬赏 · {myBounties.length}</b>
            <button type="button" onClick={()=>desk.start("public")}>+ 发悬赏</button>
          </div>
          {myBounties.map(j=>{
            const lastNpc=[...j.log].reverse().find(l=>l.actor&&l.actor!==v.me&&l.actor!=="榜房");
            const talkTo=j.terms.holder||lastNpc?.actor||"";
            return <article key={j.id} className="pc-post-card">
              <div className="pc-post-head">
                <strong>{j.terms.title}</strong>
                <span>{j.stage==="open"?"挂榜中 · NPC 可读":j.terms.holder?`已被 ${j.terms.holder} 揭榜`:stages[j.stage]}</span>
              </div>
              <p className="pc-post-text">{j.terms.text}</p>
              {lastNpc&&<p className="pc-post-reply">近期回帖：{lastNpc.line}</p>}
              <div className="pc-row">
                {j.stage==="open"&&<button type="button" className="pc-ink" disabled={!!desk.busy} onClick={()=>void desk.post({action:"tick"})}>{desk.busy==="tick"?"等回音…":"看看谁来问榜"}</button>}
                {talkTo&&onChat&&<button type="button" onClick={()=>onChat(talkTo)}>给{talkTo}传音</button>}
                <button type="button" onClick={()=>{desk.setPicked(j.id);desk.start("journal")}}>详情</button>
                {j.stage==="open"&&<button type="button" className="pc-red" disabled={!!desk.busy} onClick={()=>void desk.post({action:"withdraw",id:j.id,version:j.version})}>撤榜</button>}
              </div>
            </article>;
          })}
        </section>
      )}
      {menu!=="board"&&<>
        {desk.error&&<div role="alert" className="pc-alert">{desk.error} <button onClick={()=>void desk.refresh()}>重读</button></div>}
        {desk.busy&&<div role="status" className="pc-status">{["respond","tick","interpret"].includes(desk.busy)?"正在等回信，条款和钱物尚未变动…":"正在入册…"}</div>}
        {!v&&!desk.error&&<p>正在展开约定簿…</p>}
        {v&&(menu==="draft"||menu==="public")&&(v.city?<CityForm key={desk.editing?.id||"new"} desk={desk} v={v}/>:<Form key={menu+(desk.editing?.id||"")} desk={desk} v={v}/>)}
        {menu==="journal"&&desk.session&&!desk.contact&&<OathJournal session={desk.session} key={desk.session}/>}
        {menu==="journal"&&v&&<>
          {v.needsTick&&<button disabled={!!desk.busy} onClick={()=>void desk.post({action:"tick"})}>听听新动静 · 推演</button>}
          {selected?<div className="pc-spread">
            <div className="pc-index">{v.jobs.map(j=><button key={j.id} aria-pressed={selected.id===j.id} onClick={()=>desk.setPicked(j.id)}>
              <span>{j.terms.title}</span><small>{stages[j.stage]} · {j.terms.freeform?"自由":j.terms.name}</small><ChevronDown/></button>)}</div>
            <Detail key={selected.id+selected.version+selected.stage} desk={desk} v={v} j={selected} onMap={onMap} onScene={onScene}/>
          </div>:<div className="pc-empty"><Feather/><h3>暂无委托约定</h3><p>把刚才说好的事写下来，问问对方愿不愿意。</p><button className="pc-ink" onClick={()=>desk.start("draft")}>提出约定</button></div>}
        </>}
      </>}
    </div>
    {menu==="board"&&children}
  </>;
}
