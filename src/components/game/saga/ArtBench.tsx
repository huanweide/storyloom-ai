"use client";
import {trainingLevel,startingHp} from "@/core/game/combat-vitals";
import {fittedLook} from "@/core/game/yunxi-fittings";
import {useEffect,useState} from "react";
import { artRows, battleStats, currentSlots, effectOf, previewArt, shortArt, SLOT_COUNT } from "@/core/game/study-loadout";
import { lessonsOf, originOf, schools, categoryOf, type Card, type School } from "@/core/game/study-catalog";
import { word } from "@/core/game/power-panel";
import { notifyLedgerChanged } from "@/core/game/ledger-bus";
import { defaultArtNameFromManual } from "@/core/game/seclusion-cultivation";
import styles from "./ArtBench.module.css";

import { ArtPlate } from "./ArtPlate";
import { artIdentity } from "@/core/game/art-identity";
import { readSignature, signatureForms, signatureArts, type Signature } from "@/core/game/battle-signature";
export function ArtSeal({name,signature}:{name:string;signature?:Signature}) {
  return <div className={styles.seal}><ArtPlate name={name} signature={signature}/></div>;
}
type Props={
  sheet:Card; items:Card[]; books:string[]; foundations:string[]; school:School;
  sessionId:string; sagaId:string; weak:boolean; onDraft:(text:string)=>void;
};
export function ArtBench({sheet,items,books,foundations,school,sessionId,sagaId,weak,onDraft}:Props) {
  const rows=artRows(sheet);
  const learned=lessonsOf(sheet);
  const arts=rows.filter(r=>r.category===school);
  const byLabel=new Map(arts.map(row=>[row.label,row]));
  const categories=new Map([...learned.map(row=>[row.name,row.category] as const),...rows.map(row=>[row.label,row.category] as const)]);
  const manuals=books.map(title=>({title,name:defaultArtNameFromManual(title)}));
  const labels=[...new Set([...learned.map(l=>l.name),...manuals.map(b=>b.name),...foundations,...arts.map(a=>a.label)])]
    .filter(label=>label && (categories.get(label)||categoryOf(label))===school);
  const [choice,inspect]=useState("");
  const [created,setCreated]=useState<Signature>();
  const [drafting,setDrafting]=useState(false);
  const [idea,setIdea]=useState("");
  const signature=created || readSignature(sheet.ultimate?.signature,sheet.ultimate?.art);
  useEffect(()=>{setDrafting(false);setIdea("");},[choice]);
  useEffect(()=>{setCreated(undefined)},[sheet.ultimate?.draftedAt]);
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
  const root=signature && shortArt(signature.art);
  const label=labels.includes(choice)?choice:root && labels.includes(root)?root:labels[0];
  const linked=root===label?signature:undefined;
  const identity=artIdentity(label||"");
  const row=byLabel.get(label);
  const lesson=learned.find(l=>l.name===label);
  const manual=manuals.find(b=>b.name===label);
  const already=!!row;
  const foundation=foundations.includes(label);
  const canPractice=already||foundation||lesson?.source==="self"||lesson?.source==="steal";
  const source=lesson?.book==="虚空静悟"?"洞府静悟":lesson?originOf(lesson):manual?"《"+manual.title+"》":foundation?"洞府静悟":already?"旧学":"未详";
  const effect=effectOf(row?.name||label||"",sheet);
  const selected=!!row&&list.includes(row.name);
  const full=list.length>=SLOT_COUNT;
  const status=already?effect.passive?"常驻生效":selected?"出战":"已登堂":weak?"气力不足":canPractice?"可练习":manual?"可参悟":lesson?.teacher?"可请教":lesson?.book==="虚空静悟"?"初窥":"待寻来处";
  const fitted=draft||saved?{...sheet,study:{...sheet.study,loadout:{...sheet.study?.loadout,[school]:list}}}:sheet;
  const canCreate=!!row && selected && !draft && signatureArts(fitted).includes(row.name);
  const live=battleStats(sheet,items);
  const comparison=testArmor&&live.armor?{...fitted,gear:[],equipment:[],items:[],attire:{worn:{}}}:fitted;
  const bag=testArmor?live.armor?[]:[...items,{name:"试用铁甲",category:"armor",quantity:1,equipped:true,effect:{def:5}}]:items;
  const trial=label&&!already?previewArt(comparison,bag,label):battleStats(comparison,bag);
  const baseline=already&&effect.passive?battleStats({...comparison,
    powerPanel:{...sheet.powerPanel,arts:(Array.isArray(sheet.powerPanel?.arts)?sheet.powerPanel.arts:[]).filter((a:{name?:string})=>shortArt(a?.name||"")!==label)},
    abilities:(Array.isArray(sheet.abilities)?sheet.abilities:[]).filter((a:unknown)=>typeof a==="string"&&shortArt(a)!==label),
    moves:(Array.isArray(sheet.moves)?sheet.moves:[]).filter((a:unknown)=>typeof a==="string"&&shortArt(a)!==label)},bag):live;
  const draftText=canPractice?"练习「"+label+"」":manual?"参悟《"+manual.title+"》":lesson?.teacher?"向"+lesson.teacher+"请教「"+label+"」并跟练":lesson?.book?"参悟《"+lesson.book+"》":"";
  function toggle() {
    if (!row || row.passive || (!selected&&full)) return;
    setDrafting(false);
    edit(selected?list.filter(n=>n!==row.name):[...list,row.name]);
    tell("");
  }
  async function create(form?:string) {
    if(!row||busy||!canCreate)return;
    lock(true);tell("");
    try{
      const res=await fetch("/api/game/ultimate",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({sagaId,name:sheet.name,newArt:row.name,createTechnique:true,form,regenerate:true,occasion:"换招",inspiration:idea})});
      const data=await res.json();
      const made=readSignature(data.signature,row.name);
      if(!res.ok||!data.ok||!made)throw Error(data.error||"未能悟招");
      setCreated(made);setDrafting(false);setIdea("");tell("已悟得「"+made.title+"」");
      notifyLedgerChanged("card",sheet.name);
    }catch(error){tell(error instanceof Error?error.message:"未能悟招")}finally{lock(false)}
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
          {name?<><ArtPlate name={name} small className={styles.slotArt}/><span>{word(shortArt(name))}</span></>:<span>空位</span>}</button>;
      })}
    </div>
    {labels.length>0&&<>
      <div className={styles.list} aria-label="本事图谱">
        {labels.map(n=>{
          const r=byLabel.get(n);
          const mark=r?.passive?"常驻":r&&list.includes(r.name)?"出战":!r?"未成":"";
          return <button type="button" key={n} disabled={busy} aria-label={word(n)} aria-pressed={label===n} onClick={()=>inspect(n)}>
            <ArtPlate name={n} small className={styles.thumb}/>
            <span>{word(n)}<small>{artIdentity(n).use}{mark&&" · "+mark}</small></span>
            {n===root&&<i>绝</i>}
          </button>;
        })}
      </div>
      <div className={styles.trial} data-art={label}>
        <ArtSeal key={label} name={label}/>
        <div className={styles.detail}>
          <strong>{word(label)}</strong><small>{identity.use} · {status}</small>
          <p>{lesson?.stage.startsWith("自悟")?"":word(source)+" · "}{lesson?.stage || (already?"登堂":foundation?"初窥":"未入门")}</p>
          <p>{identity.purpose==="身法"?"移步避开来招，也可借势脱身":effect.description}</p>
          {lesson?.comment&&<p>{word(lesson.comment)}</p>}
          <p className={styles.gold}>{[
            effect.hp?"气血 +"+effect.hp:"",effect.qi?"内功 +"+effect.qi:"",effect.guard?"护体 +"+effect.guard:"",
            effect.force?"招劲 +"+effect.force+" · 耗气 8":effect.passive?"被动":""
          ].filter(Boolean).join("　")}</p>
          {lesson?.defect&&<p>{word(lesson.defect)}</p>}
          <div className={styles.actions}>
            {row&&!effect.passive&&<button type="button" onClick={toggle} disabled={busy||(!selected&&full)}>{selected?"卸下":full?"已满":"上场"}</button>}
            {canCreate && !drafting && <button type="button" disabled={busy} onClick={()=>setDrafting(true)}>{linked?"改招":"悟招"}</button>}
            {draftText&&<button disabled={weak||busy} type="button" onClick={()=>onDraft(draftText)}>{canPractice?"再练":manual?"研习":"续学"}</button>}
          </div>
        </div>
      </div>
      {linked&&<div className={styles.secret}>
        <ArtSeal name={label} signature={linked}/>
        <div><small>绝技 · {linked.form}{selected?"":" · 根基未上场"}</small>
        <strong>{linked.title}</strong><p>{signatureForms[linked.form]}</p>
        <q>{linked.line}</q></div>
      </div>}
      {drafting && canCreate && <div className={styles.compose}>
        <label>以「{label}」为根基{signature?" · 成招后替换「"+signature.title+"」":""}
          <input value={idea} onChange={e=>setIdea(e.target.value)} maxLength={100} disabled={busy} placeholder="招意（可留空）"/>
        </label>
        <div className={styles.actions}>{Object.entries(signatureForms).map(([form,desc])=><button type="button" disabled={busy} key={form} title={desc} onClick={()=>void create(form)}>{form}</button>)}
        <button type="button" disabled={busy} onClick={()=>void create()}>{busy?"揣摩中…":"领悟"}</button>
        <button type="button" disabled={busy} onClick={()=>setDrafting(false)}>作罢</button></div>
      </div>}
    </>}
    {!labels.length&&<p>这一门尚无所学。</p>}
    <div className={styles.compare}>
      <div><b>试装</b><small>{already&&effect.passive?"卸功 → 生效":already?"当前 → 试装":"当前 → 登堂"}</small></div>
      <div>气血<strong>{baseline.hp} → {trial.hp}</strong></div>
      <div>护体<strong>{baseline.guard} → {trial.guard}</strong></div>
      <div>内功<strong>{baseline.qi} → {trial.qi}</strong></div>
      <button type="button" aria-pressed={testArmor} onClick={()=>tryArmor(!testArmor)}>{testArmor?"复原":live.armor?"试卸甲":"试穿甲"}</button>
    </div>
    <div className={styles.passive}>气血 {startingHp(sheet,live.hp)}/{live.hp}　炼体 {trainingLevel(sheet)} 重 · 上限 +{trainingLevel(sheet)*6}
      {trainingLevel(sheet)<10 && <>　进境 {(sheet.study?.conditioning||0)%2}/2</>}
      {fittedLook(sheet.battleFashion)&&<>　时装 · {fittedLook(sheet.battleFashion)?.preset.name}</>}</div>
    {live.passives.length>0&&<div className={styles.passive}>常驻　{live.passives.map(n=>word(shortArt(n))).join(" · ")}</div>}
  </section>;
}
