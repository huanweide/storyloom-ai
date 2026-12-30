"use client";

import { useState } from "react";
import type { TowerView } from "@/core/game/rain-tower";
import { requestCharacterCard } from "@/core/game/character-card-bus";
import "./RainOffice.css";

type Office = NonNullable<NonNullable<TowerView["upper"]>["office"]>;
type Props = { office:Office; run:(action:string,id?:string,text?:string)=>Promise<void> };

export function Slips({ office, run }:Props) {
  const [chosen,pick] = useState("");
  const [contact,sendTo] = useState("");
  const job = office.orders.find(o=>o.id===chosen) ?? office.orders[0];
  if (!job) return <p>壁上只剩几枚铜钉。</p>;
  const action = (op:string) => void run(op,job.id);
  const agent=job.pressed || (office.agents.includes(contact) ? contact : office.agents[0]);
  const open=job.status==="挂牌";
  const held=job.status==="在手";
  const passed=job.status==="已转";
  return <section className="ro-slips" aria-label="楼内密单">
    <div className="ro-list">
      {office.orders.map(o=><button key={o.id} aria-pressed={job.id===o.id} onClick={()=>pick(o.id)}>
        {o.title}
      </button>)}
    </div>
    <article>
      <strong>{job.target}　·　{job.room}</strong>
      <p>{job.status}　{job.pay} {office.currency}　限{job.end}</p>
      {job.seal && <p className={job.seal==="假"?"rt-risk":"rt-success"}>
        {job.seal}印　{job.weakness}，{job.guard}。
      </p>}
      {job.evidence && <p>{job.evidence}</p>}
      {job.agent && <p>{job.agent} 接手　{job.due}</p>}
      {(open || held) && !job.seal && <button onClick={()=>action("inspect")}>验印</button>}
      {(open || held) && job.seal==="假" && <button onClick={()=>action("expose")}>揭假</button>}
      {open && !job.raised && <button onClick={()=>action("bargain")}>议价</button>}
      {open && <button className="rt-main" onClick={()=>action("take")}>接单</button>}
      {held && !job.evidence && <button onClick={()=>action("fund")}>暗桩 · 14</button>}
      {held && job.evidence && job.seal==="真" && <button className="rt-main" onClick={()=>action("claim")}>交卷领赏</button>}
      {held && <button className="ro-risk" onClick={()=>action("fraud")}>诈赏</button>}
      {held && job.transferable && agent && <div className="ro-agent">
        <select aria-label="接手人" value={agent} disabled={!!job.pressed} onChange={e=>sendTo(e.target.value)}>
          {office.agents.map(n=><option key={n}>{n}</option>)}
        </select>
        {!job.pressed && <button onClick={()=>void run("press",job.id,agent)}>压价</button>}
        <button onClick={()=>void run("assign",job.id,agent)}>转单</button>
      </div>}
      {passed && <button className="ro-risk" onClick={()=>action("betray")}>黑吃黑</button>}
      {(passed || office.inquiries.length>0) && <button onClick={()=>void run("wait")}>候一更</button>}
    </article>
    {office.debt>0 && <p className="rt-risk">暗雨室有欠账　{office.debt} {office.currency}</p>}
    {office.news && <p className="rt-record">{office.news}</p>}
  </section>;
}

export function NightBook({office,run}:Props) {
  return <section className="ro-ledger" aria-label="暗雨室账簿">
    <strong>暗账　·　库银 {office.vault} {office.currency}</strong>
    {office.news && <p>{office.news}</p>}
    {office.inquiries.map((q,i)=><p key={i}>{q.reason}　{q.due} 对簿</p>)}
    {!!office.inquiries.length && <>
      {!office.standIn && <button onClick={()=>void run("standin")}>替死 · 48</button>}
      {office.proceeds>0 && <button onClick={()=>void run("launder")}>洗银 · {Math.ceil(office.proceeds/5)}</button>}
      <button onClick={()=>void run("wait")}>候一更</button>
    </>}
    {office.debt>0 && <div>
      <button onClick={()=>void run("repay")}>还账 · {office.debt}</button>
      <button onClick={()=>void run("life")}>买命 · {Math.ceil(office.debt*0.75)}</button>
    </div>}
    <details open>
      <summary>往来流水</summary>
      {office.dark.length===0 && <p>账页尚空。</p>}
      {office.dark.map((e,i)=><p key={i}>
        <small>{e.when}</small>　{e.label}　{e.note}　{e.amount>0?"+":""}{e.amount || ""}
      </p>)}
    </details>
  </section>;
}

export function InnerCourt({office,run,selected,select}:Props & {
  selected:string;
  select:(name:string)=>void;
}) {
  const [line,write] = useState("");
  const person = office.court.find(c=>c.name===selected) ?? office.court[0];
  if (!person) return <p>茶盏已收，帘后无人。</p>;
  return <section className="ro-court" aria-label="内室议事">
    <div className="ro-faces">
      {office.court.map(c=><button key={c.name} aria-pressed={c.name===person.name}
        onClick={()=>{select(c.name);write("");}}>
        <img src={c.image} alt="" />
        <b>{c.label || c.name}</b>
      </button>)}
    </div>
    <article>
      <strong>{person.label || person.name}　<small>{person.role} · {person.skill}</small></strong>
      <p>{person.last || person.greeting}</p>
      <form onSubmit={e=>{e.preventDefault();void run("speak",person.name,line);write("");}}>
        <input aria-label="内室问话" maxLength={100} value={line} onChange={e=>write(e.target.value)}
          placeholder={"问问" + (person.label||person.name) + "…"} />
        <button type="submit" className="rt-main">说话</button>
      </form>
      <button onClick={()=>void run("skill",person.name)} disabled={person.acted}>{person.action}</button>
      <button onClick={()=>requestCharacterCard(person.name)}>人物卡</button>
    </article>
  </section>;
}
