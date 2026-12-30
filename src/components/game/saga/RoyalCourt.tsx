"use client";
import {useRef,useState,useEffect,lazy,Suspense} from "react";
import {createPortal} from "react-dom";
import type {publicVisit} from "@/core/game/night-story-server";
import css from "./RoyalCourt.module.css";
const Figure=lazy(()=>import("./RoyalFigure"));
type Props={x:ReturnType<typeof publicVisit>;busy:boolean;error?:string;currency:string;
  talk?:(person:string)=>void;act:(op:string,body?:Record<string,unknown>)=>Promise<boolean>;
  scheme:(room:string,night:boolean)=>void};

export function RoyalCourt({x,busy,act,currency,error,talk,scheme}:Props){
  const [open,show]=useState(false),[chosen,pick]=useState(""),[amount,offer]=useState("10");
  const [pending,wait]=useState(false),[failed,fail]=useState(false);
  const modal=useRef<HTMLDialogElement>(null),posting=useRef(false);
  const p=x.palace,room=x.v.room;
  useEffect(()=>{
    const el=modal.current;
    if(!open||!el)return;
    if(el.showModal)el.showModal();else el.setAttribute("open","");
    return ()=>el.close?.();
  },[open]);
  if(!p)return null;
  const cards=p.family||[],card=cards.find(c=>c.id===chosen)||cards[0];
  const outer=room==="court",wing=room==="west"||room==="harem",inside=card?.id===room;
  if(!outer&&!wing&&!inside)return null;
  const night=x.clock.period===3,locked=busy||pending;
  function close(){if(!posting.current){show(false);fail(false)}}
  async function send(op:string,body:Record<string,unknown>={}){
    if(posting.current||locked)return;
    posting.current=true;wait(true);fail(false);
    try{if(await act(op,body))show(false);else fail(true)}
    finally{posting.current=false;wait(false)}
  }
  if(outer)return p.hidden?null:<button type="button" disabled={locked} data-op="palaceRoster" onClick={()=>void send("palaceRoster")}>
    {pending?"内侍正在誊写…":p.registered?"随内侍去西殿":"请出宫籍"}
    <small>{p.registered?"西殿 · 后宫":"首次由故事模型拟定本朝皇室"}</small></button>;
  if(!card)return null;
  const pickShift=room==="harem"&&p.access.servant&&!x.v.palace.service.shift&&!p.hidden;
  const title=wing?(room==="west"?"西殿宗亲":"六宫名册"):card.room;
  const interview=(person:string)=>{close();talk?.(person)};
  const plot=()=>{close();scheme(card.id,night)};
  const valid=card.active&&!p.closing&&!locked;
  return <>
    <button type="button" data-op="royalBook" onClick={()=>show(true)} disabled={locked}>
      {inside?"看宫装小像":pickShift?"六宫名册 · 领茶签":title}<small>{inside?card.name+" · 可转动":room==="west"?"太子、皇子与公主":pickShift?"今日当差 · 选一宫":"拜访 · 内侍 · 夜探"}</small></button>
    {room==="harem"&&!night&&<button type="button" data-op="royalNight" disabled={locked} onClick={()=>void send("night")}>候至入夜<small>夜访前先查换防</small></button>}
    {inside&&card.active&&talk&&!p.hidden&&<button type="button" data-op="royalTalk" onClick={()=>talk(card.name)}>同{card.name}交谈<small>{card.role} · {card.room}</small></button>}
    {inside&&p.hidden&&<button type="button" data-op="palaceReveal" disabled={locked} onClick={()=>void send("palaceReveal")}>从暗处现身<small>对方可能呼人，或听你解释</small></button>}
    {open&&createPortal(<dialog ref={modal} aria-label={title} className={css.book} onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===e.currentTarget)close()}}>
      <div className={css.shell}>
        <header><strong>{title}</strong><span>{night?"夜值":"日值"}　·　{inside?card.role:"内廷"}</span>
          <button type="button" onClick={close} disabled={pending}>合上 ×</button></header>
        <div className={css.spread}>
          {wing?<nav aria-label="各宫居所">{cards.map(c=><button type="button" key={c.id} data-room={c.id} aria-pressed={c.id===card.id}
            disabled={pending} onClick={()=>{pick(c.id);fail(false)}}>
            <img src={c.portrait} alt=""/><span><b>{c.room}</b><small>{c.role}　{c.active?c.name:"不在殿中"}</small></span>
          </button>)}</nav>:
          <div className={css.figure}><Suspense fallback={<span>展开画轴…</span>}><Figure index={card.index} name={card.name} portrait={card.portrait}/></Suspense></div>}
          <article>
            <div className={css.heading}><img src={card.portrait} alt=""/><div><small>{card.room}　／　{card.role}</small><h2>{card.name}</h2></div></div>
            <p>{card.profile}</p>
            {inside?<><p>{p.hidden?"你藏在屏风后，殿里的人还不知道你在这里。":x.sleeping.includes(card.name)?card.name+"已经歇下了。":card.active?"殿门已合，若想说话，可以上前一叙。":"此刻主人不在殿中。"}</p>
              {talk&&card.active&&!p.hidden&&!x.sleeping.includes(card.name)&&<button type="button" className={css.primary} onClick={()=>interview(card.name)}>当面交谈</button>}</>:
            <div className={css.choices}>
              {card.maid&&<div className={css.line}>当值宫女　{card.maid}
                {talk&&p.staff.includes(card.maid)&&!p.hidden&&<button type="button" disabled={locked} onClick={()=>interview(card.maid)}>交谈</button>}</div>}
              {pickShift&&card.maid&&<button type="button" data-op="palaceShift" disabled={!valid} className={css.primary}
                onClick={()=>void send("palaceShift",{room:card.id})}>领{card.room}茶签 · {p.access.employed?"俸 "+p.service.wage+" "+currency:"随班不留名"}</button>}
              {card.servant&&<div className={css.line}>当值内侍　{card.servant}{talk&&<button type="button" disabled={locked} onClick={()=>interview(card.servant)}>问话</button>}</div>}
              {p.closing?<p>交更在即，明日再来。</p>:!card.active?<p>此刻主人不在殿中。</p>:<>
                <div className={css.line}>
                  <button className={css.primary} type="button" data-op="palaceAudience" disabled={!valid||room==="harem"&&!p.sovereign&&(!card.servant||night)}
                    onClick={()=>void send("palaceAudience",{room:card.id})}>{room==="harem"&&night&&!p.sovereign?"入夜停传":"递帖拜访"}</button>
                  <button type="button" data-op="private-plan" disabled={!valid} onClick={plot}>{night?"趁夜潜入":"自拟计策"}</button>
                </div>
                {card.servant&&<div className={css.line}>
                  <label>茶钱 <input type="number" min="1" max="100" aria-label="茶钱" disabled={locked} value={amount} onChange={e=>offer(e.target.value)}/> {currency}</label>
                  <button type="button" data-op="palaceBribe" disabled={!valid||!Number.isInteger(+amount)||+amount<1||+amount>100} onClick={()=>void send("palaceBribe",{room:card.id,amount:+amount})}>支开内侍</button>
                </div>}
                <small>{card.servant?"内侍可能拒收。收下才扣钱，只管这一次进门。":"拜访前先递帖，另寻门路须过禁军盘查。"}</small>
              </>}
            </div>}
            {failed&&<p role="alert">{error||"未能入内，请再核对门籍。"}</p>}
          </article>
        </div>
      </div>
    </dialog>,document.body)}
  </>;
}
