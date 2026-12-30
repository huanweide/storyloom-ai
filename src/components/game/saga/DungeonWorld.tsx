import { useState } from "react";
import { type WorldRecord } from "@/core/game/dungeon-world";

type PublicRecord = Pick<WorldRecord,"phase"|"place"|"turns"|"revision"|"seen"> & {
  name:string; standing:number;
  clues:{id:string;claim:string;verdict:string;destination?:string;arrived:boolean;party?:string[]}[];
};
export type DungeonWorldView={time:string;travelling:boolean;onRoad:boolean;masked:boolean;standing:number;people:PublicRecord[]};
type Post=(body:Record<string,unknown>,label:string)=>Promise<boolean>;
type Props={world:DungeonWorldView;person:PublicRecord;busy:boolean;post:Post};
function Log({person}:{person:PublicRecord}) {
  const last=person.turns.at(-1);
  return last?<div className="dg-exchange" aria-live="polite">
    <small>{last.time} · {last.place} · {last.action}</small>
    {last.question && <p>你 · {last.question}</p>}
    <p>{last.reply}</p>
    {person.turns.length>1 && <details><summary>此前 {person.turns.length-1} 轮</summary>
      {person.turns.slice(0,-1).reverse().map((line,index)=><p key={index}>{line.action} · {line.question}<br/>{line.reply}</p>)}
    </details>}
  </div>:null;
}
export function RoundControls({world,person,busy,post,health,question,setQuestion}:Props&{
  health:number;question:string;setQuestion:(s:string)=>void;
}) {
  const street=person.phase==="street", coma=health<=30;
  const send=async(act:string,text="")=>{
    if(await post({act,text,revision:person.revision},act==="street_end"?"结束示众":act==="street_next"?"继续示众":act==="treat_injury"?"救治":"继续惩罚"))setQuestion("");
  };
  return <section className="dg-world" data-phase={street?"street":coma?"coma":"cell"}>
    <header><b>{street?"街头现场":coma?"重伤昏迷":"边罚边问"}</b><span>{world.time} · 生命 {health} / 100</span></header>
    <Log person={person}/>
    {coma && !street ? <>
      <p role="status">生命不高于 30，无法回答。{health<=3?"再继续一次将死亡。":"继续每次扣 3，归零死亡。"}</p>
      <div className="dg-world-tools">
        <button type="button" className="dg-chip" disabled={busy} onClick={()=>send("treat_injury")}>救治 · 生命 +12</button>
        <button type="button" data-continue-punishment className="dg-chip" disabled={busy} onClick={()=>send("continue_punishment")}>继续惩罚 · 生命 −{Math.min(3,health)}</button>
      </div>
    </> : <>
      <div className="dg-world-tools"><p>{world.masked?"已遮面":"未遮面"} · 你的名声 {world.standing} · {person.name}的名声 {person.standing}</p>
        <button type="button" className="dg-chip" disabled={busy} onClick={()=>post({act:"wardrobe",forSelf:true},"衣柜")}>我的衣柜</button>
      </div>
      <textarea maxLength={240} rows={2} aria-label={street?"示众行动":"随动作提问"} disabled={busy}
        placeholder={street?"输入下一步行动，观察街上人的反应":"写下问题，再选下方的惩罚动作。留空可只做动作。"}
        value={question} onChange={e=>setQuestion(e.target.value)}/>
      {street ? <div className="dg-world-tools">
        <button type="button" className="dg-chip" disabled={busy||!question.trim()} onClick={()=>send("street_next",question)}>继续推演</button>
        <button type="button" className="dg-chip" disabled={busy} onClick={()=>send("street_end")}>结束示众</button>
      </div>:<div className="dg-world-tools">
        <button type="button" className="dg-chip" disabled={busy||!question.trim()} onClick={async()=>{
          if(await post({act:"interrogate",question,method:"press",revision:person.revision},"追问"))setQuestion("");
        }}>只追问</button>
        <small>生命降至 30 就会昏迷。示众会影响双方名声。</small>
      </div>}
    </>}
  </section>;
}

function RemainsRow({world,person,busy,post,party}:{party:string[]}&Props) {
  const [text,setText]=useState("");
  const [selected,setSelected]=useState<string[]>([]);
  const moved=person.phase==="moved";
  const send=(act:string,extra:Record<string,unknown>={})=>post({act,name:person.name,revision:person.revision,...extra},"遗体记录");
  return <section className="dg-world" data-remains={person.name}>
    <header><b>{person.name} · 已死亡</b><span>{world.time} · {moved?"去向":"暂存"} {person.place}</span></header>
    <Log person={person}/>
    {!moved && <>
      <textarea disabled={busy} aria-label="遗体处置行动" rows={2} maxLength={240}
        placeholder="输入你下一步想做的事，按当前时间和现场推演" value={text} onChange={e=>setText(e.target.value)}/>
      <button type="button" className="dg-chip" disabled={!text.trim()||busy}
        onClick={async()=>{if(await send("remains_act",{text}))setText("")}}>推演这一步</button>
    </>}
    {!!person.clues.length && <details><summary>生前口供 · {person.clues.length}</summary>
      {party.map(n=><label key={n}><input type="checkbox" checked={selected.includes(n)} onChange={e=>setSelected(e.target.checked?[...selected,n]:selected.filter(x=>x!==n))}/>{n}</label>)}
      {person.clues.map(c=><p key={c.id}>{c.claim} {c.verdict==="unverified" ? <>
        {!c.destination ? <small>未说出可追查的地点</small> : c.arrived ?
          <button type="button" className="dg-chip" disabled={busy} onClick={()=>send("pursue_intel",{clueId:c.id})}>在{c.destination}寻找</button> :
          world.travelling ? <small>行程结束后可前往{c.destination}</small> :
          <button type="button" className="dg-chip" disabled={busy} onClick={()=>send("depart_intel",{clueId:c.id,party:selected.filter(n=>party.includes(n))})}>{selected.some(n=>party.includes(n))?"结伴":"独自"}前往{c.destination}</button>}
      </> : ({confirmed:"属实",false:"落空",trap:"中伏"}[c.verdict])}</p>)}
    </details>}
  </section>;
}
export function Remains({world,party,busy,post}:Omit<Props,"person">&{party:string[]}) {
  const dead=world.people.filter(p=>p.phase==="remains"||p.phase==="moved");
  return dead.length?<div className="dg-remains"><h3>遗体暂存与去向</h3>
    {dead.map(p=><RemainsRow key={p.name} world={world} person={p} party={party} busy={busy} post={post}/>)}
  </div>:null;
}
