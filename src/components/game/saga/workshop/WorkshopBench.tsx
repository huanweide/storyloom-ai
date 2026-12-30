"use client";
import { formatCalendarClock, formatCalendarDay } from "@/core/game/world-clock";
import { useEffect, useRef, useState } from "react";
import { notifyLedgerChanged } from "@/core/game/ledger-bus";
import { parseWorkshopIntent, type WorkshopView } from "@/core/game/workshop";
import { slotLabel } from "@/core/game/attire";
import { ArtisanResearch } from "./ArtisanResearch";
import styles from "./bench.module.css";

type Props={
  sessionId:string;
  seed:string;
  busy?:boolean;
  restricted?:string;
  onClose:()=>void;
  onWait:()=>Promise<void>;
  onStory:(text:string)=>void;
  onDraft:(text:string)=>void;
  onSend:(text:string)=>boolean;
};
const url="/api/game/world/workshop";
const modes=["托师定制","匠人新作","图样","委托簿","随身实物"] as const;
function stats(atk=0,def=0) {
  return [atk?"攻 +"+atk:"",def?"防 +"+def:""].filter(Boolean).join("　");
}
function stamp(n:string) {return "第 "+n.split(":").at(-1)+" 号"}
const names:Record<string,string>={temper:"增强，损耗增至15",reinforce:"加固，损耗降至5",study:"研讨",make:"亲制",order:"委托",ready:"买现货",refit:"改制",repair:"修整",equip:"穿戴",unequip:"卸下",claim:"领取",buy:"买料"};

export function WorkshopBench({sessionId,seed,busy:outsideBusy=false,restricted="",onClose,onWait,onStory,onDraft,onSend}:Props){
  const box=useRef<HTMLDialogElement>(null);
  const [v,show]=useState<WorkshopView>();
  const [tab,choose]=useState<typeof modes[number]>("托师定制");
  const [idea,write]=useState(seed);
  const sending=useRef(false);
  const [index,pick]=useState(0);
  const [text,type]=useState("");
  const [note,tell]=useState("");
  const [err,warn]=useState("");
  const [saving,lock]=useState(false);
  const busy=saving||outsideBusy;
  const [target,to]=useState("");
  const [confirm,ask]=useState("");
  const [preview,quote]=useState("");
  const load=async()=>{
    const res=await fetch(url+"?sessionId="+encodeURIComponent(sessionId),{cache:"no-store"});
    const d=await res.json();
    if(!res.ok)throw Error(d.error||"读取失败");
    show(d);
  };
  useEffect(()=>{
    const dialog=box.current;
    dialog?.showModal();
    load().catch(e=>warn(e.message));
    return ()=>dialog?.close();
  },[sessionId]);
  async function act(op:string,extra:Record<string,string>={}){
    if(!v||busy)return;
    lock(true);warn("");tell("");ask("");
    try {
      if(op==="wait"){await onWait();await load();return}
      const res=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({sessionId,revision:v.revision,address:v.address,op,...extra})});
      const next=await res.json();
      if(!res.ok){warn(next.error||"未能办妥");await load();return}
      show(next);tell(next.message);quote("");
      if(op==="intent")type("");
      notifyLedgerChanged("attire",v.me);
      const action=op==="intent"?parseWorkshopIntent(text,v).op:op;
      if(action==="order")choose("委托簿");
      if(["claim","make","ready","buyNovel"].includes(action||""))choose("随身实物");
    }catch{warn("交割回执未送达，请重读账目后核对。")}
    finally{lock(false)}
  }
  const r=v?.recipes[index]||v?.recipes[0];
  const forge=v?.kind==="sword";
  const kind=forge?"锻造坊":"制衣坊";
  const unavailable=restricted || (v?.period===3?"已打烊，明早再来。":v?.stopped?"师傅停工，可到委托簿退款。":v&&!v.kind?"请先到铺中。":"");
  const locked=busy||!!unavailable;
  const offer=v?.quote;
  const shortfall=offer&&v?Math.max(0,offer.fee-v.amount):0;
  const missing=offer?.needs.filter(name=>!v?.stock.some(s=>s.name===name&&s.count>0))||[];
  const money=(n:number)=>n+" "+(v?.currency||"");
  const paymentIssue=shortfall>0?"还差 "+money(shortfall):v&&v.orders.length>=8?"本铺积单已满，请先取货。":
    missing.length?"铺里暂缺"+missing.join("、")+"，补货后再来。":"";
  function submitStory(message:string){
    if(!v||locked||sending.current||!message.trim())return;
    sending.current=true;
    if(!onSend(message.trim())){
      sending.current=false;
      warn("当前行动还没结束，委托已留在此处。");
    }
  }
  const gear=v?.gear.filter(g=>g.forShop||v.recipes.some(x=>x.id===g.craft.recipe))||[];
  const available=r?.materials.every(m=>m.source);
  function interpret(){
    if(!v||!text.trim())return;
    try{
      const cmd=parseWorkshopIntent(text,v);
      const i=v.recipes.findIndex(x=>x.id===cmd.recipe);
      const pattern=v.recipes[i];
      if(i>=0){pick(i);choose("图样")}
      if(cmd.op==="claim")choose("委托簿");
      const item=v.gear.find(x=>x.craft.id===cmd.id);
      if(item)choose("随身实物");
      const price=cmd.op==="buy"?v.stock.find(s=>s.name===cmd.name)?.price:cmd.op==="order"?pattern.fee:cmd.op==="study"?6:cmd.op==="ready"?2*pattern.fee:cmd.op==="repair"?4:cmd.op==="refit"?7:0;
      const mats=cmd.op==="temper"?[forge?"泉水":"丝线"]:cmd.op==="reinforce"?[forge?"净布":"皮革"]:cmd.op==="refit"?[forge?"断刃":"净布"]:cmd.op==="order"||cmd.op==="make"?pattern.needs:[];
      const duration=cmd.op==="order"?formatCalendarDay(v.day+pattern.days)+" 取":cmd.op==="make"?(pattern.days>1?2:1)+" 时段":["study","refit","temper","reinforce"].includes(cmd.op||"")?"1 时段":"";
      quote([names[cmd.op!],pattern?.name||item?.name||cmd.name||v.orders.find(o=>o.id===cmd.id)?.name,...mats,price?money(price):"",duration].filter(Boolean).join(" · "));
      warn("");tell("");
    }catch(e){warn(e instanceof Error?e.message:"未辨明做法");quote("")}
  }
  return <dialog ref={box} className={styles.bench} aria-label={v?kind:"开坊"} data-forge={forge}
    onCancel={e=>{e.preventDefault();if(!busy)onClose()}}>
    <header><div><small>{v?.city}　／　{forge?"青砚剑斋":"霓裳阁"}</small>
      <h2>{v?kind:"开坊"} <span>{v&&v.keeper+" · "+v.age+"岁"}</span></h2></div>
      <div>{v&&<>{formatCalendarClock(v)}　<b>{money(v.amount)}</b></>}
        <button disabled={busy} onClick={onClose} aria-label="退出工坊">×</button></div>
    </header>
    {v&&<nav>{modes.map(t=><button key={t} aria-pressed={tab===t} onClick={()=>{if(t!==tab){tell("");warn("")}choose(t);ask("");quote("")}}>{t}
      {t==="托师定制"&&offer&&<sup>待定</sup>}
      {(t==="委托簿"||t==="随身实物")&&<sup>{t==="委托簿"?v.orders.length:gear.length}</sup>}</button>)}
    </nav>}
    <main key={tab}>
    {v&&tab==="托师定制"&&<>
      {offer&&<section className={styles.offer} aria-label="师傅报价">
        <div className={styles.row}>
          <div>
            <small>{offer.maker} 的报价　·　工单{offer.id}</small>
            <h3>{offer.name}</h3>
          </div>
          <div className={styles.fee}><b>{money(offer.fee)}</b><small>工料合计 · {offer.days} 日</small></div>
        </div>
        <dl>
          <dt>做法与限制</dt><dd>{offer.method}</dd>
          <dt>代备材料</dt><dd>{offer.needs.join("、")||"无须另备"}</dd>
          {Number.isFinite(offer.labor)&&<><dt>价目</dt><dd>料钱 {money(offer.fee-offer.labor)}　工钱 {money(offer.labor)}</dd></>}
          <dt>穿戴效果</dt><dd>{stats(offer.atk?offer.atk+1:0,offer.def?offer.def+1:0)||"不增加攻防"}</dd>
          <dt>交期</dt><dd>此刻交款，{formatCalendarDay(v.day+offer.days)} 起回本店自动交付。</dd>
        </dl>
        <div className={styles.actions}>
          <button type="button" className={styles.primary} disabled={locked||!!paymentIssue}
            onClick={()=>submitStory("照这个价，托你包办（工单"+offer.id+"）")}>照这个价，托你包办</button>
          <button type="button" disabled={locked}
            onClick={()=>submitStory("这单先不做了（工单"+offer.id+"）")}>这单先不做了</button>
          <small>{paymentIssue||"同意后支付 "+money(offer.fee)+"，师傅包工包料。"}</small>
        </div>
      </section>}
      <form className={styles.request} onSubmit={e=>{e.preventDefault();submitStory(idea)}}>
        <label htmlFor="workshop-idea">{offer?"还想改哪里？":"想请"+v.keeper+"做什么？"}</label>
        <textarea id="workshop-idea" rows={offer?2:4} aria-label="委托想法" disabled={busy}
          placeholder={forge?"请替我锻一枚玄铁令，背面刻山纹":"想裁一件防雨斗篷，内衬能拆下当薄被。"}
          value={idea} onChange={e=>{write(e.target.value);onDraft(e.target.value)}}/>
        <div className={styles.actions}>
          <button className={styles.primary} type="submit" disabled={locked||!idea.trim()}>交给师傅</button>
          <button type="button" disabled={busy||!idea.trim()} onClick={()=>onStory(idea)}>带回推演</button>
          <small>直接在正文开口。想先改一改，就带回推演。</small>
        </div>
      </form>
      {!offer&&<p className={styles.guide}>说清用途、样式或想保留的细节。师傅会在正文答复，回坊可查看工料总价和交期。包办免备料，同意报价后才付钱。</p>}
    </>}
    {v&&tab==="匠人新作"&&<ArtisanResearch study={v.innovation} locked={locked} ask={submitStory}
      amount={v.amount} money={money} stamp={stamp} buy={id=>act("buyNovel",{id})}/>}
    {v&&tab==="图样"&&r&&<div className={styles.desk}>
      <aside>{v.recipes.map((pat,i)=><button key={pat.id} aria-pressed={i===index} onClick={()=>{pick(i);quote("")}}>
        <span>{pat.name}<small>{slotLabel(pat.slot)}　{pat.skill?"已习得":pat.days+" 日完工"}</small></span>
        <em>0{i+1}</em>
      </button>)}</aside>
      <article>
        <div className={styles.row}><h3>{r.name}</h3><b>{r.atk||r.def?stats(r.atk,r.def)+" 起":"不增加攻防"}</b></div>
        <p>{r.method}</p>
        <div className={styles.materials}>{r.materials.map(m=>{
          const goods=v.stock.find(x=>x.name===m.name);
          return <div key={m.name}><div><strong>{m.name} × 1</strong><small>{m.source?m.source+" · 有 "+m.count:"还缺一份"}</small></div>
            {goods?<button disabled={locked||!goods.count||v.amount<goods.price} onClick={()=>act("buy",{name:m.name})}>{goods.count?"补一份 · "+money(goods.price):"已售罄"}</button>:
              <small>{m.name==="磨好的短刀"?"到剑炉磨断刃":m.name==="合身样衣"?"拿样衣到试衣间":"到裁案裁净布"}</small>}</div>})}
        </div>
        <div className={styles.row}>
          <button className={styles.primary} disabled={locked||!available||v.amount<r.fee} onClick={()=>act("order",{recipe:r.id})}>
            委托{v.keeper} · {money(r.fee)}<small>{formatCalendarDay(v.day+r.days)} 来取</small></button>
          {r.skill?<button disabled={locked||!available} onClick={()=>act("make",{recipe:r.id})}>亲手制作 · {r.days>1?2:1} 时段<small>{["","初学","熟练","精通"][r.skill]} · 越做越熟</small></button>:
            <button disabled={locked||v.amount<6} onClick={()=>act("study",{recipe:r.id})}>研讨图样 · {money(6)}<small>耗 1 时段，学会后可亲制</small></button>}
        </div>
        {(r.atk>0||r.def>0)&&<small>师傅手艺熟练，成品攻防各有效项再加 1。自己精通后可加 2。</small>}
        {index===0&&<div className={styles.shelf}><span>现货 · 余 {v.ready} 件</span><button disabled={locked||!v.ready||v.amount<2*r.fee} onClick={()=>act("ready",{recipe:r.id})}>直接买下 · {money(2*r.fee)}</button></div>}
      </article>
    </div>}
    {v&&tab==="委托簿"&&<>
      {!v.orders.length&&<p>本铺暂无待交付的委托。可请师傅包办，或在图样中自备材料。</p>}
      {offer&&<button onClick={()=>choose("托师定制")}>{offer.name} · 查看待定报价</button>}
      {v.orders.map(o=><article className={styles.line} key={o.id}><div><h3>{o.name} <small>{stamp(o.id)}</small></h3>
        <p>{o.maker}　收讫 {money(o.fee)}　{shift(o.used)}　·　{formatCalendarDay(o.due)} 交付</p>
        {o.managed&&<small>包办 · 到期回本店自动交付，停工可退款。</small>}</div>
        {v.stopped?<button disabled={busy||v.period===3||!!restricted} onClick={()=>act("refund",{id:o.id})}>{o.managed?"退回工料费":"取回原料与工钱"}</button>:
        o.managed?<b>{o.due>v.day?"还需 "+(o.due-v.day)+" 日":"已到期，回店交付"}</b>:
        <button className={styles.primary} disabled={locked||o.due>v.day} onClick={()=>act("claim",{id:o.id})}>{o.due>v.day?"还需 "+(o.due-v.day)+" 日":"领取成品"}</button>}</article>)}
      <small>委托留在原铺。自备材料的成品到期后请亲自领取。</small></>}
    {v&&tab==="随身实物"&&<>
      {!!v.returns.length&&v.returns.map(g=><div key={g.craft.id} className={styles.shelf}>
        <span>旧物 · {g.name}　{stamp(g.craft.id)}　耐久 {g.craft.durability}</span>
        <button disabled={locked} onClick={()=>act("redeem",{id:g.craft.id})}>赎回 · {money((g.price||0)+5)}</button></div>)}
      {!!gear.length&&<div className={styles.ops}>{v.extras.map(m=><button disabled={locked||!m.count} key={m.name} onClick={()=>act("buy",{name:m.name})}>
        {m.name} · {m.held?"已有":"缺料"}　{m.count?"补一份 "+money(m.price):"已售罄"}</button>)}</div>}
      {!gear.length&&!v.returns.length&&<p>还未携带{forge?"兵刃或甲胄":"本行衣物"}。领到成品后，可在这里试穿、改制或转手。</p>}
      {gear.map(g=>{
        const id=g.craft.id,p={id};
        const recipe=v.recipes.find(row=>row.id===g.craft.recipe);
        const martial=recipe?!!(recipe.atk||recipe.def):!!(g.effect?.atk||g.effect?.def);
        return <article className={styles.piece} key={id}>
          <div className={styles.row}><h3>{g.name} <small>{stamp(id)} · {g.worn?"在身":"收存"}</small></h3>
            <b>{stats(g.effect?.atk,g.effect?.def)||(g.effect?"不增加攻防":"攻防未详")}　·　耐久 {g.craft.durability}</b></div>
          <p>{g.craft.history.join(" → ")}</p>
          <small>{g.craft.cut==="temper"?"增强 · 每场损耗 15":g.craft.cut==="reinforce"?"加固 · 每场损耗 5":"原样 · 每场损耗 10"}　{!recipe?"图样未传授":!martial?recipe.method:recipe.skill?"两种改样互相替换，每次花 1 时段。":"先研讨图样可解锁两种改样。"}</small>
          <div className={styles.ops}>
            <button disabled={busy||!g.worn&&g.damaged} className={styles.primary} onClick={()=>act(g.worn?"unequip":"equip",p)}>{g.worn?"收起":"穿戴"}</button>
            {!!recipe?.skill&&<>
              {martial&&g.craft.cut!=="temper"&&<button disabled={locked||g.damaged} onClick={()=>act("temper",p)}>{forge?"泉水再淬 · 攻":"丝线密绗 · 防"} +2 · 损耗 15</button>}
              {g.craft.cut!=="reinforce"&&<button disabled={locked||g.damaged} onClick={()=>act("reinforce",p)}>{forge?"净布":"皮革"}加固 · 损耗 5</button>}
            </>}
            {martial&&g.craft.work<2&&<button disabled={locked} onClick={()=>act("refit",p)}>改制 +1 · {forge?"断刃":"净布"}、{money(7)}、1 时段</button>}
            {(g.craft.durability<100||g.damaged)&&<button disabled={locked} onClick={()=>act("repair",p)}>修整 · {money(4)}</button>}
            <button disabled={locked} onClick={()=>confirm===id+"sell"?act("sell",p):ask(id+"sell")}>{confirm===id+"sell"?"确认转卖":"转卖"} · {money(g.price||0)}</button>
            <button disabled={locked} onClick={()=>confirm===id+"cut"?act("salvage",p):ask(id+"cut")}>{confirm===id+"cut"?"确认拆解 · 仅退首份原料":"拆解"}</button>
            {!!v.companions.length&&<><select aria-label="选择同行人" value={target} onChange={e=>{to(e.target.value);ask("")}}><option value="">赠予同行人</option>{v.companions.map(n=><option key={n}>{n}</option>)}</select>
              {target&&<button disabled={locked} onClick={()=>act("give",{id,target})}>赠予{target}</button>}</>}
          </div>
        </article>})}
    </>}
    {!!v?.trades?.length&&<details className={styles.trades}>
      <summary>铺中来往 · 近期成交 {v.trades.length} 笔</summary>
      <ol>{[...v.trades].reverse().map(t=><li key={t.id}>
        <span>{formatCalendarDay(t.day)}</span><span>{t.buyer} 买下「{t.name}」</span><b>{t.price} {t.currency}</b>
      </li>)}</ol>
    </details>}
    {!v&&!err&&<p>正在核对铺中账目…</p>}
    </main>
    <footer>
      {v?.news&&tab!=="匠人新作"&&<p className={styles.news}><b>市井消息</b>　{v.news}</p>}
      <div className={styles.row}><span role={err?"alert":"status"} data-error={!!err||!!unavailable}>
        {err||unavailable||preview||note||(tab==="托师定制"?"备料亲制可到「图样」挑选，已付款的单子见「委托簿」。":tab==="匠人新作"?"学识影响研制进展，手艺影响试作成败。次日可回铺查看。":"上擂损耗耐久，耐久归零后须回坊修整。")}
      </span>
        {err&&<button disabled={busy} onClick={()=>{warn("");load().catch(e=>warn(e.message))}}>重读</button>}
        {v&&(tab==="匠人新作"||!!v.orders.length||v.period===3||!!missing.length)&&<button disabled={busy||!!restricted} onClick={()=>act("wait")}>等到明早</button>}
      </div>
      {v&&tab!=="托师定制"&&tab!=="匠人新作"&&<form onSubmit={e=>{e.preventDefault();if(!locked&&text.trim())preview?act("intent",{text}):interpret()}}>
        <input aria-label="按现成图样办理" disabled={busy} value={text} onChange={e=>{type(e.target.value);quote("")}} maxLength={100} placeholder={"例如，"+(forge?"请师傅用断刃和泉水锻一把寒泉剑":"我想研讨听雪斗篷")}/>
        <button className={styles.primary} disabled={locked||!text.trim()}>{preview?"照此办理":"问价与工序"}</button>
        <button type="button" disabled={busy||!text.trim()} onClick={()=>onStory(text)}>带回推演</button>
      </form>}
    </footer>
  </dialog>;
}
function shift(materials:string[]){return materials.join("、")}
