"use client";
import { useEffect, useRef, useState } from "react";
import type { afterView } from "@/core/game/battle-aftermath";
import { notifyLedgerChanged } from "@/core/game/ledger-bus";
import css from "./BattleAfter.module.css";

type View=ReturnType<typeof afterView>;
type Props={sessionId:string; battleId:string};
const route="/api/game/battle/aftermath";
const names:Record<string,string>={
  talk:"对话",demand:"索要",advise:"建议",release:"放行",capture:"抓住",humiliate:"羞辱",
  contract:"奴隶契",dual:"双修",castrate:"阉割",kill:"击杀",take:"拾取",bury:"安葬",
  report:"交官",leave:"离开",flee:"逃离",jail:"入牢",summon:"召回",
};

type Receipt = View["settlements"][number];
const metrics = { hp:"气血", spirit:"灵力", points:"修为", experience:"心法经验" } as const;

function splitTag(raw:string):{tag?:string; text:string} {
  const lead=raw.match(/^（(商议(?:不)?注入精元)）\s*/);
  if (lead) {
    const rest=raw.slice(lead[0].length).trim();
    return { tag: lead[1].includes("不注入") ? "不注入" : "注入精元", text: rest || raw };
  }
  const tail=raw.match(/\s*（((?:不)?注入精元)）$/);
  if (tail) {
    const rest=raw.slice(0,raw.length-tail[0].length).trim();
    return { tag: tail[1].includes("不注入") ? "不注入" : "注入精元", text: rest || raw };
  }
  return { text: raw };
}

function Conversation({turns,name}:{turns:Receipt["dialogue"];name:string}) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  },[turns]);
  if (!turns.length) return null;
  return <div className={css.talk} ref={list} role="log" aria-label="交谈" tabIndex={0}>
    {turns.map((turn,i)=>{
      const parsed=splitTag(turn.text);
      return <div key={i}>
        <p><b>你</b><span>{parsed.tag && <i className={css.tag}>{parsed.tag}</i>}{parsed.text}</span></p>
        {turn.reply && <p><b>{name}</b><span>{turn.reply}</span></p>}
      </div>;
    })}
  </div>;
}

function Settlement({receipt,onOpenFamily}:{receipt:Receipt;onOpenFamily?:()=>void}) {
  const {people, essenceCost, dialogue, pendingFamily} = receipt;
  return <section className={css.result} aria-label="双修结算">
    <h3>双修结算 <small>{essenceCost ? "注入精元 · 凝元 "+essenceCost+"（行功回灵）" : "不注入精元"}</small></h3>
    <Conversation turns={dialogue} name={people[1].name}/>
    <p className={css.union}>{people[0].name}与{people[1].name}合欢双修一周天。</p>
    <div className={css.people}>
      {people.map(({name,before,after,breakthrough})=><article key={name}>
        <h4>{name}</h4>
        {after.realm && <small>{breakthrough ? before.realm+" → " : ""}{after.realm}</small>}
        <dl>{(Object.keys(metrics) as (keyof typeof metrics)[]).map(k=>{
          const diff = after[k]-before[k];
          return <div key={k}>
            <dt>{metrics[k]}</dt>
            <dd>{before[k]} → {after[k]} <em data-gain={diff>0}>{diff>0?"+"+diff:diff||"—"}</em></dd>
          </div>;
        })}</dl>
      </article>)}
    </div>
    {pendingFamily && <button type="button" className={css.family} onClick={onOpenFamily}>家事 · 孕讯待确认</button>}
  </section>;
}

export function BattleAfter({sessionId,battleId}:Props) {
  const box=useRef<HTMLDialogElement>(null);
  const request=useRef<AbortController|null>(null);
  const [state,setState]=useState<View>();
  const [busy,setBusy]=useState(false);
  const [message,say]=useState("");
  const [selected,pick]=useState("");
  const [op,choose]=useState("");
  const [words,write]=useState("");
  const [item,select]=useState("");
  const [essence,invest]=useState<boolean>();
  const [loot,mark]=useState<string[]>([]);
  const [contact,link]=useState<{id:string;name:string}>();
  const row=state?.choices.find(x=>x.id===selected)??state?.choices[0];
  const subject=contact??row;
  const talking=["talk","advise","humiliate","demand","dual","contract"].includes(op);
  const offer=op==="dual" ? row?.practice : undefined;
  const canStart=offer && (essence===false || (essence===true && offer.canInvest));
  const ready=!!subject && !!op && (op!=="dual"||canStart) && (op!=="take"||!!loot.length) &&
    (!["talk","demand","advise"].includes(op)||!!words.trim()||!!item);
  useEffect(()=>()=>{request.current?.abort();},[]);
  function reset(action="",person?:{id:string;name:string}){
    choose(action);link(person);write("");select("");mark([]);invest(undefined);
  }
  async function sync(commit=false,discuss=false) {
    const action=discuss?"talk":op;
    const allowed=discuss ? !!offer && !!words.trim() : ready;
    if(request.current || (commit&&(!state||!allowed)))return;
    const ctrl=new AbortController();
    request.current=ctrl;setBusy(true);
    if(!commit){setState(undefined);say("");reset();pick("");}
    try {
      const args=commit?{
        sessionId,battleId,target:subject?.id,token:state!.token,op:action,
        essence:action==="dual"?essence:undefined,
        discussion:discuss && essence!==undefined ? (essence?"invest":"keep") : undefined,
        text:talking?words.trim():undefined,
        item:op==="demand"&&item?item:undefined,
        amount:op==="demand"&&!item&&/^\d+$/.test(words.trim())?Number(words):undefined,
        loot:op==="take"?loot:undefined,
      }:null;
      const r=await fetch(route+(commit?"":"?sessionId="+encodeURIComponent(sessionId)),{
        cache:"no-store",signal:ctrl.signal,...(args?{
          method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(args),
        }:{}),
      });
      const value=await r.json();
      if(ctrl.signal.aborted)return;
      if(!Array.isArray(value?.choices) || !value.token)throw Error(value?.error||"未能核对战局。");
      if(value.battleId!==battleId){
        setState(undefined);reset();say("这场交锋已经结束。");return;
      }
      setState(value);
      if(!r.ok||!value.ok) {
        say(value.error||"战局已变。");reset();return;
      }
      const same = value.choices.find((c:View["choices"][number])=>c.id===row?.id);
      const settled = value.settlements?.some((s:Receipt)=>s.id===row?.id);
      if (commit && op==="dual" && same?.practice) {
        write("");
        if (essence && !same.practice.canInvest) invest(undefined);
      } else {
        reset(commit && op==="talk" && same?"talk":"");
      }
      if (commit && (action==="talk" || action==="dual")) {
        if (action==="dual") say(settled ? "" : "结算待核对。");
        else say(value.stock ? "暂未得到本人答复。" : "");
      } else {
        say(value.line||(!value.choices.length&&!value.settlements?.length?"此处已了结。":""));
      }
      if(commit)notifyLedgerChanged("world");
    } catch {
      // 回包丢失，无法确认是否已入账。下一步先读当前状态，绝不自动重发。
      if(!ctrl.signal.aborted){setState(undefined);reset();say("战局待核对。");}
    } finally {
      if(request.current===ctrl){request.current=null;setBusy(false);}
    }
  }
  return <>
    <button type="button" onClick={()=>{box.current?.showModal();void sync();}}>战后</button>
    <dialog aria-label="战后处置" ref={box} className={css.modal}
      onCancel={e=>{if(busy)e.preventDefault();}}>
      <div className={css.head}>
        <strong>战后</strong>
        <button type="button" disabled={busy} onClick={()=>box.current?.close()}>收起</button>
      </div>
      <fieldset disabled={busy} className={css.body}>
        {state?.settlements?.map(receipt=><Settlement key={receipt.id} receipt={receipt} onOpenFamily={()=>{
          box.current?.close();
          window.dispatchEvent(new CustomEvent("storyloom:open-family"));
        }}/>)}
        {state && state.choices.length>1 && <div className={css.actions}>
          {state.choices.map(c=><button type="button" key={c.id} aria-pressed={c.id===row?.id}
            onClick={()=>{pick(c.id);reset();say("");}}>{c.name}</button>)}
        </div>}
        {row && <>
          <h3>{row.winner} <small>击倒</small> {row.name}</h3>
          <Conversation turns={row.dialogue} name={row.name}/>
          <div className={css.actions} aria-label="可选处置">
            {row.actions.filter(k=>Object.hasOwn(names,k)).map(k=>
              <button key={k} type="button" aria-pressed={op===k&&!contact} onClick={()=>reset(k)}>{names[k]}</button>)}
          </div>
        </>}
        {state && <div className={css.actions}>
          {state.captives.map(c=><button key={c.id} type="button" onClick={()=>reset("jail",c)}>{c.name} · 入牢</button>)}
          {state.summons.map(c=><button key={c.id} type="button" onClick={()=>reset("summon",c)}>{c.name} · 召回</button>)}
        </div>}
        <div role="status" aria-live="polite">{busy?"稍候…":message}</div>
        {op && subject && <form className={css.form} onSubmit={e=>{e.preventDefault();void sync(true,!!offer);}}>
          <b>{offer?"合欢双修":names[op]} · {subject.name}</b>
          {offer && <>
            <div className={css.options} role="radiogroup" aria-label="精元">
              <label><input type="radio" name="essence" checked={essence===false}
                onChange={()=>invest(false)}/>不注入</label>
              <label><input type="radio" name="essence" checked={essence===true} disabled={!offer.canInvest}
                onChange={()=>invest(true)}/>注入精元</label>
            </div>
            <small className={css.price}>灵力 {offer.spirit} · {offer.canInvest
              ? "凝元耗 "+offer.cost+"（行功回灵），各增修为 "+offer.bonus
              : "凝元需 "+offer.cost}
              {essence && offer.familyEligible && " · 可能有孕"}</small>
            {essence===undefined && <small className={css.hint}>选择精元方式</small>}
          </>}
          {op==="demand"&&row&&<select aria-label="索取物品" value={item} onChange={e=>select(e.target.value)}>
            <option value="">自拟条件</option>
            {row.known.map(n=><option key={n} value={n}>{n}</option>)}
          </select>}
          {talking&&<input aria-label="战后说话" value={words} maxLength={360}
             placeholder={op==="demand"?"索取何物，或填写钱数…":op==="advise"?"向胜者提议…":"说一句…"}
             onChange={e=>write(e.target.value)}/>}
          {op==="take"&&row?.loot.map(x=><label key={x.id}><input type="checkbox" checked={loot.includes(x.id)}
            onChange={e=>mark(e.target.checked?[...loot,x.id]:loot.filter(id=>id!==x.id))}/>{x.name} × {x.quantity}</label>)}
          <div className={css.actions}>
            <button type="button" onClick={()=>reset()}>撤销</button>
            {offer ? <>
              <button type="submit" disabled={!words.trim()||busy}>说一句</button>
              <button type="button" className={css.confirm} disabled={!ready||busy}
                onClick={()=>void sync(true)}>开始双修</button>
            </> : <button type="submit" className={css.confirm} disabled={!ready||busy}>确认</button>}
          </div>
        </form>}
        {!state&&!busy&&<button type="button" onClick={()=>void sync()}>重看</button>}
      </fieldset>
    </dialog>
  </>;
}
