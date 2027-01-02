"use client";
import { useEffect, useRef, useState } from "react";
import { useWorldCommand } from "./WorldCommand";
import { ScenePlayBar, type ScenePlayBarProps } from "./ScenePlayBar";
import { notifyLedgerChanged } from "@/core/game/ledger-bus";
import { knownArts, lessonsOf, studyBooks, type StudyItem } from "@/core/game/study";
import { categoryOf, originOf, reverseRisk, reverseWords, schools, type School } from "@/core/game/study-catalog";
import { numberedName, personalPieces } from "@/core/game/item-reference";
import { word } from "@/core/game/power-panel";
import styles from "./StudyPanel.module.css";
import { ArtPlate } from "./ArtPlate";
import { vitality } from "@/core/game/combat-vitals";
import { ArtBench } from "./ArtBench";

type Props = {
  sheet: Record<string, any>;
  self: boolean;
  items: StudyItem[];
  disabled?: boolean;
  foundations?: string[];
  showInput?: boolean;
  sessionId?:string;
  sagaId?:string;
  onAct: (text: string, type: string) => void;
};

export function StudyPanel({sheet,self,items,disabled,onAct,foundations=[],showInput=true,sessionId,sagaId}:Props) {
  const [text,setText]=useState("");
  const [school,choose]=useState<School|null>(null);
  const [risk,setRisk]=useState("");
  const input=useRef<HTMLInputElement>(null);
  const lessons=lessonsOf(sheet);
  const known=knownArts(sheet);
  const arts=[...new Set([...known,...foundations,...lessons.map(l=>l.name)])];
  const books=self?studyBooks(items,sheet.name):[];
  const eligible=books.filter(b=>categoryOf(b.name)==="martial" && /经|功|诀|秘籍|残|掌|拳|剑谱|刀谱|法|卷/.test(b.name));
  const equippedView=!!(self && sessionId && sagaId && showInput);
  const selected=(name:string)=>!school || categoryOf(name)===school;
  const actor=sheet.name;
  const status=sheet.status||{};
  const stamina=vitality(sheet)??100;
  const weak=stamina<8 || status.spirit<5 || sheet.trainingState?.fainted || status.hp===0 || sheet.imprisoned;
  const inactive=disabled||!showInput;
  const fill=(action:string)=>{
    setText(action);
    input.current?.focus();
    input.current?.scrollIntoView?.({block:"nearest"});
  };
  const skill=arts.find(selected);
  const pieces=personalPieces(items,sheet.name);
  const receipts:StudyItem[]=(sheet.study?.pledges||[]).map((p:{item:StudyItem})=>p.item);
  const teaching=sheet.teaching;
  const about=sheet.refuseTeaching?"不授":teaching?.hidden?"藏私":teaching?.ask?"求换 · "+word(teaching.ask):"待问";
  const last=sheet.study?.lastLine;
  return <section className={styles.study} aria-label={self?"修习本领":"当面请教"}>
    <header>
      <h4>{self?"修习":"教习 · "+about}</h4>
      {self && <small>{[status.location,stamina<16?"气血将尽":"气血尚足",
        status.spirit==null?"":status.spirit<10?"神疲":"心神清明",sheet.powerPanel?.madness].filter(Boolean).join(" · ")}</small>}
    </header>
    <nav className={styles.chips} aria-label="本事谱系">
      {Object.entries(schools).map(([key,label])=>
        <button type="button" key={key} aria-pressed={(school||(equippedView?"martial":null))===key}
          onClick={()=>choose(key===school?null:key as School)}>{label}</button>)}
    </nav>
    {self && sessionId && sagaId && showInput &&
      <ArtBench key={school||"all"} sheet={sheet} items={items} foundations={foundations} books={books.map(b=>b.name)}
        school={school||"martial"} weak={!!weak||!!disabled} sessionId={sessionId} sagaId={sagaId} onDraft={fill}/>}
    {(equippedView?[]:arts.filter(selected)).map(name=>{
      const l=lessons.find(x=>x.name===name);
      const ready=known.includes(name) || foundations.includes(name) || l?.source==="self" || l?.source==="steal";
      const verb=self?ready?"练习":"续学":"请教";
      const resume=l?.teacher?"向"+l.teacher+"请教「"+name+"」并跟练":l?.book?"参悟《"+l.book+"》":"";
      const action=self?(ready?"练习「"+name+"」":resume):"向"+actor+"请教「"+name+"」并跟练";
      return <article key={name}>
        <ArtPlate className={styles.glyph} name={name} small/>
        <span><b>{name}</b><small>{l?[l.stage,originOf(l)].join(" · "):foundations.includes(name)?"初窥":schools[categoryOf(name)]}</small>
          {l?.comment && <em>{word(l.comment)}</em>}
          {l?.defect && <em>偏锋 · {word(l.defect)}</em>}
        </span>
        {action && (self || known.includes(name)) &&
          <button type="button" aria-label={verb+name} disabled={inactive} onClick={()=>fill(action)}>{verb}</button>}
      </article>;
    })}
    {books.filter(b=>equippedView ? categoryOf(b.name)===(school||"martial") : selected(b.name)).map(book=>
      <article key={"book"+book.name}>
        <span>《{word(book.name,40)}》</span>
        <span className={styles.chips}>
          <button type="button" aria-label={"研读"+word(book.name,40)} disabled={inactive}
            onClick={()=>fill("参悟《"+book.name+"》")}>参悟</button>
          {!weak && eligible.includes(book) && <button type="button" disabled={inactive}
            aria-label={"逆练"+book.name} onClick={()=>setRisk(book.name)}>逆练</button>}
        </span>
      </article>)}
    {self && school==="sensual" && <nav className={styles.chips}>
      <button type="button" disabled={inactive} onClick={()=>fill(sheet.study?.tone==="open"?"风月收敛":"风月放开")}>
        {sheet.study?.tone==="open"?"收敛":"放开"}</button>
      {sheet.study?.flower?.title && <span>花牌 · {sheet.study.flower.title}</span>}
    </nav>}
    {self && school==="craft" && <nav className={styles.chips}>
      {["做一道菜","裁衣","打铁"].map(t=><button type="button" key={t} disabled={inactive} onClick={()=>fill(t)}>{t}</button>)}
    </nav>}
    {self && (!school || school==="craft") && pieces.map(i=>
      <article key={i.studyPiece!.id}>
        <span><b>{word(numberedName(pieces,i,"手作"),72)}</b><small>{i.studyPiece!.grade}</small><em>{word(i.description||i.studyPiece!.detail)}</em></span>
        <span className={styles.chips}>{[i.craft?"穿上":"品尝","拍卖","抵押","赠给"].map(t=>
          <button type="button" key={t} disabled={inactive||i.equipped} onClick={()=>fill(t+numberedName(pieces,i,"手作",true))}>{t}</button>)}</span>
      </article>)}
    {self && sheet.study?.pledges?.map((p:{item:StudyItem})=>
      <article key={p.item.studyPiece?.id}><span>当票 · {word(numberedName(receipts,p.item,"张"),72)}</span>
        <button type="button" disabled={inactive} onClick={()=>fill("赎回"+numberedName(receipts,p.item,"张",true))}>赎回</button>
      </article>)}
    {self && last && <p>{word(last,130)}</p>}
    {self && sheet.study?.openLoops?.at(-1) && <em>余绪 · {word(sheet.study.openLoops.at(-1))}</em>}
    {!equippedView && !skill && !books.some(b=>selected(b.name)) && <p>未详</p>}
    {!self && skill && <nav className={styles.chips}>
      <button type="button" disabled={inactive} onClick={()=>fill("请"+actor+"喂招「"+skill+"」")}>喂招</button>
      <button type="button" disabled={inactive} onClick={()=>fill("旁观"+actor+"偷学「"+skill+"」")}>旁观偷学</button>
      <button type="button" disabled={inactive} onClick={()=>fill("拿「"+(teaching?.ask||"")+"」换"+actor+"指点「"+skill+"」")}>以物换艺</button>
      <button type="button" disabled={inactive} onClick={()=>fill("先走，向"+actor+"辞行")}>先走</button>
    </nav>}
    {self && last && <nav className={styles.chips}>
      {lessons[0] && <button type="button" disabled={inactive} onClick={()=>fill("再练「"+lessons[0].name+"」")}>再练</button>}
      <button type="button" disabled={inactive} onClick={()=>fill("停手收功")}>停手</button>
      <button type="button" disabled={inactive} onClick={()=>fill("换一式")}>换一式</button>
      <button type="button" disabled={inactive} onClick={()=>fill("向")}>去请教</button>
    </nav>}
    {risk && <aside role="alertdialog" aria-label="逆练风险">
      <b>《{word(risk)}》</b><p>{reverseRisk}</p>
      <nav className={styles.chips}>
        <button type="button" onClick={()=>setRisk("")}>作罢</button>
        <button type="button" disabled={inactive} onClick={()=>{fill("已知逆经之险，仍要逆练《"+risk+"》");setRisk("");}}>仍要逆练</button>
      </nav>
    </aside>}
    {showInput && <form onSubmit={event=>{
      event.preventDefault();
      if (!text.trim() || disabled || risk) return;
      const book=eligible.find(b=>text.includes(b.name));
      if (reverseWords.test(text) && book && !text.startsWith("已知逆经之险，仍要逆练")) {
        setRisk(book.name);
        return;
      }
      onAct(text.trim(),"custom");
    }}>
      <input ref={input} aria-label="修习行动" value={text} disabled={disabled}
        placeholder={self?"如何修习…":"向"+actor+"请教…"} onChange={e=>setText(e.target.value)} />
      <button type="submit" disabled={disabled || !!risk || !text.trim()}>修习</button>
    </form>}
  </section>;
}

type Shelf = { items:StudyItem[]; arts:string[] };
export function CardStudy({sheet,sessionId,sagaId}:{sheet:Props["sheet"];sessionId:string;sagaId:string}) {
  const command=useWorldCommand(sessionId);
  const [shelf,setShelf]=useState<Shelf>({items:[],arts:[]});
  const [submission,setSubmission]=useState<ScenePlayBarProps["submittedAction"]>();
  const [turn,setTurn]=useState(0);
  const [story,setStory]=useState("");
  useEffect(()=>{
    const abort=new AbortController();
    async function load() {
      const read=async (path:string)=>{
        const r=await fetch("/api/game/"+path+"?sessionId="+encodeURIComponent(sessionId),{cache:"no-store",signal:abort.signal});
        return r.ok?r.json():null;
      };
      const [a,b]=await Promise.allSettled([read("world/seclusion"),read("state")]);
      if (abort.signal.aborted) return;
      const data=a.status==="fulfilled"&&a.value?.playerName===sheet.name?a.value:null;
      const bag=b.status==="fulfilled"?b.value?.summary?.items:null;
      const items=Array.isArray(bag)?bag:(data?.manuals||[]).map((item:StudyItem)=>({...item,category:"manual"}));
      setShelf({items,arts:(data?.arts||[]).map((art:{name:string})=>word(art.name,40)).filter(Boolean)});
    }
    void load();
    return ()=>abort.abort();
  },[sessionId,sheet.name,turn]);
  const market=(text:string)=>{
    if(/^赎回/.test(text) && sheet.study?.pledges?.some((p:{item:StudyItem})=>text.includes(p.item.name)))return;
    const receipt=command.run(text,sheet.name,[]);
    return receipt?.then(changed=>{if(changed)setTurn(v=>v+1);return changed;});
  };
  return <>
    {command.panel}
    <StudyPanel sheet={sheet} self sessionId={sessionId} sagaId={sagaId} items={shelf.items} foundations={shelf.arts} showInput={submission===undefined}
      onAct={text=>{if(!market(text))setSubmission({text,consume:()=>setSubmission(null)});}}/>
    {submission!==undefined?<section className={styles.play}>
      <ScenePlayBar onSceneCommand={market} sessionId={sessionId} sagaId={sagaId} sceneLabel={sheet.status?.location||""}
        submittedAction={submission} onTurnDone={done=>{
          setStory(String(done.narrative||""));
          setSubmission(undefined);
          notifyLedgerChanged("world",sheet.name);
          setTurn(n=>n+1);
        }}/>
      <button type="button" onClick={()=>setSubmission(undefined)}>收起</button>
    </section>:story && <p className={styles.story}>{story}</p>}
  </>;
}
