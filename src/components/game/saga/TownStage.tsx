"use client";
import {useState, type ReactNode} from "react";
import {ageMark} from "./role-age";
import {requestCharacterCard} from "@/core/game/character-card-bus";
import type {publicVisit} from "@/core/game/night-story-server";
import palaceStyles from "./PalaceActions.module.css";
import {TownScenery} from "./TownScenery";
import {TownStillLife} from "./TownStillLife";
import {RoomActions} from "./RoomActions";
import {roomScene,type RoomAct} from "./room-actions";
import {isNightPeriod} from "@/core/game/world-clock";
import {resolveSceneSchedule} from "@/core/game/npc-schedule";
import {SceneCastRail, type SceneCastMember} from "./SceneCastRail";
import type {SceneMarker} from "@/core/game/scene-markers";

type View = ReturnType<typeof publicVisit>;
type Card = {name:string; age?:number|null; role:string; title:string; bio:string; avatarUrl:string; gender:string; isSelf:boolean};
type Slot = "见闻簿" | "现场" | "往来" | "行囊" | "行程" | "顺路" | "去处";
type Props = {
  x:View; cards:Card[]; me?:Card|null; party:string[]; place:string;
  busy:boolean; error:string; notice:string; still:boolean;
  enter:(venue:string,room?:string,zone?:string)=>void;
  talk:(name:string, draft?:string)=>void;
  onInteract?:(name:string)=>void;
  onOpenChat?:(who?:string)=>void;
  roomAct?:RoomAct;
  onService?:()=>void;
  markers?:SceneMarker[];
  onTriggerMarker?:(marker:SceneMarker)=>void;
  onDismissMarker?:(id:string)=>void;
  selected:string; select:(name:string)=>void;
  draft:string; saveDraft:(text:string)=>void; submit:(text:string)=>void;
  actions:ReactNode; company:ReactNode; kit:ReactNode; journey:ReactNode; links:ReactNode;
};
export function watchAge(x:View,name:string){
  return (x.watch as View["watch"] & {ages?:Record<string,number|null>}).ages?.[name];
}
// 站位只认服务端的在场名单，不能把家谱、全城名册或离队记录当成当前角色。
export function castAt(x:View,cards:Card[],party:string[]){
  return Array.from(new Set(x.people)).filter(name=>name && name!==x.city?.me).map(name=>{
    const c=cards.find(a=>a.name===name);
    const resident=x.residents.find(a=>a.name===name);
    const row=x.city?.rows.find(a=>a.name===name);
    const guard=x.watch.patrol.includes(name);
    const companion=party.includes(name);
    const role=guard?"巡夜":companion?"同行":resident?.role||row?.role||c?.role||c?.title||"在场";
    const age=c?.age??resident?.age??(row as {age?:number}|undefined)?.age??watchAge(x,name);
    const src=c?.avatarUrl||resident?.portrait||row?.portrait||"";
    const rank=guard?3:companion?2:/掌柜|东家|主事|师傅|店主|管事|主官|老板|庄主/.test(role)?0:1;
    return {name,role,age,src,rank,sleeping:x.sleeping.includes(name),
      sheet:{...resident,name,role,age,portrait:src,title:c?.title||role,gender:c?.gender,background:c?.bio||resident?.bio}};
  }).sort((a,b)=>a.rank-b.rank);
}
type Person=ReturnType<typeof castAt>[number];
function Portrait({who}:{who:Pick<Person,"src"|"name">}){
  const [failed,setFailed]=useState("");
  return who.src&&failed!==who.src?<img src={who.src} alt="" onError={()=>setFailed(who.src)}/>:<i aria-hidden="true">{who.name.slice(0,1)}</i>;
}
const positions:Record<string,number[]>={
  palace:[24,76,50,9,91],arena:[52,26,76,12,89],workshop:[37,16,62,78,90],courtyard:[50,27,74,12,89],
  dungeon:[30,51,74,11,89],manor:[50,28,72,12,89],homes:[42,20,68,83,94],
  street:[39,62,20,79,92],counter:[35,15,55,74,89]
};
export function stageSeats(people:Person[],type:string,still:boolean){
  const xs=still?[32,12,52]:positions[type]||positions.street;
  const free=new Set(xs);
  return people.map(p=>{
    const a=Array.from(free);
    const left=p.rank===3?Math.max(...a):p.rank===2?Math.min(...a):a[0];
    free.delete(left);
    return left;
  });
}
function TownJournal({clues}:{clues:string[]}) {
  if(!clues.length) return <p className="stage-journal-empty">尚无见闻</p>;
  return <ol className="stage-journal" aria-label="见闻簿" reversed
    onPointerDown={event=>{
      if(event.pointerType!=="mouse" || event.button!==0) return;
      const list=event.currentTarget;
      const tray=list.parentElement;
      if (!tray || tray.scrollHeight<=tray.clientHeight) return;
      list.setPointerCapture(event.pointerId);
      const start=event.clientY+tray.scrollTop;
      list.onpointermove=move=>{tray.scrollTop=start-move.clientY};
      list.onlostpointercapture=()=>{list.onpointermove=null;list.onlostpointercapture=null};
    }}>
    {[...clues].reverse().map((line,i)=><li key={clues.length-i}><span>{clues.length-i}</span>{line}</li>)}
  </ol>;
}

export function TownStage({x,cards,me,party,busy,place,still,error,notice,enter,talk,onInteract,onOpenChat,roomAct,onService,markers,onTriggerMarker,onDismissMarker,selected,select,draft,saveDraft,submit,actions,company,kit,journey,links}:Props){
  const {v,site,entry}=x;
  const {venue,room,zone}=v;
  const residential=venue==="manor"||venue==="homes";
  const cast=residential?[]:castAt(x,cards,party);
  const [offset,move]=useState(0);
  const name=selected;
  const [slot,switchTo]=useState<Slot>("现场");
  const [object,inspect]=useState(false);
  const [text,edit]=useState(draft);
  const [railOpen,setRailOpen]=useState(false);
  const [openMarkerId,setOpenMarkerId]=useState("");
  const examine=()=>{
    choose("");
    const next=text.trim()||site?.ask||"";
    edit(next);saveDraft(next);inspect(true);
  };

  const schedules=resolveSceneSchedule({
    names: cast.map(p=>p.name),
    scene: "town",
    clock: x.clock,
    onDutyNames: x.watch.patrol,
    restingNames: x.sleeping,
  });
  const railCast: SceneCastMember[] = cast.map(p=>({
    name: p.name,
    role: p.role,
    age: p.age,
    gender: p.sheet?.gender,
    src: p.src,
    sleeping: p.sleeping,
    schedule: schedules[p.name],
    sheet: p.sheet as Record<string, unknown>,
  }));
  const size=still?3:5;
  const pages=Math.max(1,Math.ceil(cast.length/size));
  const activeIndex=cast.findIndex(p=>p.name===name);
  const page=activeIndex<0?Math.min(offset,pages-1):Math.floor(activeIndex/size);
  const shown=cast.slice(page*size,page*size+size);
  const person=shown.find(p=>p.name===name);
  const xs=stageSeats(shown,site&&x.shopId?"counter":venue,still);
  const doors=x.zones.length?x.zones:x.doors;
  const progress=(site as {progress?:{done:number;total:number;caption:string}}|undefined)?.progress;
  const tab=slot==="顺路"&&!site?.links.length?"现场":slot;
  const title=site?.title||place.replace(/ · (门前|潜入)$/,"").split(" · ").at(-1);
  const summary=x.palace?x.palace.hint:entry.infiltrated?"已潜入屋内，脚步声可能惊动旁人。":x.closed?"已打烊。可留在门外行动，或等到开门。":x.opening&&entry.outside&&!v.night.clues.some(c=>c.startsWith("裴宅"))?x.opening:site?.scene||x.roomHint;
  const choose=(next:string)=>{select(next);inspect(false);switchTo("现场")};
  const open=()=>person&&requestCharacterCard(person.name,person.sheet);
  const routes=<div className="stage-doors" aria-label="附近门牌">
    {doors.map(d=><button type="button" key={d.id} data-room={d.id} disabled={busy} title={d.hint}
      aria-pressed={(x.zones.length?zone:room)===d.id}
      onClick={()=>x.zones.length?enter(venue,room,d.id):enter(venue,d.id)}>{d.name}{tab==="去处"&&<small>{d.hint}</small>}</button>)}
  </div>;
  if(roomAct && roomScene(x)){
    const options = [["附近",routes],["见闻",actions],["往来",company],["行囊",kit],["行程",journey],["顺路",links]] as const;
    return <RoomActions x={x} act={roomAct} busy={busy} error={error} notice={notice} onSelect={select}
      onInteract={onInteract} onOpenChat={onOpenChat} onStory={talk} onService={onService}
      more={<div className="room-play-more">
        {options.map(([label,content])=>{
          if ((label==="附近" && !doors.length) || (label==="顺路" && !site?.links.length)) return null;
          return <details key={label} name="room-more"><summary>{label}</summary><div>{content}</div></details>;
        })}
      </div>}/>;
  }
  return <div className={x.palace?"town-stage "+palaceStyles.venue:"town-stage"} data-venue={venue} data-site={site?.code||x.shopId||venue} data-wide={tab!=="现场"} data-private={residential} data-outside={entry.outside}>
    {!x.palace&&<TownScenery code={site?.code||[venue,room].join("/")} dark={isNightPeriod(x.clock.period)} painted={!!site&&!still}/>}
    <header className="stage-head">
      <div>
        {room&&<button disabled={busy} onClick={()=>enter(!zone&&venue==="brothel"?"market":venue,zone?room:"")}>‹ {zone?x.doors.find(d=>d.id===room)?.name:"出门"}</button>}
        <h1>{title}</h1>
        {x.palace&&<b>{x.palace.hidden?"隐匿中":x.palace.access.title}</b>}
        {(entry.gate||x.closed)&&<b>{x.closed?"打烊":entry.access}</b>}
        {progress&&<span title={progress.caption}>{progress.caption} · {progress.done}/{progress.total}</span>}
      </div>
      {!!doors.length&&tab!=="去处"&&routes}
    </header>
    <div className="stage-space">
      {!!markers?.length && (
        <div className="stage-markers" aria-label="场景随机事件">
          {markers.map((m) => {
            const open = openMarkerId === m.id;
            return (
              <div key={m.id}>
                <button
                  type="button"
                  className={"stage-marker-pin " + (m.kind === "!" ? "is-bang" : "is-ask")}
                  onClick={() => setOpenMarkerId(open ? "" : m.id)}
                  aria-expanded={open}
                  title={m.hint}
                >
                  <b>{m.kind}</b>
                  <span>{m.title}</span>
                </button>
                {open && (
                  <div className="stage-marker-card" role="dialog" aria-label={m.title}>
                    <div className="stage-marker-head">
                      <em className={m.kind === "!" ? "is-bang" : "is-ask"}>{m.kind}</em>
                      <b>{m.title}</b>
                      <button type="button" aria-label="收起事件" onClick={() => setOpenMarkerId("")}>×</button>
                    </div>
                    <p>{m.hint}</p>
                    {!!m.actors.length && (
                      <div className="stage-marker-actors">
                        {m.actors.map((aname) => {
                          const acard = cards.find((c) => c.name === aname);
                          const ares = x.residents.find((r) => r.name === aname);
                          const arow = x.city?.rows.find((r) => r.name === aname);
                          const src = acard?.avatarUrl || ares?.portrait || arow?.portrait || "";
                          const arole = ares?.role || arow?.role || acard?.role || "在场";
                          return (
                            <div key={aname} className="stage-marker-actor">
                              <button type="button" className="stage-marker-face" onClick={() => requestCharacterCard(aname, { name: aname, role: arole, portrait: src, age: acard?.age ?? ares?.age })}>
                                {src ? <img src={src} alt="" /> : <i>{aname.slice(0, 1)}</i>}
                                <span><b>{aname}</b><small>{arole}</small></span>
                              </button>
                              <div className="stage-marker-actbtns">
                                <button type="button" onClick={() => { setOpenMarkerId(""); talk(aname, m.draft); }}>交谈</button>
                                {onInteract && <button type="button" onClick={() => { setOpenMarkerId(""); onInteract(aname); }}>交互</button>}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    <div className="stage-marker-foot">
                      <button type="button" className="is-main" disabled={busy} onClick={() => { setOpenMarkerId(""); onTriggerMarker?.(m); }}>触发见闻</button>
                      <button type="button" disabled={busy} onClick={() => { setOpenMarkerId(""); talk(m.actors[0] || "", m.draft); }}>带进自由推演</button>
                      <button type="button" onClick={() => { setOpenMarkerId(""); onDismissMarker?.(m.id); }}>忽略</button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {still&&site&&<TownStillLife code={site.code} open={examine}/>}
      <div className="stage-actors" key={page} data-count={shown.length} data-still={still} data-rail={railOpen && cast.length > 0 ? "open" : "closed"}>
        {shown.map((p,i)=><button key={p.name} className="stage-seat" data-rank={p.rank} style={{left:xs[i]+"%",scale:"none"}}
          aria-label={p.name+" · "+ageMark(p.age)+" · "+p.role} aria-pressed={p===person}
          onClick={()=>choose(person===p?"":p.name)} disabled={busy}>
          <span title={"查看"+p.name+"的角色卡"} onClick={e=>{e.stopPropagation();if(!busy)requestCharacterCard(p.name,p.sheet)}}><Portrait who={p}/></span><b>{p.name}</b><small>{ageMark(p.age)} · {p.sleeping?"已睡":p.role}</small>
        </button>)}
      </div>
      {pages>1&&<button className="stage-page" onClick={()=>{choose("");move((page+1)%pages)}}>在场 {cast.length} 人 · {page+1}/{pages} ›</button>}
      {!residential && (
        <SceneCastRail
          cast={railCast}
          selected={name}
          onSelect={(n)=>choose(n)}
          onTalk={(n)=>talk(n)}
          onInteract={(n)=>onInteract ? onInteract(n) : talk(n)}
          onCompliantAction={(n,a)=>talk(n, a.id==="pass_note" ? `我递了张便笺给${n}` : `我向${n}${a.label}`)}
          onInterrupt={(n)=>talk(n, `我打断正在差事中的${n}`)}
          onOpenChange={setRailOpen}
          busy={busy}
          defaultOpen={false}
          label="在场"
        />
      )}
    </div>
    <section className="stage-desk" aria-label="现场交互">
      <nav aria-label="场内切换">
        {(["现场",...(doors.length?["去处"]:[]),"见闻簿",...(site?.links.length?["顺路"]:[]),"往来","行囊","行程"] as Slot[]).map(s=>
          <button key={s} aria-pressed={s===tab} onClick={()=>switchTo(s===tab?"现场":s)}>{s}{s==="见闻簿" && <span className="stage-count">{v.night.clues.length}</span>}{s==="顺路"?" "+site?.links.length:""}</button>)}
        {onOpenChat&&<button type="button" data-testid="town-chat-btn" disabled={busy} onClick={()=>onOpenChat(person?.name)}>传音</button>}
        <button disabled={busy} data-testid="town-play" onClick={()=>talk("")}>自由推演</button>
      </nav>
      <div className="stage-paper">
        {person?<button className="stage-closeup" onClick={open} title="查看角色卡"><Portrait key={person.name} who={person}/><b>{person.name} · {ageMark(person.age)}</b></button>:
          me&&<button className="stage-self" onClick={()=>requestCharacterCard(me.name)} title="查看我的角色卡"><Portrait who={{name:me.name,src:me.avatarUrl}}/><span>{me.name} · {ageMark(me.age)}</span></button>}
        <div className="stage-line">
          <div><b>{person?person.role:object?site?.title:title}</b></div>
          <p role={error?"alert":"status"} data-error={!!error}>{error||notice||v.last||summary}</p>
          {summary&&(notice||v.last||error)&&<small>{summary}</small>}
        </div>
        {person&&<div className="stage-person">
          {!person.sleeping&&<button disabled={busy} onClick={()=>talk(person.name)}>交谈</button>}
          <button disabled={busy} onClick={()=>onInteract ? onInteract(person.name) : talk(person.name)}>交互</button>
          <button onClick={()=>choose("")}>返回</button></div>}
      </div>
      <div key={tab+String(object)} className="stage-tray" data-tab={tab} tabIndex={tab==="见闻簿"?0:undefined}>
        {tab==="见闻簿"?<TownJournal clues={v.night.clues}/>:tab==="去处"?routes:tab==="往来"?company:tab==="顺路"?links:tab==="行囊"?kit:tab==="行程"?journey:
          <>{object&&site&&<form className="stage-clue" onSubmit={e=>{e.preventDefault();if(!busy&&text.trim())submit(text.trim())}}>
              <input autoFocus aria-label="现场自由推演" value={text} disabled={busy} onChange={e=>{edit(e.target.value);saveDraft(e.target.value)}}/>
              <button type="submit" disabled={busy||!text.trim()}>发送推演</button>
              <button type="button" onClick={()=>inspect(false)}>收起</button>
            </form>}{actions}</>}
      </div>
    </section>
  </div>;
}


