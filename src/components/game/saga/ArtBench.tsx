"use client";
import {useEffect,useState,type CSSProperties} from "react";
import { artRows, battleStats, currentSlots, effectOf, previewArt, shortArt, SLOT_COUNT, type ArtTone } from "@/core/game/study-loadout";
import { lessonsOf, originOf, schools, categoryOf, type Card, type School } from "@/core/game/study-catalog";
import { word } from "@/core/game/power-panel";
import { notifyLedgerChanged } from "@/core/game/ledger-bus";
import { defaultArtNameFromManual } from "@/core/game/seclusion-cultivation";
import styles from "./ArtBench.module.css";

const motifs:Record<ArtTone,[string,string,string]>={
  sun:["#ffc879","#ef6225","阳"], tide:["#9ceaff","#1887aa","澜"], petal:["#ffc9d6","#ec6596","花"],
  wind:["#baf8ce","#48ae85","风"], frost:["#e0f5ff","#5ea0ff","霜"], shadow:["#dabdff","#9265dc","隐"],
  ink:["#ece0c1","#a0875c","墨"], ember:["#ffb19c","#da4225","烈"],
};
export function ArtSeal({name}:{name:string}) {
  const tone=effectOf(name).tone;
  const [light,dark,glyph]=motifs[tone];
  return <div aria-hidden="true" className={styles.seal} style={{"--light":light,"--dark":dark} as CSSProperties}>
    <svg viewBox="0 0 160 160" fill="none" stroke="currentColor">
      <circle cx="80" cy="80" r="70" strokeDasharray="29 2 1 2" />
      <circle cx="80" cy="80" r="66" strokeOpacity=".38" />
      <g className={styles.mist}>
        {Array.from({length:8},(_,n)=><g key={n} transform={"rotate("+n*45+" 80 80)"}>
          <path d={tone==="petal"?"M80 45 Q45 13 78 18 Q102 22 80 45":"M80 47 Q134 21 80 18 C99 28 93 38 80 47"} fill={dark} fillOpacity=".48" strokeWidth=".7"/>
          <path d="M77 12L80 5 83 12 80 15Z" fill={light} stroke="none"/>
        </g>)}
      </g>
      <circle cx="80" cy="80" r="34" strokeWidth="1.5" />
      <circle cx="80" cy="80" r="30" strokeOpacity=".5" />
      <text x="80" y="94" textAnchor="middle" fill="currentColor" stroke="none" fontSize="42">{glyph}</text>
    </svg>
  </div>;
}
type Props={
  sheet:Card; items:Card[]; books:string[]; foundations:string[]; school:School;
  sessionId:string; sagaId:string; weak:boolean; onDraft:(text:string)=>void;
};
export function ArtBench({sheet,items,books,foundations,school,sessionId,sagaId,weak,onDraft}:Props) {
  const rows=artRows(sheet);
  const learned=lessonsOf(sheet);
  const arts=rows.filter(r=>r.category===school);
  const manuals=books.map(title=>({title,name:defaultArtNameFromManual(title)}));
  const labels=[...new Set([...learned.map(l=>l.name),...manuals.map(b=>b.name),...foundations,...arts.map(a=>a.label)])]
    .filter(label=>categoryOf(label)===school);
  const [choice,inspect]=useState("");
  const [draft,edit]=useState<string[] | null>(null);
  const [revision,version]=useState(sheet.study?.slotRevision||0);
  const [busy,lock]=useState(false);
  const [message,tell]=useState("");
  const [testArmor,tryArmor]=useState(false);
  const [saved,commit]=useState<string[]|null>(null);
  useEffect(()=>{
    edit(null);commit(null);version(sheet.study?.slotRevision||0);tell("");
  },[sheet.study?.slotRevision,school]);
  const equipped=saved||currentSlots(sheet)[school];
  const list=draft||equipped;
  const label=labels.includes(choice)?choice:labels[0];
  const row=arts.find(r=>r.label===label);
  const lesson=learned.find(l=>l.name===label);
  const manual=manuals.find(b=>b.name===label);
  const already=!!row;
  const foundation=foundations.includes(label);
  const canPractice=already||foundation||lesson?.source==="self"||lesson?.source==="steal";
  const source=lesson?.book==="虚空静悟"?"洞府静悟":lesson?originOf(lesson):manual?"《"+manual.title+"》":foundation?"洞府静悟":already?"旧学":"未详";
  const effect=effectOf(label||"");
  const selected=!!row&&list.includes(row.name);
  const full=list.length>=SLOT_COUNT;
  const status=already?effect.passive?"常驻生效":selected?"出战":"已登堂":weak?"气力不足":canPractice?"可练习":manual?"可参悟":lesson?.teacher?"可请教":lesson?.book==="虚空静悟"?"初窥":"待寻来处";
  const fitted=draft||saved?{...sheet,study:{...sheet.study,loadout:{...sheet.study?.loadout,[school]:list}}}:sheet;
  const live=battleStats(sheet,items);
  const comparison=testArmor&&live.armor?{...fitted,gear:[],equipment:[],items:[],attire:{worn:{}}}:fitted;
  const bag=testArmor?live.armor?[]:[...items,{name:"试用铁甲",category:"armor",quantity:1,equipped:true,effect:{def:5}}]:items;
  const trial=label&&!already?previewArt(comparison,bag,label):battleStats(comparison,bag);
  const baseline=already&&effect.passive?battleStats({...fitted,
    abilities:(Array.isArray(sheet.abilities)?sheet.abilities:[]).filter((a:unknown)=>typeof a==="string"&&shortArt(a)!==label),
    moves:(Array.isArray(sheet.moves)?sheet.moves:[]).filter((a:unknown)=>typeof a==="string"&&shortArt(a)!==label)},items):live;
  const draftText=canPractice?"练习「"+label+"」":manual?"参悟《"+manual.title+"》":lesson?.teacher?"向"+lesson.teacher+"请教「"+label+"」并跟练":"";
  function toggle() {
    if (!row || row.passive || (!selected&&full)) return;
    edit(selected?list.filter(n=>n!==row.name):[...list,row.name]);
    tell("");
  }
  async function save() {
    if (!draft||busy) return;
    lock(true);
    try {
      const res=await fetch("/api/game/world/study",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({sessionId,sagaId,name:sheet.name,school,names:draft,revision})});
      const result=await res.json();
      if (!res.ok||!result.ok) throw Error(result.error||"未能保存");
      version(result.revision);
      commit(result.loadout[school]);
      edit(null);
      tell("已整备");
      notifyLedgerChanged("world",sheet.name);
    } catch (e) {
      tell(e instanceof Error?e.message:"未能保存");
    } finally {lock(false)}
  }
  return <section className={styles.bench} aria-label={schools[school]+"出战栏"}>
    <div className={styles.top}>
      <b>{schools[school]} · 出战</b>
      {message&&<small role="status">{message}</small>}
      {draft&&<><button disabled={busy} onClick={()=>edit(null)} type="button">撤回</button>
        <button disabled={busy} onClick={()=>void save()} type="button">保存</button></>}
    </div>
    <div className={styles.slots}>
      {Array.from({length:SLOT_COUNT},(_,i)=>{
        const name=list[i];
        return <button key={i} type="button" aria-label={"栏位"+(i+1)+(name?shortArt(name):"空")}
          disabled={!name||busy} aria-pressed={!!name&&shortArt(name)===label} onClick={()=>inspect(shortArt(name))}>
          {name?word(shortArt(name)):"空位"}</button>;
      })}
    </div>
    {labels.length>0&&<>
      <div className={styles.list}>
        {labels.map(n=><button type="button" key={n} aria-pressed={label===n} onClick={()=>inspect(n)}>{word(n)}</button>)}
      </div>
      <div className={styles.trial} data-art={label}>
        <ArtSeal key={label} name={label}/>
        <div className={styles.detail}>
          <strong>{word(label)}</strong><small>{status}</small>
          <p>{lesson?.stage.startsWith("自悟")?"":word(source)+" · "}{lesson?.stage || (already?"登堂":foundation?"初窥":"未入门")}</p>
          <p>{effect.description}</p>
          <p className={styles.gold}>{[
            effect.hp?"气血 +"+effect.hp:"",effect.qi?"内功 +"+effect.qi:"",effect.guard?"护体 +"+effect.guard:"",
            effect.force?"招劲 +"+effect.force+" · 耗气 8":effect.passive?"被动":""
          ].filter(Boolean).join("　")}</p>
          {lesson?.defect&&<p>{word(lesson.defect)}</p>}
          <div className={styles.actions}>
            {row&&!effect.passive&&<button type="button" onClick={toggle} disabled={busy||(!selected&&full)}>{selected?"卸下":full?"已满":"上场"}</button>}
            {draftText&&<button disabled={weak||busy} type="button" onClick={()=>onDraft(draftText)}>{canPractice?"再练":manual?"研习":"续学"}</button>}
          </div>
        </div>
      </div>
    </>}
    <div className={styles.compare}>
      <div><b>试驾</b><small>{already&&effect.passive?"卸功 → 生效":already?"当前 → 试装":"当前 → 登堂"}</small></div>
      <div>气血<strong>{baseline.hp} → {trial.hp}</strong></div>
      <div>内功<strong>{baseline.qi} → {trial.qi}</strong></div>
      <button type="button" aria-pressed={testArmor} onClick={()=>tryArmor(!testArmor)}>{testArmor?"复原":live.armor?"试卸甲":"试穿甲"}</button>
    </div>
    {live.passives.length>0&&<div className={styles.passive}>常驻　{live.passives.map(n=>word(shortArt(n))).join(" · ")}</div>}
  </section>;
}
