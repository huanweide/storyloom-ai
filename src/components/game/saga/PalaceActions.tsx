"use client";

import {formatCalendarDay} from "@/core/game/world-clock";
import {useEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import type {publicVisit} from "@/core/game/night-story-server";
import {PalaceService} from "./PalaceService";
import {RoyalCourt} from "./RoyalCourt";
import {CryJusticeModal} from "./JusticeCourtRoom";
import styles from "./PalaceActions.module.css";

type Visit=ReturnType<typeof publicVisit>;
type Props={
  x:Visit; busy:boolean; error?:string; currency?:string; talk?:(name:string,draft?:string)=>void;
  act:(op:string,body?:Record<string,unknown>)=>Promise<boolean>;
  appeal:(data:Record<string,unknown>)=>Promise<void>;
};
const ways=[
  ["persuade","游说","打算怎样说服守卫？","守卫会追问来意，谁能替你作证？"],
  ["scheme","布计","把你的计策写在这里…","何时动身，借什么遮掩，遇到盘问又怎样脱身？"],
  ["sneak","潜入","写下路线和时机，也可直接动身。","一旦被捉，便会押回卫所。离宫后须重新过关。"],
  ["force","强闯","准备如何破阵？也可径直闯关。","宫中高手当值。败下阵来，会被押回卫所。"],
] as const;
const rooms=[["court","外朝"],["archive","通政司"],["garden","内苑"],["gaol","诏狱"],["throne","御前殿"]] as const;
const titles={plan:"自拟过关之策",writ:"签领探视牒",notice:"皇榜 · 内苑巡禁",cells:"诏狱监簿",ruling:"上次过关结果"};
type Mode=keyof typeof titles|"";

export function PalaceActions({x,busy,act,appeal,error,talk,currency="灵石"}:Props){
  const [mode,open]=useState<Mode>("");
  const [chosen,choose]=useState("");
  const [text,write]=useState("");
  const [plan,compose]=useState("");
  const [way,setWay]=useState("persuade");
  const [ask,setAsk]=useState("");
  const [question,editQuestion]=useState("");
  const [cry,setCry]=useState<{label:string;trialId:string}|null>(null);
  const [pending,setPending]=useState(false);
  const [failed,fail]=useState(false);
  const dialog=useRef<HTMLDialogElement>(null);
  const posting=useRef(false);
  const locked=busy||pending;
  useEffect(()=>{
    const node=dialog.current;
    if(!mode||!node)return;
    if(node.showModal)node.showModal();else node.setAttribute("open","");
    return ()=>node.close?.();
  },[mode]);
  const p=x.palace;
  if(!p)return null;
  const {room,palace:pass}=x.v;
  const gate=!room;
  const target=p.cells.find(t=>t.id===ask)||p.cells[0];
  const canSpeak=!!p.staff.length&&!p.hidden;
  const privateDoors=(p.family||[]).filter(c=>c.wing===room&&c.active).map(c=>[c.id,c.room] as const);
  const dests=[...rooms,...privateDoors].filter(([id])=>(!gate||id==="court")&&(!p.allowed.includes(id)||pass.covert.includes(id)));
  const dest=dests.find(([id])=>id===chosen)||dests[0];
  const method=ways.find(([id])=>id===way)!;
  const show=(next:Mode)=>{fail(false);open(next)};
  const close=()=>{if(!posting.current)show("")};
  const submit=async(op:string,body:Record<string,unknown>={})=>{
    if(locked||posting.current)return;
    posting.current=true;setPending(true);fail(false);
    try{
      if(await act(op,body)){
        if(op==="palaceVisit"){editQuestion("");return}
        show("");write("");compose("");
      }else fail(true);
    }finally{posting.current=false;setPending(false)}
  };
  const talking=mode==="writ";
  const writeReason="探视缘由";
  const badge=p.edict?"奉旨入宫":p.onDuty||p.sovereign?"核对门籍":"出示凭信";
  const night=x.clock.period===3;
  const gateOpen=p.allowed.includes("court");
  const hasAccess=(id:string)=>p.allowed.includes(id)&&!pass.covert.includes(id);
  const canUpgrade=(p.onDuty||p.sovereign)&&!hasAccess("gaol")||
    (p.edict||p.sovereign)&&(!hasAccess("garden")||!hasAccess("throne"));
  const sealHint=p.closing?"天明再来验印":p.edict?"御前有旨，验名入内":"交值守查验";
  return <>
    <RoyalCourt key={room} x={x} busy={locked} act={act} currency={currency} error={error} talk={talk} scheme={(id,night)=>{choose(id);setWay(night?"sneak":"scheme");show("plan")}}/>
    <PalaceService key={"duty-"+room+":"+ (pass.service.shift?.accord?.name||"")} x={x} busy={locked} act={act} currency={currency} error={error} talk={talk}/>
    {(gate||room==="court")&&gateOpen&&canUpgrade&&!p.access.wanted&&
      <button type="button" data-op="palaceSeal" disabled={!canSpeak||p.closing} onClick={()=>void submit("palaceSeal")}>{badge}<small>{sealHint}</small></button>}
    {room==="archive"&&!p.allowed.includes("gaol")&&canSpeak&&
      <button type="button" data-op="gate-writ" disabled={p.closing} onClick={()=>show("writ")}>签领探视牒<small>{p.closing?"天明再来领牒":"具名探问命案"}</small></button>}
    {(gate||room==="court")&&<button type="button" data-op="palaceNotice" onClick={()=>show("notice")}>皇榜<small>内苑巡禁 · 赏 20 {currency}</small></button>}
    {room==="court"&&canSpeak&&!p.access.wanted&&!pass.duty&&<button type="button" data-op="palaceDuty" disabled={p.closing} onClick={()=>void submit("palaceDuty")}>揭榜领巡签<small>{p.closing?"待天明再领":"去内苑查角门"}</small></button>}
    {room==="garden"&&canSpeak&&pass.duty==="patrol"&&(["east","west"] as const).map(side=>
      <button type="button" key={side} data-op={"inspect-"+side} disabled={p.closing||pass.checked===side}
        onClick={()=>void submit("palaceInspect",{side})}>查{side==="east"?"东":"西"}廊角门<small>{p.closing?"天明换防":pass.checked===side?"封泥完好":"查验门闩与铅封"}</small></button>)}
    {room==="throne"&&canSpeak&&pass.duty==="found"&&<button type="button" data-op="palaceDebrief" onClick={()=>void submit("palaceDebrief")}>御前复命<small>呈上角门断封</small></button>}
    {room==="gaol"&&<button type="button" data-op="gate-cells" onClick={()=>show("cells")}>查阅监簿<small>{p.cells.length?"在押 "+p.cells.length+" 人":"今日无在押重犯"}</small></button>}
    {dest&&<button type="button" data-op="gate-plan" onClick={()=>show("plan")}>自拟过关之策<small>游说、布计、潜入或强闯</small></button>}
    {!p.observed&&<button type="button" data-op="palaceObserve" onClick={()=>void submit("palaceObserve")}>观察换防<small>留意交班的空当</small></button>}
    {pass.ruling&&<button type="button" data-op="gate-ruling" onClick={()=>show("ruling")}>查检定<small>{pass.ruling.split(" · ")[0]} · 上次经过</small></button>}
    {mode&&createPortal(<dialog className={styles.desk} ref={dialog} aria-label={titles[mode]}
      onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===e.currentTarget)close()}}>
      <div className={styles.frame}>
        <header><span aria-hidden="true">{mode==="cells"?"狱":mode==="notice"?"榜":mode==="plan"?"策":mode==="ruling"?"验":"牒"}</span>
          <h2>{titles[mode]}</h2><button type="button" aria-label="收起" disabled={pending} onClick={close}>收起 ×</button>
        </header>
        <fieldset className={styles.body} disabled={locked}>
          {talking&&<form onSubmit={e=>{e.preventDefault();void submit("palaceWrit",{text})}}>
            <label>{"探视人 · "+x.city.me+"　请写明为何来探监。"}
              <textarea aria-label={writeReason} maxLength={600} rows={4} value={text} onChange={e=>write(e.target.value)} placeholder={"写下所探之案与来意…"}/>
            </label>
            <footer><small>{"探视牒今日有效，须有在押重犯。"}</small>
              <button className={styles.primary} type="submit" data-op={"palaceWrit"} disabled={!text.trim()}>{"署名领牒"}</button></footer>
          </form>}
          {mode==="plan"&&dest&&<form onSubmit={e=>{e.preventDefault();void submit("palaceTry",{approach:way,plan,room:dest[0]})}}>
            <div className={styles.to}>
              <label>欲往 <select value={dest[0]} onChange={e=>choose(e.target.value)} aria-label="目标宫门">{dests.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
              <small>{p.observed?"已探明换防":"尚未探明换防"} · 戒备 {p.alert}/5</small>
            </div>
            <div role="group" aria-label="过关方式" className={styles.ways}>{ways.map(([id,name])=>
              <button type="button" key={id} aria-pressed={id===way} onClick={()=>setWay(id)}>{name}</button>)}</div>
            <label>{method[3]}<textarea rows={4} maxLength={600} aria-label="我的计策" placeholder={method[2]} value={plan} onChange={e=>compose(e.target.value)}/></label>
            <footer><small>耗一次行动 · {plan.length} / 600</small>
              <button className={styles.primary} type="submit" data-op="palaceTry" disabled={!plan.trim()&&["persuade","scheme"].includes(way)}>{method[1]}{["force","sneak"].includes(way)?" · 失手收押":"过关"}</button></footer>
          </form>}
          {mode==="notice"&&<>
            <h3>金吾卫征巡禁一人</h3>
            <p>内苑角门屡有失守。凡能查得实情，持断封至御前复命者，赏 20 {currency}。</p>
            <p>先经承明门验放，至外朝当面领巡签。每日一签，天明换防。</p>
            {pass.duty&&<pre>{pass.record}</pre>}
            {room==="court"&&!pass.duty&&canSpeak&&<footer><button type="button" className={styles.primary} disabled={p.closing} onClick={()=>void submit("palaceDuty")}>揭榜领巡签</button></footer>}
          </>}
          {mode==="ruling"&&<><h3>{pass.ruling.split(" · ").slice(0,2).join(" · ")}</h3>
            {pass.lastPlan&&<pre>{pass.lastPlan}</pre>}<p>{pass.ruling.split(" · ").slice(2).join("　")}</p></>}
          {mode==="cells"&&<>{!target?<p>监簿上没有在押的命案重犯。</p>:<>
            <select aria-label="选取案卷" value={target.id} onChange={e=>{setAsk(e.target.value);editQuestion("")}}>{p.cells.map(c=><option key={c.id} value={c.id}>{c.name} · {c.charge}</option>)}</select>
            <small>{target.review?"复审中":"刑至 "+formatCalendarDay(target.until)}{target.heard===x.clock.day?"　今日已问过话":""}{target.fed===x.clock.day?"　已送饭":""}</small>
            {target.visits.length>0&&<pre>{target.visits.slice(-3).join("\n")}</pre>}
            {canSpeak&&<>
              <label>与{target.name}隔栏说话<textarea aria-label="探监问话" rows={2} placeholder="亲口问他…" maxLength={90} value={question} onChange={e=>editQuestion(e.target.value)}/></label>
              <footer>
                <button type="button" disabled={target.fed===x.clock.day} onClick={()=>void submit("palaceVisit",{id:target.id,food:true})}>送饭 · 3 {currency}</button>
                <button type="button" onClick={()=>{close();setCry({label:target.name+" · 代诉",trialId:target.id})}}>代为申冤</button>
                <button type="button" className={styles.primary} data-op="palaceVisit" disabled={!question.trim()||target.heard===x.clock.day} onClick={()=>void submit("palaceVisit",{id:target.id,text:question})}>问话</button>
              </footer>
            </>}
          </>}</>}
        </fieldset>
        {failed&&<p role="alert" className={styles.error}>{error||"没能办妥，原话还在。请稍后再试。"}</p>}
      </div>
    </dialog>,document.body)}
    <CryJusticeModal target={cry} locked={busy} onClose={()=>setCry(null)} onSubmit={async payload=>{if(cry)await appeal({trialId:cry.trialId,...payload})}}/>
  </>;
}
