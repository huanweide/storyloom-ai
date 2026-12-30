"use client";

import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { requestCharacterCard } from "@/core/game/character-card-bus";
import type { SleepSceneView } from "@/core/game/sleep-scene";
import { SleepRoomStage } from "./SleepRoomStage";
import { canVisitAtNight, guestActions, roomScene, roomTarget, type RoomAct,
  type RoomKind, type RoomPick, type RoomView } from "./room-actions";
import "./RoomActions.css";
import { ActionIcon } from "./ActionIcon";

type Props = {
  x:RoomView;
  act:RoomAct;
  busy:boolean;
  error:string;
  notice:string;
  onInteract?:(name:string)=>void;
  onOpenChat?:(name:string)=>void;
  onStory?:(name:string)=>void;
  onService?:()=>void;
  onSelect?:(name:string)=>void;
  more?:ReactNode;
};
type Request = {op:string; payload:Record<string,unknown> & {target:string}};
export type RoomStageProps = ComponentProps<typeof SleepRoomStage>;

export function RoomActions(props:Props) {
  const {x}=props;
  const scene=roomScene(x);
  if(!scene) return null;
  return <OccupiedRoom {...props} scene={scene} key={[x.v.venue,x.v.room,x.v.zone,x.crime.roomKey].join("/")}/>;
}

function OccupiedRoom({x,act,scene,busy,error,notice,onInteract,onOpenChat,onStory,onService,onSelect,more}:Props & {scene:SleepSceneView}) {
  const {crime,entry}=x;
  const {roomKey}=crime;
  const [chosen,choose]=useState("");
  const [drafts,write]=useState<Record<string,string>>({});
  const [mark,showMark]=useState(false);
  const [alias,sign]=useState("");
  const [message,note]=useState("");
  const [pending,setPending]=useState(false);
  const [failed,retry]=useState<Request|null>(null);
  const [recipient,reportTo]=useState("");
  const lock=useRef(false);
  const initialCue=useRef(crime.lastCue?.id);
  const scroll=useRef<HTMLDivElement>(null);
  const actor=scene.actors.find(a=>a.name===chosen) || scene.actors[0];
  const {name}=actor;
  const target=roomTarget(x,name);
  const asleep=actor.sleepDepth==="sedated" || target?.sedated;
  const awake=actor.awake && !asleep && !target?.sleeping;
  const guest=canVisitAtNight(x);
  const locked=busy || pending;
  const unavailable=locked || !target || !roomKey;
  const history=crime.dialogue?.filter(d=>d.target===name) || [];
  const draft=drafts[name] || "";
  const feedback=!recipient || recipient===name;
  const cue=crime.lastCue;
  const showCue=cue && cue.id!==initialCue.current && cue.target===name && !failed &&
    ["wake","talk","hug","kiss"].includes(cue.kind);
  const clothes=target?.visibleClothes ?? [];
  useEffect(()=>{
    if(scroll.current)scroll.current.scrollTop=scroll.current.scrollHeight;
  },[name,history.at(-1)?.line]);

  function select(next:string) {
    if(locked || !scene.actors.some(a=>a.name===next)) return;
    if(name!==next) {
      initialCue.current=cue?.id;
      choose(next);
      onSelect?.(next);
      showMark(false);
      sign(""); note("");
      retry(null);
    }
  }
  function card(who:string) {
    const a=scene.actors.find(p=>p.name===who);
    if(!a || locked) return;
    select(who);
    const resident=x.residents?.find(r=>r.name===who);
    requestCharacterCard(who,{...resident,name:who,age:a.age,role:a.role,portrait:a.avatar || resident?.portrait,profile:resident?.bio});
  }
  async function send(req:Request) {
    const who=req.payload.target;
    if(locked || lock.current || !roomKey || !roomTarget(x,who)) return;
    lock.current=true;
    setPending(true);
    retry(null);
    reportTo(who);
    try {
      const ok=await act(req.op,req.payload);
      if(!ok) { retry(req); return; }
      if(req.payload.kind==="chat") write(prev=>({...prev,[who]:""}));
      if(req.op==="nightMark") { showMark(false); note(""); }
    } catch {
      retry(req);
    } finally {
      lock.current=false;
      setPending(false);
    }
  }
  function room(kind:RoomKind,extra:Record<string,unknown>={},who=name) {
    void send({op:"roomAction",payload:{...extra,target:who,roomKey,kind,requestId:crypto.randomUUID()}});
  }
  function visit(op:string,extra:Record<string,unknown>={}) {
    void send({op,payload:{...extra,target:name,roomKey}});
  }
  function pick({name:who,part,slot}:RoomPick) {
    const object=["bed","chest","table"].includes(part);
    const picked=object ? name : who;
    if(locked || !scene.actors.some(a=>a.name===picked)) return;
    if(!object) select(picked);
    if(part==="person") return;
    if(part==="clothes") {
      const visible=roomTarget(x,picked)?.visibleClothes;
      const garment=slot ? visible?.find(g=>g.slot===slot) : visible?.[0];
      if(!garment) return;
      room("inspect",{part,slot:garment.slot},picked);
    } else room("inspect",{part},picked);
  }

  return <section className="room-play" aria-label="寝房" aria-busy={locked}>
    <div className="room-play-scene">
      <SleepRoomStage scene={scene} busy={locked} activeName={name} onSelectActor={select} showSkinSwitcher={false}
        onScenePick={pick} onInspectActor={card} lastCue={showCue ? cue : undefined}/>
    </div>
    <aside className="room-play-desk">
      <div className="room-play-heading">
        <strong>{scene.roomTitle || x.place}</strong>
        {onService && <button type="button" onClick={onService} disabled={locked}>{x.v.venue==="inn"?"客栈":"楼中"}</button>}
        {guest && <button type="button" data-night="withdraw" disabled={unavailable} onClick={()=>room("withdraw")}><ActionIcon name="leave"/><span>退出</span></button>}
      </div>
      <div className="room-play-actors" aria-label="在场">
        {scene.actors.map(a=><button type="button" key={a.name} aria-pressed={name===a.name} disabled={locked}
          onClick={()=>select(a.name)}>{a.name}</button>)}
        <small>{asleep?"沉睡":awake?"清醒":actor.sleepDepth==="deep"?"熟睡":"浅眠"}</small>
      </div>
      <div ref={scroll} className="room-play-pages">
        <div className="room-play-tools">
          <button type="button" disabled={locked} onClick={()=>card(name)}>角色卡</button>
          {onInteract && <button type="button" disabled={locked} onClick={()=>onInteract(name)}>交互</button>}
          {onOpenChat && <button type="button" disabled={locked} onClick={()=>onOpenChat(name)}>传音</button>}
          {onStory && <button type="button" disabled={locked} onClick={()=>onStory(name)}>推演</button>}
        </div>
        <fieldset className="room-play-tools" disabled={unavailable}>
          <button type="button" onClick={()=>room("inspect",{part:"person"})}><ActionIcon name="inspect"/><span>端详</span></button>
          {awake ? <button type="button" onClick={()=>room("talk")}><ActionIcon name="talk"/><span>交谈</span></button> :
            !asleep && <button type="button" onClick={()=>room("wake")}><ActionIcon name="wake"/><span>唤醒</span></button>}
          {awake && target?.adult && target.canHug && <button type="button" onClick={()=>room("hug")}>拥抱</button>}
          {awake && target?.adult && target.canKiss && <button type="button" onClick={()=>room("kiss")}>亲吻</button>}
          {clothes.map(g=><button type="button" className="room-garment" key={g.slot}
            onClick={()=>pick({name,part:"clothes",slot:g.slot})}>{g.name}</button>)}
        </fieldset>
        <fieldset className="room-play-tools" disabled={unavailable}>
          {guest && <>
            <button type="button" data-night="nightSteal" onClick={()=>visit("nightSteal")}>摸索</button>
            <button type="button" data-night="nightSedate" disabled={!crime.hasSedative || !!asleep}
              onClick={()=>visit("nightSedate")}>迷香</button>
            <button type="button" data-night="nightRummage" onClick={()=>visit("nightRummage")}>翻查</button>
            <button type="button" data-night="nightMarkToggle" aria-expanded={mark}
              onClick={()=>showMark(!mark)}>留字</button>
          </>}
          {(crime.hasMask || crime.masked) && <button type="button" data-night="nightMask"
            onClick={()=>visit("nightMask",{masked:!crime.masked})}>{crime.masked?"摘面":"蒙面"}</button>}
          {guestActions(x,name).map(a=><button key={a.op} type="button" data-inn={a.op}
            onClick={()=>visit(a.op)}>{a.label}</button>)}
          {x.choices.filter(c=>c.target===name).map(c=><button key={c.id} type="button" data-op={c.id}
            onClick={()=>visit(c.id)}>{c.label}</button>)}
        </fieldset>
        {mark && guest && <form className="room-play-note" onSubmit={e=>{
          e.preventDefault();
          visit("nightMark",{alias:alias.trim() || "无名氏",message:message.trim()});
        }}>
          <input aria-label="署名" placeholder="署名" disabled={unavailable} maxLength={20} value={alias} onChange={e=>sign(e.target.value)}/>
          <input aria-label="留字内容" placeholder="留字" disabled={unavailable} maxLength={80} value={message} onChange={e=>note(e.target.value)}/>
          <button type="submit" data-night="nightMark" disabled={unavailable}>落笔</button>
        </form>}
        {more}
        {!!history.length && <div className="room-play-log" aria-label="对话">
          {history.slice(-6).map((d,i)=><p key={i}><b>{d.speaker}</b><span>{d.line}</span></p>)}
        </div>}
      </div>
      <div className="room-play-receipt" aria-live="polite">
        {!roomKey || !target ? <span role="alert">未能认清此人。</span> :
          feedback && (failed || error) ? <div role="alert">{error || "未能送达。"}
            {failed && <button type="button" disabled={locked} onClick={()=>void send(failed)}>重试</button>}</div> :
          feedback && notice && notice!==history.at(-1)?.line ? <span role="status">{notice}</span> : null}
      </div>
      <form className="room-play-chat" onSubmit={e=>{
        e.preventDefault();
        if(!unavailable && draft.trim()) room("chat",{text:draft.trim()});
      }}>
        <input aria-label={"对"+name+"说"} autoComplete="off" value={draft} disabled={unavailable}
          placeholder={"对"+name+"说…"} maxLength={280}
          onChange={e=>{write({...drafts,[name]:e.target.value});retry(null)}}/>
        <button type="submit" disabled={unavailable || !draft.trim()}>送出</button>
      </form>
    </aside>
  </section>;
}
