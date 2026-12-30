"use client";
import {ageMark} from "./role-age";
/**
 * JusticeCourtRoom.tsx —— 真实古代庭审 / 旁听席 / 出列作证 / 喊冤 / 衙门书吏问话 组件
 *
 * 庭审期间以 LLM 自由堂审为核心：玩家在堂上随便说、随便做，LLM 按真人角色卡扮演推官、原被告、证人接招；
 * 古礼七堂程（升堂→原告陈词→被告答辩→人证传问→当堂对质→退堂合议→宣判画押）由规则层推进。
 * 日常操作留在公堂，仅申冤状需要展开细节。
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import "./JusticeTrial.css";
import {
  COURT_PHASE_FLOW, PHASE_LABEL, CRY_GROUNDS, auditChecklistProgress,
  type LitigationViewData,
} from "@/core/game/justice-trial";
import { INITIAL_CLOCK, isFixedEventActive, type WorldClock } from "@/core/game/world-clock";
import { resolveSceneSchedule } from "@/core/game/npc-schedule";
import { SceneCastRail, type SceneCastMember } from "./SceneCastRail";
import { PenalCodeBook } from "./PenalCodeBook";

type ActFn = (action: string, payload?: Record<string, unknown>) => Promise<boolean | void> | boolean | void;

export type CourtCast = {
  judge?:string; clerk?:string; advisor?:string; me:string;
  people: Record<string,{age:number|null;avatar:string;title:string}>;
};
export const years=ageMark;

function Face({name,src}:{name:string;src?:string}){
  const [failed,setFailed]=useState("");
  return src && failed!==src ? <img src={src} alt="" onError={()=>setFailed(src)}/> : <i>{name.slice(0,1)}</i>;
}

export function CourtScene({cast,lit,locked,onAction,onPick,onOpenCry,onIntake,bag={},own,clock}:{
  cast:CourtCast;lit:LitigationViewData;locked:boolean;onAction:ActFn;
  onPick:(id:string)=>void;onIntake:()=>void;bag?: Record<string,number>;
  own:{id:string;label:string}[];
  onOpenCry:(detail:{label:string;trialId:string;caseId?:string})=>void;
  clock?: WorldClock;
}){
  const t=lit.trial;
  const [target,focus]=useState("");
  const [mode,setMode]=useState<"speak"|"act"|"chat"|"testify"|"proof"|"log">("speak");
  const [draft,write]=useState("");
  const [defend,setDefend]=useState(true);
  const [flow,setFlow]=useState(false);
  const [page,setPage]=useState(0);
  const [lineId,read]=useState("");
  const [bookOpen,setBookOpen]=useState(false);
  const [raiseOpen,setRaiseOpen]=useState(false);
  const [infOpen,setInfOpen]=useState(false);
  const input=useRef<HTMLInputElement>(null);
  useEffect(()=>{home()},[t?.id]);
  const seats:{name:string;role:string;label:string;place:string}[]=[];
  function seat(name:string|undefined,role:string,label:string,place=role){
    if(name && !seats.some(s=>s.name===name))seats.push({name,role,label,place});
  }
  seat(cast.judge,"judge","主审");seat(cast.advisor,"advisor","幕友");seat(cast.clerk,"clerk","书吏");
  seat(t?.plaintiff.name,"plaintiff","原告");seat(t?.defendant.name,"defendant","被告");
  const witnesses=t?.witnesses.filter(w=>!seats.some(s=>s.name===w.name))||[];
  const witness=witnesses[page%witnesses.length];
  seat(witness?.name,"witness","证人");
  const active=t?.status==="hearing",closed=t?.status==="closed";
  const lines=t?.transcript||[];
  const last=lines.at(-1);
  const line=lines.find(l=>l.id===lineId)||last;
  const gallery=(t?.gallery||[]).map(name=>({name,role:"spectator",label:"旁听",place:"gallery"}));
  const selected=[...gallery,...seats].find(s=>s.name===target);
  const chat=mode==="chat"?lit.chatLog.filter(l=>!l.fromPlayer&&l.speaker===target&&(!l.trialId||l.trialId===t?.id)).at(-1):null;
  const speaker=selected||seats.find(s=>s.name===line?.speaker)||seats.find(s=>s.role===line?.role);
  const who=speaker?.name||(line?.role==="stage"?cast.clerk:line?.speaker)||cast.clerk||"堂候";
  const card=cast.people[who];
  const canTestify=t && active&&!t.plaintiff.isPlayer&&!t.defendant.isPlayer&&!["deliberation","verdict"].includes(t.phase);
  const next=t?COURT_PHASE_FLOW[COURT_PHASE_FLOW.indexOf(t.phase)+1]:undefined;
  const condition=t?.playerRole==="defendant"?"被告":t?.playerRole==="plaintiff"?"原告":t?.playerRole==="witness"?"证人":"旁听";
  const items=Object.keys(bag).filter(n=>bag[n]>0&&t&&(t.summary.includes(n)||t.evidence.some(e=>e.text.includes(n)))&&!t.evidence.some(e=>e.source==="书吏核验"&&e.text===n));
  function home(){setMode("speak");focus("");read("")}
  function choose(s:typeof seats[number]){
    home();
    if(target!==s.name&&s.name!==cast.me){
      focus(s.name);setMode("chat");setTimeout(()=>input.current?.focus(),0)
    }
  }
  async function send(){
    const text=draft.trim();if(!text||locked)return;
    const trialId=t?.id;
    let ok:boolean|void=true;
    try{
      if(mode==="chat"&&selected)ok=await onAction("court_chat",{trialId,target:selected.role,targetName:selected.name,message:text});
      else if(mode==="testify"&&canTestify)ok=await onAction("player_testify",{trialId,stance:defend?"defend":"accuse",text});
      else if(active)ok=await onAction("court_say",{trialId,mode,text,pace:flow?"flow":"hold"});
      else return;
    }catch{ok=false}
    if(ok===false)return;
    write("");if(mode!=="chat")home()
  }
  const note=selected?(chat?.text||[card?.title,selected.role==="witness"&&witness?.called?witness.testimony:"",selected.role==="plaintiff"?t?.plaintiff.demand:"",selected.role==="defendant"?t?.defendant.demand:""].filter(Boolean).join(" · ")||"正候在堂前。"):
    (closed&&!lineId?t?.verdictNote:"")||line?.text||t?.summary||"眼下无案。若有冤情，可到值房递状。";
  const courtNames=[...seats,...gallery].map(s=>s.name).filter((n,i,a)=>n && a.indexOf(n)===i && n!==cast.me);
  const activeClock = clock || INITIAL_CLOCK;
  const sessionOpen = isFixedEventActive("court_session", activeClock);
  const auditItems = t?.auditChecklist ? auditChecklistProgress(t.auditChecklist).items : [];
  const hasUnexposedInfluence = Boolean(t?.judgeInfluence && !t.judgeInfluence.exposed);
  const courtSchedules=resolveSceneSchedule({
    names: courtNames,
    scene: "court",
    clock: activeClock,
    trial: t ? {
      status: t.status,
      judge: cast.judge,
      advisor: cast.advisor,
      clerk: cast.clerk,
      plaintiff: t.plaintiff.name,
      defendant: t.defendant.name,
      witnesses: t.witnesses.map(w=>w.name),
    } : null,
  });
  const courtRailCast: SceneCastMember[] = courtNames.map(n=>{
    const s=[...seats,...gallery].find(x=>x.name===n);
    const info=cast.people[n];
    return {
      name: n,
      role: s?.label || info?.title || "在堂",
      age: info?.age ?? null,
      src: info?.avatar || "",
      schedule: courtSchedules[n],
      sheet: { name: n, role: s?.label || info?.title, age: info?.age, portrait: info?.avatar },
    };
  });
  return <section className="court-scene" aria-label="公堂">
    <header className="court-index">
      {t&&<select aria-label="选择堂审案卷" value={t.id} onChange={e=>onPick(e.target.value)}>
        {(!lit.docket.some(d=>d.id===t.id)?[t,...lit.docket]:lit.docket).map(d=><option key={d.id} value={d.id}>{d.title} · {d.status==="scheduled"?"候审":d.status==="closed"?"已结":d.phaseLabel}</option>)}
      </select>}
      {own.map(c=><button key={c.id} onClick={()=>void onAction("trial_open",{caseId:c.id,kind:"player_case"})}>自辩 · {c.label}</button>)}
      {gallery.map(person=><button key={person.name} type="button" aria-pressed={target===person.name} title={(cast.people[person.name]?.title||"旁听者")+" · 点击交谈"} onClick={()=>choose(person)}>旁听 · {person.name}</button>)}
      {t&&!closed&&gallery.length===0&&<small role="status">旁听席空席</small>}
      <button type="button" onClick={()=>setBookOpen(true)} data-testid="btn-open-penal-code">罪名书</button>
      <button onClick={onIntake}>递状</button>
    </header>
    {t&&<div className="court-p2-strip" data-testid="court-audit-strip">
      <div className="court-audit-row" aria-label="核案清单">
        {auditItems.map(it=><span key={it.key} className={`court-audit-chip${it.done?" done":""}`}>{it.label} {it.done?"✓":"·"}</span>)}
      </div>
      <div className="court-p2-badges">
        <span className={`court-stamp-tag${sessionOpen?" is-session":""}`} data-testid="court-session-badge">{sessionOpen?"开庭":"候审"}</span>
        {t.articleName&&<span className="court-stamp-tag" data-testid="court-article-badge">{t.escalated?`提格 · ${t.articleName}`:t.articleName}</span>}
        {t.doubtDismissed&&<span className="court-stamp-tag is-doubt" data-testid="court-doubt-badge">疑罪从无</span>}
        {t.biased&&<span className="court-stamp-tag is-bias" data-testid="court-bias-badge">偏判</span>}
      </div>
    </div>}
    <div className="court-floor" aria-label="堂上席位">
      {seats.map(s=><button type="button" key={s.name} data-place={s.place} className="court-seat" aria-pressed={s.name===target}
        data-speaking={s.name===who} onClick={()=>choose(s)}>
        <span><Face name={s.name} src={cast.people[s.name]?.avatar}/></span>
        <b>{s.name}</b><small>{s.label} · {years(cast.people[s.name]?.age)}</small>
      </button>)}
      {witnesses.length>1&&<button className="court-witness" onClick={()=>{home();setPage(p=>(p+1)%witnesses.length)}}>换位看证人 {page+1}/{witnesses.length}</button>}
    </div>
    <div className="court-script">
      <div className="court-paper">
        <div className="court-voice" key={who+line?.id} aria-live="polite">
          <strong>{who}{card?" · "+years(card.age):""}</strong>
          <small>{t?condition+" / "+(closed?"已结案":t.status==="scheduled"?"待升堂":t.phaseLabel):"候堂"}</small>
          <p>{note}</p>
        </div>
        {mode==="log"||mode==="proof"?<div className="court-leaves">
          {mode==="log"?lines.slice().reverse().map(l=><button key={l.id} onClick={()=>{home();read(l.id)}}>{l.speaker}　{l.text}</button>):
          t?.evidence.map((e,i)=><button key={i} disabled={!active} onClick={()=>{home();write("请核对「"+e.text.slice(0,70)+"」，");input.current?.focus()}}>{e.source} · {e.text}</button>)}
          {mode==="proof"&&items.map(n=><button key={n} onClick={()=>{home();void onAction("court_submit",{trialId:t?.id,item:n})}}>呈验 · {n}</button>)}
          <button onClick={home}>回到堂前</button>
        </div>:<>
          <div className="court-tools">
            {mode!=="speak"||lineId?<button onClick={home}>回到堂前</button>:null}
            {mode==="testify"?<><button aria-pressed={defend} onClick={()=>setDefend(true)}>为被告作证</button><button aria-pressed={!defend} onClick={()=>setDefend(false)}>指证被告</button></>:
             mode==="chat"?<>{active&&<button onClick={()=>{home();write("请"+target+"当堂说明，");input.current?.focus()}}>当堂质询</button>}</>:
            <>
              {t?.status==="scheduled"&&<button className="court-red" onClick={()=>void onAction("trial_open",{trialId:t.id})}>{t.plaintiff.isPlayer||t.defendant.isPlayer?"出庭":"入席旁听"} · 升堂</button>}
              {active&&t.playerRole==="none"&&<button onClick={()=>void onAction("gallery_join",{trialId:t.id})}>就座旁听</button>}
              {active&&<button aria-pressed={flow} onClick={()=>setFlow(!flow)}>{flow?"说完推进":"逐轮发言"}</button>}
              {canTestify&&<button onClick={()=>{setMode("testify");input.current?.focus()}}>{t.playerTestified?"补充证词":"出列作证"}</button>}
              {!!t&&(t.evidence.length>0||!!items.length)&&<button onClick={()=>setMode("proof")}>凭据 {t.evidence.length}</button>}
              {!!lines.length&&<button onClick={()=>setMode("log")}>堂录 {lines.length}</button>}
              {!!t&&!closed&&<button type="button" onClick={()=>setRaiseOpen(true)} disabled={Boolean(t.galleryEjected)} data-testid="btn-raise-hand">{t.galleryEjected?"已逐出":"举手"}</button>}
              {!!t&&!closed&&<button type="button" onClick={()=>setInfOpen(true)} data-testid="btn-judge-influence">打点</button>}
              {!!t&&hasUnexposedInfluence&&<button type="button" className="court-red" onClick={()=>void onAction("judge_expose",{trialId:t.id})} data-testid="btn-judge-expose">检举</button>}
              {!!t&&<button onClick={()=>onOpenCry({label:t.title,trialId:t.id,caseId:t.caseRef||undefined})}>喊冤</button>}
              {active&&next&&<button className="court-red" onClick={()=>{home();void onAction("court_advance",{trialId:t.id})}}>{PHASE_LABEL[next]} ›</button>}
            </>}
          </div>
          {(active||selected)&&<form onSubmit={e=>{e.preventDefault();void send()}}>
            {!selected&&mode!=="testify"&&<button type="button" aria-pressed={mode==="act"} onClick={()=>setMode(mode==="act"?"speak":"act")}>{mode==="act"?"行动":"发言"}</button>}
            <input ref={input} maxLength={mode==="chat"?350:300} aria-label="堂前自由输入" value={draft} onChange={e=>write(e.target.value)}
              placeholder={selected?"向"+target+"打听……":mode==="testify"?"写下亲眼所见，虚证有罚":mode==="act"?"写下堂前的举动……":condition==="旁听"?"从旁听席插话……":"说出你的辩词……"}/>
            <button className="court-red" disabled={locked||!draft.trim()} data-testid="btn-court-say">{mode==="testify"?"画押作证":selected?"相询":mode==="act"?"行动":condition==="旁听"?"插话":"陈词"}</button>
          </form>}
        </>}
      </div>
      {card&&<div key={who} className="court-closeup"><Face name={who} src={card.avatar}/><b>{speaker?.label||(who===cast.clerk?"书吏":"")}　{who}</b></div>}
    </div>
    <SceneCastRail
      cast={courtRailCast}
      selected={target}
      busy={locked}
      defaultOpen={false}
      avoidTopBar
      label="在堂"
      emptyText="堂上暂无人影"
      onSelect={(n)=>{
        const s=[...seats,...gallery].find(x=>x.name===n);
        if (s) choose(s);
      }}
      onTalk={(n)=>{
        const s=[...seats,...gallery].find(x=>x.name===n);
        if (s) choose(s);
      }}
      onInteract={(n)=>{
        const s=[...seats,...gallery].find(x=>x.name===n);
        if (s) choose(s);
      }}
      onCompliantAction={(n,a)=>{
        if (a.id === "listen" && t && active && t.playerRole === "none") {
          void onAction("gallery_join", { trialId: t.id });
          return;
        }
        const s=[...seats,...gallery].find(x=>x.name===n);
        if (s) choose(s);
        write(a.id === "pass_note" ? `请递话与${n}：` : `旁听插话：`);
        setTimeout(()=>input.current?.focus(),0);
      }}
      onInterrupt={(n)=>{
        const s=[...seats,...gallery].find(x=>x.name===n);
        if (s) choose(s);
        setMode("act");
        write(`我当堂打断${n}，`);
        setTimeout(()=>input.current?.focus(),0);
      }}
    />
    <PenalCodeBook open={bookOpen} activeArticleId={t?.articleId} onClose={()=>setBookOpen(false)} />
    <RaiseHandModal
      open={raiseOpen}
      locked={locked}
      onClose={()=>setRaiseOpen(false)}
      onSubmit={async (payload)=>{
        if (!t) return;
        await onAction("raise_hand",{trialId:t.id,...payload});
      }}
    />
    <JudgeInfluenceModal
      open={infOpen}
      judgeName={cast.judge||"主审推官"}
      locked={locked}
      onClose={()=>setInfOpen(false)}
      onSubmit={async (kind,payload)=>{
        if (!t) return;
        await onAction(kind==="bribe"?"judge_bribe":"judge_threaten",{trialId:t.id,...payload});
      }}
    />
  </section>
}

export function CryJusticeModal({
  target, locked, onClose, onSubmit, cast,
}: {
  cast?: CourtCast;
  target: { label: string; trialId?: string; caseId?: string } | null;
  locked: boolean;
  onClose: () => void;
  onSubmit: (payload: { ground: string; statement: string; evidenceText?: string }) => Promise<void> | void;
}) {
  const [ground, setGround] = useState("no_evidence");
  const [statement, setStatement] = useState("");
  const [evText, setEvText] = useState("");
  useEffect(() => {
    if (target) { setGround("no_evidence"); setStatement(""); setEvText(""); }
  }, [target?.label, target?.trialId, target?.caseId]);
  if (!target || typeof document === "undefined") return null;

  return createPortal(
    <div className="of-modal-mask cry-mask" data-testid="cry-modal-mask" onClick={onClose}>
      <section className="cry-modal" role="dialog" aria-modal="true" aria-label="击鼓喊冤" onClick={(e) => e.stopPropagation()}>
        <header className="tr-gallery-head">
          <div>
            <h2>击鼓喊冤 · 申冤状</h2>
            {cast?.judge&&<span className="cry-recipient"><Face name={cast.judge} src={cast.people[cast.judge]?.avatar}/>主审 · {cast.judge} · {years(cast.people[cast.judge]?.age)}</span>}
            <p>所申之案：<b>{target.label}</b></p>
          </div>
          <button type="button" className="of-close-btn" onClick={onClose} aria-label="关闭喊冤状">✕</button>
        </header>
        <div className="cry-body">
          <label className="cry-label">你喊冤的缘由（选一项最贴切的）</label>
          <div className="cry-grounds">
            {CRY_GROUNDS.map((g) => (
              <button key={g.id} type="button" className={`cry-ground${ground === g.id ? " on" : ""}`} onClick={() => setGround(g.id)}>{g.label}</button>
            ))}
          </div>
          <label className="cry-label">把冤情具体说清楚（推官要看人名、时地、对不上的细节，不是看嗓门）</label>
          <textarea
            className="js-textarea"
            rows={4}
            maxLength={400}
            value={statement}
            onChange={(e) => setStatement(e.target.value)}
            placeholder="例如：案发那晚二更我根本不在金库！我在南街乔惜音的药铺里包伤口，药铺掌柜收了我诊金，门口灯笼下他还问了我名字……"
            aria-label="喊冤陈述内容"
          />
          <label className="cry-label">当场呈上的新物证 / 凭据内容（选填；有实据最容易发回重审）</label>
          <input className="js-input" value={evText} onChange={(e) => setEvText(e.target.value)} maxLength={160} placeholder="例如：药铺开的诊金收条一张，上面有时间与掌柜画押" aria-label="喊冤新凭据" />
          <div className="cry-rules">
            <span>发回重审：具体疑点 + 实证 / 证人矛盾</span>
            <span>复核记疑：细节尚浅，记下辩护疑点</span>
            <span>斥退罚银：空喊冤枉或反复喧哗（罚银、在押加刑）</span>
          </div>
          <div className="js-btn-row">
            <button
              type="button"
              className="js-act js-key"
              disabled={locked || !statement.trim()}
              onClick={async () => {
                await onSubmit({ ground, statement: statement.trim(), ...(evText.trim() ? { evidenceText: evText.trim() } : {}) });
                onClose();
              }}
              data-testid="btn-submit-cry"
            >击鼓喊冤 · 呈递堂上</button>
            <button type="button" className="js-act" onClick={onClose}>再想想</button>
          </div>
        </div>
      </section>
    </div>,
    document.body,
  );
}

/** 值房「告状 · 申冤」：书吏真人角色卡问话、录证据证言、核准盖印后对簿公堂 */
export function IntakePanel({
  lit, ownCases, locked, currency, initialMode, initialCaseId, onAction, onGoCourtTrial,
}: {
  lit: LitigationViewData;
  ownCases: Array<{ id: string; label: string; status: string }>;
  locked: boolean;
  currency: string;
  initialMode?: "report" | "appeal";
  initialCaseId?: string;
  onAction: ActFn;
  onGoCourtTrial: (trialId: string) => void;
}) {
  const [mode, setMode] = useState<"report" | "appeal">(initialMode || "report");
  const [accused, setAccused] = useState("");
  const [crime, setCrime] = useState("theft");
  const [appealCaseId, setAppealCaseId] = useState(initialCaseId || "");
  const [statement, setStatement] = useState("");
  const [answer, setAnswer] = useState("");
  const [evText, setEvText] = useState("");
  const [evKind, setEvKind] = useState("physical");
  const [witnessName, setWitnessName] = useState("");

  useEffect(() => { if (initialMode) setMode(initialMode); }, [initialMode]);
  useEffect(() => { if (initialCaseId) { setAppealCaseId(initialCaseId); setMode("appeal"); } }, [initialCaseId]);

  const it = lit.intake;
  const dir = (lit.npcDirectory || []).filter((c) => c.name);
  const defaultAccused = dir.find((c) => c.name !== accused && !it)?.name || dir[0]?.name || "";
  const effectiveAccused = accused || defaultAccused;
  const crimes = [
    { id: "theft", label: "盗窃" }, { id: "burglary", label: "擅入屋舍" }, { id: "assault", label: "斗殴伤人" },
    { id: "defiance", label: "拒捕抗官" }, { id: "contract", label: "契约违约" }, { id: "homicide", label: "杀人" },
  ];
  const targetCase = appealCaseId || ownCases[0]?.id || "";

  return (
    <div className="in-wrap" data-testid="intake-panel">
      <div className="in-mode-bar" role="tablist" aria-label="告状或申冤">
        <button type="button" role="tab" aria-selected={mode === "report" && (!it || it.mode === "report")} className={mode === "report" && (!it || it.mode === "report") ? "on" : ""} onClick={() => { setMode("report"); if (it && it.mode !== "report") void onAction("intake_reset"); }} data-testid="intake-mode-report">
          状告他人 · 上报案件 <small>告谁、告什么、凭什么</small>
        </button>
        <button type="button" role="tab" aria-selected={mode === "appeal" && (!it || it.mode === "appeal")} className={mode === "appeal" && (!it || it.mode === "appeal") ? "on" : ""} onClick={() => { setMode("appeal"); if (it && it.mode !== "appeal") void onAction("intake_reset"); }} data-testid="intake-mode-appeal">
          陈述冤情 · 替自己申冤 <small>喊冤翻案 / 申诉旧案</small>
        </button>
      </div>

      {it && !it.approved ? (
        <div className="in-qa-sheet" data-testid="intake-qa-active">
          <header className="in-clerk-head">
            <div className="in-clerk-avatar">{it.clerkName.slice(0, 1)}</div>
            <div>
              <b>值房问话主簿 · {it.clerkName}</b>
              <small>{it.clerkTitle} · 正在问{it.mode === "appeal" ? "你的申冤状" : `你告 ${it.accusedName} 的状纸`}</small>
            </div>
            <div className="in-progress-chips">
              <span>已答 <b>{it.answers.length}</b> 问</span>
              <span>已呈 <b>{it.evidence.length}</b> 证</span>
            </div>
          </header>

          <div className="in-qa-stream" data-testid="intake-qa-stream">
            <div className="in-bubble player-init"><b>我递上的原陈</b><p>{it.statement}</p></div>
            <div className="in-bubble clerk"><b>{it.clerkName}（书吏）</b><p>{it.clerkReply}</p></div>
            {it.answers.map((a, i) => (
              <div key={i} className="in-qa-pair">
                <div className="in-bubble clerk q"><b>问{i + 1}</b><p>{a.question}</p></div>
                <div className="in-bubble player-a"><b>我回话</b><p>{a.answer}</p></div>
              </div>
            ))}
            {it.questions.filter((q) => !it.answers.some((a) => a.question === q)).slice(-2).map((q, i) => (
              <div key={`q-${i}`} className="in-bubble clerk pending-q"><b>待你回话</b><p>{q}</p></div>
            ))}
            {it.evidence.length > 0 && (
              <div className="in-ev-collected">
                <b>已收进状匣的凭据证言：</b>
                {it.evidence.map((e, i) => <span key={i}>{e.text.slice(0, 28)}{e.witnessName ? `（证人 ${e.witnessName}）` : ""} · 分量 {e.weight}</span>)}
              </div>
            )}
          </div>

          <div className="in-reply-form">
            <textarea className="js-textarea" rows={2} maxLength={300} value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="照实回话：把书吏追问的时辰、地点、在场人或细节说给他听……" aria-label="回禀书吏" />
            <div className="in-ev-row">
              <input className="js-input" value={evText} onChange={(e) => setEvText(e.target.value)} maxLength={160} placeholder="呈一件实物/文书凭据（选填），例如：绣金线荷包一个" aria-label="呈交凭据内容" />
              <select className="js-case-pick" value={evKind} onChange={(e) => setEvKind(e.target.value)} aria-label="凭据类型">
                <option value="physical">物证</option>
                <option value="paper">文书</option>
                <option value="confession">口供</option>
              </select>
              <select className="js-case-pick" value={witnessName} onChange={(e) => setWitnessName(e.target.value)} aria-label="指定证人">
                <option value="">证人（选填真人）</option>
                {dir.filter((d) => d.name !== it.accusedName).map((d) => <option key={d.name} value={d.name}>{d.name}</option>)}
              </select>
            </div>
            <div className="in-reply-btns">
              <button
                type="button"
                className="js-act js-key"
                disabled={locked || (!answer.trim() && !evText.trim())}
                onClick={async () => {
                  await onAction("intake_reply", {
                    answer: answer.trim(), ...(evText.trim() ? { evidenceText: evText.trim(), evidenceKind: evKind } : {}), ...(witnessName ? { witnessName } : {}),
                  });
                  setAnswer(""); setEvText(""); setWitnessName("");
                }}
                data-testid="btn-intake-reply"
              >{locked ? "书吏正在看状…" : "回话并呈递书吏"}</button>
              <button type="button" className="js-act" disabled={locked} onClick={() => void onAction("intake_reset")}>换张新状纸</button>
            </div>
            <p className="tr-mini-empty">书吏会听你的话决定要不要继续追问；时地、目击者、实据说清了就盖印准状，排入堂期去公堂对簿。</p>
          </div>
        </div>
      ) : it && it.approved ? (
        <div className="in-approved" data-testid="intake-approved-stamp">
          <div className="in-big-seal">准</div>
          <div>
            <h3>状子已核准盖印 · 排入公堂堂期</h3>
            <p>问话主簿：<b>{it.clerkName}</b>　|　{it.mode === "appeal" ? "申冤提审" : `控告对象：${it.accusedName}`}（{crimes.find((c) => c.id === it.crime)?.label}）</p>
            <blockquote className="js-quote">{it.clerkReply}</blockquote>
            <div className="js-btn-row">
              {it.trialId && <button type="button" className="js-act js-key" onClick={() => onGoCourtTrial(it.trialId!)} data-testid="btn-go-court-after-intake">去公堂对簿公堂 ›</button>}
              <button type="button" className="js-act" disabled={locked} onClick={() => void onAction("intake_reset")}>再写一份新状子</button>
            </div>
          </div>
        </div>
      ) : (
        <div className="in-start-form" data-testid="intake-start-form">
          <p className="in-lead">到了衙门递状，不是一句话就定罪。值房主簿会当面<b>细问你的陈述、证据与证言</b>，核准后才开成正式案卷，升堂与被告<b>当堂对簿</b>。</p>
          <div className="in-form-grid">
            {mode === "report" ? (
              <label className="in-field">
                <span>你要告谁（城中在世真人角色卡）</span>
                <input className="js-input" list="js-intake-npc-list" value={effectiveAccused} onChange={(e) => setAccused(e.target.value)} placeholder="输入或选择被告姓名" aria-label="被告姓名" />
                <datalist id="js-intake-npc-list">
                  {dir.map((d) => <option key={d.name} value={d.name}>{d.title}</option>)}
                </datalist>
              </label>
            ) : (
              <label className="in-field">
                <span>申诉哪一桩刑案 / 冤情</span>
                {ownCases.length > 0 ? (
                  <select className="js-case-pick in-full-sel" value={targetCase} onChange={(e) => setAppealCaseId(e.target.value)} aria-label="选择申诉案件">
                    {ownCases.map((c) => <option key={c.id} value={c.id}>{c.label}（{c.status === "custody" ? "在押" : c.status === "trial" ? "候审" : "通缉"}）</option>)}
                  </select>
                ) : (
                  <input className="js-input" value="无已立刑案 · 陈述冤情说明情况" readOnly aria-label="无在审刑案" />
                )}
              </label>
            )}
            <div className="in-field">
              <span>涉及罪名</span>
              <div className="js-crime-pills">
                {crimes.map((c) => <button key={c.id} type="button" className={`js-pill${crime === c.id ? " on" : ""}`} onClick={() => setCrime(c.id)}>{c.label}</button>)}
              </div>
            </div>
          </div>
          <label className="in-field">
            <span>{mode === "appeal" ? "把你的冤情从头说给书吏听" : "把案情事由原原本本说给书吏听"}</span>
            <textarea
              className="js-textarea in-statement-ta"
              rows={4}
              maxLength={500}
              value={statement}
              onChange={(e) => setStatement(e.target.value)}
              placeholder={mode === "appeal"
                ? "例如：那晚二更我根本没去金库！我一直在东巷茶摊吃茶，茶摊掌柜和同桌的货郎都见过我，原案那个证人看错了人……"
                : `例如：昨晚二更三刻，我在西街绸缎庄后巷亲眼看见${effectiveAccused}翻墙出来，怀里揣着绸缎庄失窃的绣金线钱袋，当时茶摊掌柜也瞧见了……`}
              aria-label="陈述冤情或案情"
            />
          </label>
          <div className="js-btn-row">
            <button
              type="button"
              className="js-act js-key"
              disabled={locked || !statement.trim() || (mode === "report" && !effectiveAccused.trim())}
              onClick={() => void onAction("intake_start", {
                mode, crime, accused: mode === "report" ? effectiveAccused.trim() : "原控方苦主",
                statement: statement.trim(), ...(mode === "appeal" && targetCase ? { caseId: targetCase } : {}),
              })}
              data-testid="btn-intake-start"
            >递上状纸 · 请书吏问话</button>
          </div>
        </div>
      )}

      {lit.intakeRecords.length > 0 && (
        <section className="in-records">
          <h3 className="js-sub">诉状存底簿 <small>历次递状记录</small></h3>
          <div className="in-rec-list">
            {lit.intakeRecords.slice(0, 6).map((r) => (
              <div key={r.id} className={`in-rec-item ${r.approved ? "ok" : ""}`}>
                <span className="in-rec-stamp">{r.approved ? "准状" : "未立"}</span>
                <div><b>{r.mode === "appeal" ? `申诉「${crimes.find((c) => c.id === r.crime)?.label}」` : `告 ${r.accusedName}`}</b><p>{r.summary || r.statement}</p></div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

export function RaiseHandModal({
  open, locked, onClose, onSubmit,
}: {
  open: boolean;
  locked: boolean;
  onClose: () => void;
  onSubmit: (payload: { statement: string; evidenceText?: string }) => Promise<void> | void;
}) {
  const [statement, setStatement] = useState("");
  const [evidenceText, setEvidenceText] = useState("");
  useEffect(() => {
    if (open) { setStatement(""); setEvidenceText(""); }
  }, [open]);
  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div className="of-modal-mask cry-mask" data-testid="raise-hand-mask" onClick={onClose}>
      <section className="cry-modal" role="dialog" aria-modal="true" aria-label="举手进言" onClick={(e) => e.stopPropagation()}>
        <header className="tr-gallery-head">
          <div>
            <h2>举手进言</h2>
          </div>
          <button type="button" className="of-close-btn" onClick={onClose} aria-label="收起">✕</button>
        </header>
        <div className="cry-body">
          <textarea
            className="js-textarea"
            rows={4}
            maxLength={400}
            value={statement}
            onChange={(e) => setStatement(e.target.value)}
            placeholder="要点 / 矛盾 / 隐情"
            aria-label="举手进言内容"
          />
          <input
            className="js-input"
            value={evidenceText}
            onChange={(e) => setEvidenceText(e.target.value)}
            maxLength={160}
            placeholder="附证（选填）"
            aria-label="进言附证"
          />
          <div className="js-btn-row">
            <button
              type="button"
              className="js-act js-key"
              disabled={locked || !statement.trim()}
              data-testid="btn-submit-raise-hand"
              onClick={async () => {
                await onSubmit({
                  statement: statement.trim(),
                  ...(evidenceText.trim() ? { evidenceText: evidenceText.trim() } : {}),
                });
                onClose();
              }}
            >递呈</button>
            <button type="button" className="js-act" onClick={onClose}>收起</button>
          </div>
        </div>
      </section>
    </div>,
    document.body,
  );
}

export function JudgeInfluenceModal({
  open, judgeName, locked, onClose, onSubmit,
}: {
  open: boolean;
  judgeName: string;
  locked: boolean;
  onClose: () => void;
  onSubmit: (kind: "bribe" | "threat", payload: Record<string, unknown>) => Promise<void> | void;
}) {
  const [kind, setKind] = useState<"bribe" | "threat">("bribe");
  const [side, setSide] = useState<"defendant" | "plaintiff">("defendant");
  const [amount, setAmount] = useState("400");
  const [leverage, setLeverage] = useState("4");
  const [detail, setDetail] = useState("");
  useEffect(() => {
    if (open) { setKind("bribe"); setSide("defendant"); setAmount("400"); setLeverage("4"); setDetail(""); }
  }, [open]);
  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div className="of-modal-mask cry-mask" data-testid="judge-influence-mask" onClick={onClose}>
      <section className="cry-modal" role="dialog" aria-modal="true" aria-label="私下打点" onClick={(e) => e.stopPropagation()}>
        <header className="tr-gallery-head">
          <div>
            <h2>{judgeName}</h2>
          </div>
          <button type="button" className="of-close-btn" onClick={onClose} aria-label="收起">✕</button>
        </header>
        <div className="cry-body">
          <div className="court-inf-tabs">
            <button type="button" className={`cry-ground${kind === "bribe" ? " on" : ""}`} onClick={() => setKind("bribe")}>贿赂</button>
            <button type="button" className={`cry-ground${kind === "threat" ? " on" : ""}`} onClick={() => setKind("threat")}>威胁</button>
          </div>
          <div className="court-inf-row">
            <label>
              偏袒
              <select className="js-input" value={side} onChange={(e) => setSide(e.target.value as "defendant" | "plaintiff")} aria-label="偏袒一方">
                <option value="defendant">被告</option>
                <option value="plaintiff">原告</option>
              </select>
            </label>
            {kind === "bribe" ? (
              <label>
                灵石
                <input className="js-input" type="number" min={1} max={99999} value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="打点银额" />
              </label>
            ) : (
              <label>
                筹码
                <select className="js-input" value={leverage} onChange={(e) => setLeverage(e.target.value)} aria-label="威胁筹码">
                  <option value="1">一</option>
                  <option value="2">二</option>
                  <option value="3">三</option>
                  <option value="4">四</option>
                  <option value="5">五</option>
                </select>
              </label>
            )}
          </div>
          <input
            className="js-input"
            value={detail}
            onChange={(e) => setDetail(e.target.value)}
            maxLength={200}
            placeholder={kind === "bribe" ? "来由 / 托词" : "把柄 / 筹码"}
            aria-label="打点事由"
          />
          <div className="js-btn-row">
            <button
              type="button"
              className="js-act js-key"
              disabled={locked || (kind === "threat" && !detail.trim())}
              data-testid="btn-submit-influence"
              onClick={async () => {
                if (kind === "bribe") {
                  await onSubmit("bribe", { side, amount: Math.max(1, Number(amount) || 0), detail: detail.trim() });
                } else {
                  await onSubmit("threat", { side, leverage: Math.max(1, Math.min(5, Number(leverage) || 3)), detail: detail.trim() });
                }
                onClose();
              }}
            >{kind === "bribe" ? "行贿" : "施压"}</button>
            <button type="button" className="js-act" onClick={onClose}>收起</button>
          </div>
        </div>
      </section>
    </div>,
    document.body,
  );
}
