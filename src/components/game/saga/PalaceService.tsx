"use client";
import {formatCalendarDay} from "@/core/game/world-clock";
import {lazy,Suspense,useEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import type {publicVisit} from "@/core/game/night-story-server";
import {guardPosts,guardRanks} from "@/core/game/palace-access";
import {royalRoom} from "@/core/game/royal-house";
import {requestCharacterCard} from "@/core/game/character-card-bus";
import type {UniformKind} from "@/core/game/palace-uniform";
import {PalaceSelectionStage} from "./PalaceSelectionStage";
import {DuetStage} from "./DuetStage";
import {MirrorScene} from "./MirrorScene";
import css from "./PalaceService.module.css";
const Figure=lazy(()=>import("./RoyalFigure"));
const titles={clothes:"尚衣局",post:"侍卫营与内侍监",shift:"当值茶签",invite:"西窗留灯",offer:"商量调教",accord:"帘内约定"};
const roomLabel:Record<string,string>={court:"外朝",garden:"内苑",throne:"御前殿"};
type Page=keyof typeof titles|"";
type Props={x:ReturnType<typeof publicVisit>;busy:boolean;error?:string;currency:string;
  talk?:(name:string,draft?:string)=>void;act:(op:string,body?:Record<string,unknown>)=>Promise<boolean>};

export function PalaceService({x,busy,act,talk,error,currency}:Props){
  const [page,show]=useState<Page>(x.v.palace.service.shift?.accord?"accord":""),[kind,choose]=useState<UniformKind>("eunuch");
  const [stageMode,setStageMode]=useState<"guard"|"eunuch"|"barracks"|"">("");
  const [track,setTrack]=useState<"guard"|"eunuch">("guard");
  const [taskId,setTaskId]=useState("");
  const [offer,amount]=useState("0"),[line,write]=useState("");
  const [target,pickTarget]=useState(""),[approach,pickApproach]=useState<"stun"|"capture"|"kill">("stun");
  const [chosen,check]=useState<string[]>([]);
  const [pending,wait]=useState(false),[failed,fail]=useState(false);
  const modal=useRef<HTMLDialogElement>(null),lock=useRef(false);
  useEffect(()=>{
    const d=modal.current;
    if(!d||!page)return;
    if(d.showModal)d.showModal();else d.setAttribute("open","");
    return ()=>d.close?.();
  },[page]);
  const p=x.palace;
  if(!p||p.hidden)return null;
  const {room,palace}=x.v,{access,service:s}=p;
  const job=palace.service,t=job.shift;
  const open=(mode:Page)=>{
    fail(false);write("");check([]);amount("0");
    pickTarget(s.clerk||p.staff[0]||"");pickApproach("stun");
    choose(access.uniform||"eunuch");
    if(mode==="post"){
      setTrack(job.role==="pending"||job.role==="applicant"||job.role==="sworn"||job.role==="false"?"eunuch":"guard");
      const firstReady=guardPosts.find(g=>g.room===room&&job.rank>=g.rank)||guardPosts.find(g=>job.rank>=g.rank)||guardPosts[0];
      setTaskId(firstReady?.id||"gate");
    }
    show(mode);
  };
  const close=()=>{if(!lock.current)show("")};
  const locked=busy||pending;
  async function send(op:string,data:Record<string,unknown>={},stay=false){
    if(lock.current||busy)return;
    fail(false);lock.current=true;wait(true);
    try{
      if(await act(op,data)){
        if(!stay)show("");else write("")
      }else fail(true);
    }finally{lock.current=false;wait(false)}
  }
  const address=(name:string,draft?:string)=>{close();talk?.(name,draft)};
  const set=access.sets[kind],guard=kind==="guard";
  const active=set.parts.filter(i=>i.wearing).length;
  const night=x.clock.period===3,outer=room==="court",garden=room==="garden",hall=room==="harem",throne=room==="throne";
  const resting=job.role==="applicant"||job.role==="pending";
  const isGuard=job.role==="guard";
  const stamp=isGuard?s.guardRankName:job.role==="false"?"假籍":job.role==="sworn"?"在籍":job.role==="pending"?"候验":job.role==="applicant"?"旧单待验":"未入籍";
  const shiftRoom=t&&royalRoom(t.room);
  const showGuardFigure=page==="post"?(isGuard||(!job.role&&track==="guard")):guard;
  const role=showGuardFigure?"亲卫":"内侍",budget=p.funds+" "+currency;
  const figures=page==="clothes"||page==="post";
  const accord=t?.accord;
  const apprentice=page==="shift"||page==="offer"&&s.errand||page==="accord"&&accord?.room==="teaNook";
  const activeScene=apprentice?s.errand:s.inRoom;
  const portrait=(figures||!s.portrait)?showGuardFigure?"/portraits/ancient/spare-young-swordsman.webp":"/portraits/ancient/luqing.webp":s.portrait;
  const preview=figures?role+"制衣":s.companion||accord?.name||"离席";
  const ready=page==="accord"?!!accord:page==="offer"?s.propose&&!!s.duet:figures||!!page&&activeScene;
  const offerNum=offer.trim()===""?0:+offer;
  const canPay=Number.isSafeInteger(offerNum)&&offerNum>=0&&offerNum<=999999&&offerNum<=p.funds;
  const proceed=()=>void send("palaceUniform",{kind,action:"wear"});
  const activeTarget=p.staff.includes(target)?target:s.clerk||p.staff[0]||"";
  const inFetchZone=outer||garden||hall;
  const visit=(room:string)=>void send("enter",{venue:"palace",room});
  const noDuty=!!t&&!s.errand&&!s.inRoom;
  const pickedPost=guardPosts.find(g=>g.id===taskId)||guardPosts.find(g=>g.room===room&&job.rank>=g.rank)||guardPosts[0];
  const postAvailable=!!pickedPost&&s.canPost&&room===pickedPost.room&&job.rank>=pickedPost.rank;
  const duePassed=!!(job.due&&x.clock.day>=job.due);
  const postBtnTitle=isGuard?"侍卫营":job.role?"内侍监":"侍卫营与内侍监";
  const postBtnSub=isGuard?s.guardRankName+" · "+(s.canPost?"今日可当值":"查履历与差事"):job.role==="pending"?"候验 · "+formatCalendarDay(job.due)+" 到期":job.role==="applicant"?"继续验身":access.employed?s.designation+" · 查当值簿":"招录侍卫 / 报名内侍";
  return <>
    {(!room||outer||garden)&&<button type="button" data-op="court-clothes" onClick={()=>open("clothes")}>
      尚衣局<small>{access.uniform?"已穿齐 · 换回常服":"假扮内侍或亲卫"}</small></button>}
    {(!room||outer||room==="training")&&!access.wanted&&<button type="button" data-op="court-stage-guard" onClick={()=>setStageMode(night&&room==="training"?"barracks":"guard")}>
      {night&&room==="training"?"侍卫营房":"练武场"}<small>{night&&room==="training"?"查看夜间就寝侍卫":"集体选拔 / 营房"}</small></button>}
    {((outer&&!access.wanted)||((garden||throne)&&isGuard&&!access.wanted))&&<button type="button" data-op="court-post" onClick={()=>open("post")}>
      {postBtnTitle}<small>{postBtnSub}</small></button>}
    {garden&&access.servant&&<button type="button" data-op="court-start" onClick={()=>visit(p.registered?"harem":"court")}>
      {p.registered?"去后宫值房":"去外朝请宫籍"}<small>{p.registered?t?"查看今日差事":"六宫选一处接差":"先认一认六宫的人"}</small></button>}
    {s.errand&&<button type="button" data-op="court-shift" onClick={()=>open("shift")}>与{s.companion}备茶<small>{shiftRoom?.name} · {t?.practised?"已试茶礼":"试礼、逗趣、送茶"}</small></button>}
    {accord&&<button type="button" data-op="court-private" onClick={()=>open("accord")}>帘内约定<small>{accord.name} · {s.training?"继续调教或叫停":"结束约定"}</small></button>}
    {s.inRoom&&!accord&&<button type="button" data-op="court-invite" onClick={()=>open("invite")}>
      {s.privateVisit?"灯下私语":s.invited?"西窗留灯":"送茶复命"}<small>{s.privateVisit?"两人独处":s.invited?"赴约或告退":"收茶具回值房"}</small></button>}
    {(hall&&noDuty||outer&&night&&!!s.clerk)&&<button type="button" data-op="court-next" disabled={locked} onClick={()=>void send("dawn")}>
      候至明早<small>{hall?"明日重新领签":"等内侍监开簿"}</small></button>}
    {ready&&page&&createPortal(<dialog ref={modal} className={css.desk} aria-label={titles[page]}
      onCancel={e=>{if(e.target===e.currentTarget){e.preventDefault();close()}}}
      onClick={e=>{if(e.target===e.currentTarget)close()}}>
      <div className={css.frame}>
        <header className={css.top}>
          <span>{figures?"内务":"六宫"}</span><h2>{titles[page]}</h2>
          <small>{figures?formatCalendarDay(x.clock.day)+"　·　随身 "+budget:shiftRoom?.name+"　·　"+(night?"入夜":"日间")}</small>
          <button type="button" onClick={close} disabled={pending} aria-label="收起值簿">合上　×</button>
        </header>
        <div className={css.openBook}>
          <div className={css.ink}>
            <div className={css.figure}>
              <Suspense fallback={<img src={portrait} alt={preview}/>}>
                <Figure key={preview} name={preview} index={shiftRoom?.index||0} maid={apprentice}
                  portrait={portrait} uniform={figures?(showGuardFigure?"guard":"eunuch"):undefined}/>
              </Suspense>
            </div>
            <div className={css.mark}><b>{figures?role+"服式":preview}</b><small>{figures?showGuardFigure?"金吾卫　·　御前随班":"内侍监　·　内廷随班":apprentice?"当值宫女":shiftRoom?.role}</small></div>
            <small>左右拖动或用方向键转身</small>
          </div>
          <section className={css.paper} aria-busy={locked}>
            {page==="clothes"&&<>
              <div className={css.tabs} role="group" aria-label="制衣样式">
                {(["eunuch","guard"] as const).map(k=><button type="button" key={k} data-kind={k} aria-pressed={kind===k}
                  onClick={()=>{choose(k);fail(false)}} disabled={locked}>{k==="eunuch"?"内侍":"亲卫"} · {access.sets[k].parts.length} 件</button>)}
              </div>
              <p>{guard?"随巡防班直入内苑，能到御前殿值守。":"随内侍直入内苑，可去后宫领茶签。"}宫服不卖，须凭真实持有并整套穿齐。</p>
              <ul className={css.parts}>{set.parts.map(item=><li key={item.slot}>
                <span>{item.name}</span><small data-worn={item.wearing}>{item.wearing?"已穿戴":item.owned?"在行囊":"未取得"}</small>
              </li>)}</ul>
              <small>穿齐 {active} / {set.parts.length}　{set.extra.length?"换装时收起"+set.extra.join("、"):"冠帽单戴，腰封缝在外袍上。"}</small>
              <div className={css.actions}>
                {job.previous&&<button type="button" disabled={locked} data-op="court-restore" onClick={()=>void send("palaceUniform",{action:"restore"})}>换回常服</button>}
                <button disabled={locked||set.active||!set.complete} type="button" data-op="court-dress" className={css.main} onClick={proceed}>
                  {set.active?"已穿齐":set.complete?"换上全套":"尚未备齐"}</button>
              </div>
              {!set.complete&&<div className={css.envelope}>
                <small>获取途径：托内侍潜取、亲自潜入尚衣局，或制伏并搜取在场人员。私订、赠送或私售制式宫服皆属重罪；对方可能收下后举报，须选对合作之人。</small>
                <label>目标人物<select aria-label="目标人物" value={activeTarget} disabled={locked||!p.staff.length} onChange={e=>pickTarget(e.target.value)}>
                  {p.staff.map(n=><option key={n} value={n}>{n}</option>)}
                </select></label>
                <label>说辞或行动<input value={line} maxLength={200} disabled={locked} aria-label="找衣行动" onChange={e=>write(e.target.value)} placeholder="写下交涉说辞或潜入路线…"/></label>
                <label>提议银两（可选，不保证成交）<input type="number" aria-label="找衣提议银两" min={0} max={999999} value={offer} disabled={locked} onChange={e=>amount(e.target.value)}/> {currency}</label>
                <div className={css.actions}>
                  <button type="button" data-op="court-fetch" disabled={locked||!inFetchZone||!activeTarget||!line.trim()||!canPay}
                    onClick={()=>void send("palaceFetch",{kind,target:activeTarget,text:line,amount:offerNum},true)}>托内侍潜取</button>
                  <button type="button" data-op="court-raid" disabled={locked||!inFetchZone||!line.trim()}
                    onClick={()=>void send("palaceRaid",{kind,text:line},true)}>潜入尚衣局</button>
                </div>
                <label>制伏方式<select aria-label="制伏方式" value={approach} disabled={locked} onChange={e=>pickApproach(e.target.value as "stun"|"capture"|"kill")}>
                  <option value="stun">击昏</option><option value="capture">擒住</option><option value="kill">击杀</option>
                </select></label>
                <button type="button" data-op="court-overpower" disabled={locked||!activeTarget||!line.trim()}
                  onClick={()=>void send("palaceOverpower",{target:activeTarget,approach,text:line},true)}>动手夺衣</button>
              </div>}
              {!!p.searchable?.length&&<div className={css.envelope}>
                <small>现场可搜取的目标：</small>
                <div className={css.actions}>
                  {p.searchable.map(n=><button key={n} type="button" data-op="court-search" disabled={locked}
                    onClick={()=>void send("palaceSearch",{target:n},true)}>搜取 {n}</button>)}
                </div>
              </div>}
            </>}
            {page==="post"&&<>
              <div className={css.caption}>{isGuard?(s.officer||"将领离席"):(s.clerk||"掌事离席")}　·　{stamp}</div>
              {isGuard?<>
                <h3>{s.guardRankName}{job.rank>=s.guardMaxRank?"（已至顶品）":""} · 立功 {job.merit} 次</h3>
                <small>当值试定俸禄：{s.guardWage} {currency}/差（开发试定工资，非请托价）　·　今日：{job.lastDay===x.clock.day?"已当值":"未当值"}</small>
                {access.uniform!=="guard"&&<div className={css.risk}>
                  <strong>尚未穿齐亲卫全套值服，无法当值。</strong>
                  <div className={css.actions}><button type="button" onClick={()=>open("clothes")}>去尚衣局查缺件与换装</button></div>
                </div>}
                <ul className={css.parts}>{guardPosts.map(g=>{
                  const ok=job.rank>=g.rank&&room===g.room&&s.canPost;
                  return <li key={g.id}>
                    <span><button type="button" aria-pressed={pickedPost?.id===g.id} onClick={()=>setTaskId(g.id)} disabled={locked}>
                      {g.title}</button> <small>{roomLabel[g.room]||g.room} · {guardRanks[g.rank]}起</small></span>
                    <small data-worn={ok}>{job.rank<g.rank?"品级未足":room!==g.room?"需赴"+(roomLabel[g.room]||g.room):s.canPost?"可当值":"今日已办/未着甲"}</small>
                  </li>;
                })}</ul>
                {pickedPost&&<div className={css.envelope}>
                  <small>{pickedPost.detail}</small>
                  <label className={css.say}>差事处置方案
                    <input value={line} maxLength={400} disabled={locked||!postAvailable} aria-label="差事处置方案" onChange={e=>write(e.target.value)} placeholder="写下你的处置过程与判断…"/>
                  </label>
                  <div className={css.actions}>
                    <button type="button" className={css.main} data-op="palacePost" disabled={locked||!postAvailable||!line.trim()}
                      onClick={()=>void send("palacePost",{task:pickedPost.id,text:line},true)}>呈报上官（{s.officer||"将领"}）</button>
                  </div>
                </div>}
                {job.last&&<p aria-live="polite" className={css.quote}>{job.last}</p>}
                {!!job.reports.length&&<div className={css.envelope}>
                  <small>履历与上官评价（最近 {job.reports.length} 条）</small>
                  <ul className={css.parts}>{[...job.reports].reverse().map((r,i)=><li key={i}><small>{r}</small></li>)}</ul>
                </div>}
              </>:resting?<>
                <h3>{job.role==="pending"?"候验到期提醒":"旧报名单待验"}</h3>
                {job.role==="pending"?<div className={css.risk}>
                  <strong>{formatCalendarDay(job.due)} 验身到期（当前 {formatCalendarDay(x.clock.day)}）</strong>
                  <small>逾期未与掌事谈妥免验，将不可逆净身入籍：生命值减 10，名声加「阉人」。当前第 3 日到期为开发试定规则。</small>
                </div>:<p>门闩落下，掌事停了笔。「旧花名册还挂着你的名。你想怎么办？」</p>}
                {!s.clerk?<p>内侍监掌事今日不在。</p>:night?<p>今日的花名册已封，请明早再来。</p>:<>
                  {!s.alreadySworn&&<div className={css.envelope}>
                    <label className={css.say}>交涉说辞
                      <input value={line} maxLength={400} disabled={locked||duePassed} aria-label="交涉说辞" onChange={e=>write(e.target.value)} placeholder="可零银说服，或自愿提出条件…"/>
                    </label>
                    <label>提议银两（可选，默认 0）<input type="number" aria-label="银封数额" min={0} max={999999} value={offer} disabled={locked||duePassed} onChange={e=>amount(e.target.value)}/> {currency}</label>
                    <small>金额仅为提议，不保证成交；拒收、还价或超时失败均不扣款。</small>
                    <div className={css.actions}>
                      <button type="button" disabled={locked||duePassed||!line.trim()||!canPay} className={css.main} data-op="court-bargain"
                        onClick={()=>void send("palaceInspection",{choice:"bargain",text:line,amount:offerNum},true)}>
                        {duePassed?"已到验身日":offerNum>p.funds?"钱袋不足":"自由商谈免验"}</button>
                    </div>
                  </div>}
                  {job.role==="applicant"?<div className={css.actions}>
                    <button type="button" disabled={locked} data-op="court-cancel" onClick={()=>void send("palaceInspection",{choice:"cancel"})}>取回报名单</button>
                  </div>:<small>已领衣入候验簿，须在到期日前找掌事商量免验。</small>}
                </>}
                {job.last&&<p aria-live="polite" className={css.quote}>{job.last}</p>}
              </>:access.employed?<><h3>{s.designation} · 已当 {job.merit} 班</h3>
                <p>凭名册可入内苑。每班试定俸禄 {s.wage} {currency}，每满三班升一级，至掌茶为止。</p>
                {job.role==="false"&&<p>验身簿上那道假印还在。若夜间被当场拿住，掌事会撇清关系。</p>}
                {job.role==="sworn"&&<small>身份：已净身入籍，不可逆。</small>}
                {job.last&&<p aria-live="polite" className={css.quote}>{job.last}</p>}
                <div className={css.actions}><button type="button" disabled={locked} className={css.main} onClick={()=>visit(p.registered?"harem":"court")}>{p.registered?"去后宫值房":"回外朝请宫籍"}</button></div>
              </>:!s.adult?<p>宫中只招收成年人。请先在角色卡上填明年龄。</p>:night?<p>今日的花名册已封，请明早再来。</p>:
              <>
                <div className={css.tabs} role="group" aria-label="招录通道">
                  <button type="button" aria-pressed={track==="guard"} disabled={locked} onClick={()=>{setTrack("guard");fail(false)}}>应募侍卫</button>
                  <button type="button" aria-pressed={track==="eunuch"} disabled={locked} onClick={()=>{setTrack("eunuch");fail(false)}}>报名内侍</button>
                </div>
                {track==="guard"?<>
                  <h3>{s.schedules.guard.label} · {s.schedules.guard.size} 进 {s.schedules.guard.quota}</h3>
                  <p>{s.schedules.guard.summary}</p>
                  <small>{s.schedules.guard.open?"当前正值选拔期（"+s.schedules.guard.venueName+"）":"下次开放："+formatCalendarDay(s.schedules.guard.nextDay)+" 白日"}</small>
                  {!s.officer?<p>当值将领今日不在。</p>:<>
                    {(!job.selection||job.selection.track!=="guard"||job.selection.day!==x.clock.day)&&<div className={css.actions}>
                      <button type="button" disabled={locked||!s.schedules.guard.open} data-op="palaceSelectBatch-guard"
                        onClick={()=>void send("palaceSelectBatch",{track:"guard"},true)}>报名查看本批名单</button>
                    </div>}
                    {job.selection&&job.selection.track==="guard"&&job.selection.day===x.clock.day&&<div className={css.envelope}>
                      <small>本批候选（{job.selection.candidates.length} 人，拟录 {job.selection.quota} 人）：</small>
                      <ul className={css.parts}>{job.selection.candidates.map(c=><li key={c.name}>
                        <span>{c.name}{c.isPlayer?"（你）":""} · {c.age}岁{c.realm?" · "+c.realm:""}</span>
                        <small>{c.trait}</small>
                      </li>)}</ul>
                      {job.selection.status==="open"?<>
                        <label className={css.say}>集体考核表现或说辞
                          <input value={line} maxLength={400} disabled={locked||!s.schedules.guard.open} aria-label="应募说辞或本事" onChange={e=>write(e.target.value)} placeholder="展示你的武艺、战绩或说辞，与同批候选同场受审…"/>
                        </label>
                        <div className={css.actions}>
                          <button type="button" disabled={locked||!s.schedules.guard.open||!line.trim()} className={css.main} data-op="palaceSelection-guard"
                            onClick={()=>void send("palaceSelection",{track:"guard",text:line},true)}>开始集体考核</button>
                        </div>
                      </>:<div className={css.envelope}>
                        <strong>总评：{job.selection.summary}</strong>
                        <ul className={css.parts}>{job.selection.results.map(r=><li key={r.name}>
                          <span>{r.name} · {r.status==="admitted"?"录取":r.status==="waitlist"?"候补":"落选"}</span>
                          <small>{r.comment}</small>
                        </li>)}</ul>
                      </div>}
                    </div>}
                  </>}
                </>:<>
                  <h3>{s.schedules.eunuch.label} · {s.schedules.eunuch.size} 进 {s.schedules.eunuch.quota}</h3>
                  <p>{s.schedules.eunuch.summary}</p>
                  <small>{s.schedules.eunuch.open?"当前正值选拔期（"+s.schedules.eunuch.venueName+"）":"下次开放："+formatCalendarDay(s.schedules.eunuch.nextDay)+" 白日"}</small>
                  <div className={css.risk}><strong>{s.alreadySworn?"你已是内侍身份，照实入籍不重复扣血。":"若到期未谈妥，将不可逆净身入籍：生命值减 10，名声加「阉人」。"}</strong></div>
                  {!s.clerk?<p>内侍监掌事今日不在。</p>:!s.canSwear?<p>当前身份不符合内侍报名条件。</p>:<>
                    {(!job.selection||job.selection.track!=="eunuch"||job.selection.day!==x.clock.day)&&<div className={css.actions}>
                      <button type="button" disabled={locked||!s.schedules.eunuch.open} data-op="palaceSelectBatch-eunuch"
                        onClick={()=>void send("palaceSelectBatch",{track:"eunuch"},true)}>报名查看本批名单</button>
                    </div>}
                    {job.selection&&job.selection.track==="eunuch"&&job.selection.day===x.clock.day&&<div className={css.envelope}>
                      <small>本批候选（{job.selection.candidates.length} 人，拟录 {job.selection.quota} 人）：</small>
                      <ul className={css.parts}>{job.selection.candidates.map(c=><li key={c.name}>
                        <span>{c.name}{c.isPlayer?"（你）":""} · {c.age}岁</span>
                        <small>{c.trait}</small>
                      </li>)}</ul>
                      {job.selection.status==="open"?<>
                        <label className={css.say}>报名说辞
                          <input value={line} maxLength={400} disabled={locked||!s.schedules.eunuch.open} aria-label="报名说辞" onChange={e=>write(e.target.value)} placeholder="写下你进宫当差的说辞，与同批候选一同受审…"/>
                        </label>
                        <div className={css.actions}>
                          <button type="button" disabled={locked||!s.schedules.eunuch.open||!line.trim()} className={css.main} data-op="palaceSelection-eunuch"
                            onClick={()=>void send("palaceSelection",{track:"eunuch",text:line},true)}>开始集体考核</button>
                        </div>
                      </>:<div className={css.envelope}>
                        <strong>总评：{job.selection.summary}</strong>
                        <ul className={css.parts}>{job.selection.results.map(r=><li key={r.name}>
                          <span>{r.name} · {r.status==="admitted"?"录取":r.status==="waitlist"?"候补":"落选"}</span>
                          <small>{r.comment}</small>
                        </li>)}</ul>
                      </div>}
                    </div>}
                  </>}
                </>}
                {job.last&&<p aria-live="polite" className={css.quote}>{job.last}</p>}
              </>}
            </>}
            {page==="offer"&&s.propose&&<>
              <div className={css.caption}>{apprentice?"茶房里间":"西窗帘下"}　·　只限这一次</div>
              <h3>先问问{s.companion}的意思</h3>
              <p>只谈勾选的几件事，谁都可以中途叫停。</p>
              <fieldset className={css.choices}>
                <legend>两人的约定</legend>
                {s.choices.map(c=><label key={c.id} className={css.check}>
                  <input type="checkbox" data-choice={c.id} disabled={locked} checked={chosen.includes(c.id)}
                    onChange={e=>check(e.target.checked?[...chosen,c.id]:chosen.filter(k=>k!==c.id))}/>{c.label}
                </label>)}
              </fieldset>
              <div className={css.actions}>
                <button type="button" disabled={locked} onClick={()=>open(apprentice?"shift":"invite")}>再想想</button>
                <button className={css.main} type="button" data-op="court-agree" disabled={locked||p.closing||!!s.need||!chosen.length}
                  onClick={()=>void send("palaceInvite",{target:s.companion,choices:chosen})}>问她的意思</button>
              </div>
            </>}
            {page==="accord"&&accord&&<>
              <div className={css.caption}>{apprentice?"茶房里间":"西窗帘下"}　·　{accord.name}</div>
              {s.training?<><small className={css.terms}>「{accord.terms}」</small>
                <p aria-live="polite" className={css.quote}>{job.last}</p>
                {!!s.acts.some(a=>a.id!=="tattoo")&&<div className={css.moves} role="group" aria-label="两人的调教">
                  {s.acts.filter(a=>a.id!=="tattoo").map(a=><button key={a.id} type="button" data-practice={a.id} disabled={locked||a.used}
                    onClick={()=>void send("palacePractice",{target:accord.name,act:a.id},true)}>{a.label}{a.used?" ✓":""}</button>)}
                </div>}
                {s.acts.filter(a=>a.id==="tattoo").map(a=><div className={css.inscribe} key={a.id}>
                  <input aria-label="墨痕" maxLength={12} disabled={locked||a.used} value={line} onChange={e=>write(e.target.value)} placeholder={a.used?"墨痕已留在人物卡":"墨痕 · 最多十二字"}/>
                  <button type="button" data-practice={a.id} disabled={locked||a.used||!line.trim()}
                    onClick={()=>void send("palacePractice",{target:accord.name,act:a.id,text:line},true)}>{a.label}{a.used?" ✓":""}</button>
                </div>)}
                <small>{accord.acts.length>=3?"逗留已久，宫里多了一分风声。":s.acts.length>=3?"本次第三项起会传出风声，日后赴约更危险。":""}{s.privatePair?" 演出可反复看，不重复记账。":""}</small>
                <div className={css.social}>
                  {s.privatePair&&<DuetStage {...s.privatePair} agreed={true} initial={apprentice?11:8} skinId={apprentice?"palace_jade":"palace_vermilion"}/>}
                  {talk&&<button type="button" data-op="court-talk" disabled={locked} onClick={()=>address(accord.name)}>交谈</button>}
                  <button type="button" data-op="court-card" disabled={locked} onClick={()=>{close();requestCharacterCard(accord.name)}}>人物卡</button>
                </div>
              </>:<p role="status">对方此刻不能继续。请结束这次约定。</p>}
              <div className={css.actions}>
                <small>{apprentice?"结束后回值房，仍可送茶。":"结束后收好茶具，回值房。"}</small>
                <button type="button" className={css.main} data-op="court-stop" disabled={locked} onClick={()=>void send("palaceEnd")}>到此为止</button>
              </div>
            </>}
            {activeScene&&(page==="invite"||page==="shift")&&t&&<>
              <div className={css.caption}>{apprentice?"同班":"殿中"}　·　{s.companion}</div>
              <h3>{apprentice?"茶盏还温着":s.privateVisit?"西窗的灯已经熄了":s.invited?"「今夜，你肯留下吗？」":"茶已送到"}</h3>
              <p className={css.quote} aria-live="polite">{job.last||s.profile}</p>
              {apprentice?<>
                {!t.flirted&&s.canFlirt&&<label className={css.say}>想对她说的话
                  <input value={line} maxLength={120} disabled={locked} aria-label="对宫女说" onChange={e=>write(e.target.value)}
                    placeholder={t.practised?"趁她靠近，轻声说一句…":"先合练茶礼，可亲自教她一句…"}/></label>}
                <div className={css.actions}>
                  {!t.practised&&<button disabled={locked||p.closing} type="button" data-op="palaceLesson" onClick={()=>void send("palaceLesson",{target:t.maid,text:line},true)}>教她茶礼</button>}
                  {!t.flirted&&s.canFlirt&&<button type="button" disabled={locked||p.closing||!line.trim()} data-op="palaceFlirt" onClick={()=>void send("palaceFlirt",{target:t.maid,text:line},true)}>调笑一句</button>}
                  <button className={css.main} type="button" disabled={locked||p.closing} data-op="palaceServe" onClick={()=>void send("palaceServe")}>送茶入殿{access.employed?" · 领俸 "+s.wage:" · 不署名"}</button>
                </div>
                <small>{t.lookout?"她答应在廊下替你望风。":t.flirted?"这班就到这里，别再催她。":"先试茶礼能增进信任。她愿不愿帮忙，得听她自己说。"}</small>
              </>:!s.privateVisit?<>
                {s.invited&&<div className={css.risk}><strong>{s.risk?"有巡防当值，极易被撞见":"眼下未见值守，仍须留神"}</strong>
                  <small>{s.watching?"宫女望风　":""}{palace.observed?"已查换防　":"可先去观察换防　"}{job.heat?"已有风声　":""}被拿住会押往公堂{access.employed?"，并撤去差事":""}。</small></div>}
                <div className={css.actions}>
                  <button type="button" data-op="court-leave" disabled={locked} onClick={()=>void send("palaceMeet",{choice:"leave"})}>告退回值房</button>
                  {s.invited&&(night?<button className={css.main} type="button" disabled={locked||p.closing} data-op="court-meet" onClick={()=>void send("palaceMeet",{choice:"meet"},true)}>留下私会</button>:
                    <button className={css.main} type="button" disabled={locked} data-op="court-night" onClick={()=>void send("night",{},true)}>留到入夜</button>)}
                </div>
              </>:<small>只有你们两人知道。再赴夜约，巡防会查得更紧。</small>}
              {s.propose&&s.duet&&(s.need?<small>{s.need}。多与{s.companion}同班、交谈，熟悉后再问她。</small>:
                <button className={css.promise} type="button" data-op="court-offer" disabled={locked||p.closing} onClick={()=>open("offer")}>
                  商量调教　·　{apprentice?"请她去茶房里间":"请她落帘"}</button>)}
              {talk&&s.privateVisit&&s.propose&&night&&!p.closing&&<div className={css.stay}>
                <button type="button" data-op="court-stay" disabled={locked}
                  onClick={()=>address(s.companion,s.companion+"，今夜我想留下来陪你。你愿不愿意？若你也愿意，我们先说好界限和避孕的事。")}>商量留宿</button>
                <small>先拟一句话，亲自发送才会续写。{s.alreadySworn?"你已净身，不能生育。":"是否有孕要看往后的故事。"}</small>
              </div>}
              {p.closing&&<small>天快亮了，这班就要换签。</small>}
              <div className={css.social}>
                {talk&&<button type="button" disabled={locked} data-op="court-talk" onClick={()=>address(s.companion)}>同{s.companion}交谈</button>}
                <button type="button" disabled={locked} data-op="court-card" onClick={()=>{close();requestCharacterCard(s.companion)}}>查看人物卡</button>
                {s.duet&&<MirrorScene {...s.duet} shot={apprentice?"collar":s.privateVisit?"mirror":"tea"} skinId={apprentice?"palace_jade":"palace_vermilion"}/>}
              </div>
              {s.duet&&<small>{apprentice?"整领":s.privateVisit?"合掌":"奉茶"} · 双人演出使用预设衣装，不改变身上物件。</small>}
            </>}
            {failed&&<p role="alert">{error||"未办成，请检查当前衣物和所在位置。"}</p>}
          </section>
        </div>
      </div>
    </dialog>,document.body)}
    {stageMode&&<PalaceSelectionStage x={x} initialMode={stageMode} busy={locked} error={error} onClose={()=>setStageMode("")} act={(op,data)=>act(op,data)}/>}
  </>;
}

