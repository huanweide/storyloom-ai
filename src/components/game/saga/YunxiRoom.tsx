"use client";
import {notifyLedgerChanged} from '@/core/game/ledger-bus';
import {useEffect,useRef,useState} from "react";
import {bedActor,canRehearse,roomWitness,sexOf,type Sheet3D} from "@/core/game/yunxi";
import type {SleepActorSlot} from "@/core/game/sleep-scene";
import {useRoster3D,tintedCast} from "./YunxiCast";
import {Doll3D} from "./Doll3D";
import css from "./YunxiRoom.module.css";

export function CastPortrait({name,sheet}:{name:string;sheet:Sheet3D}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [shown,show]=useState(false);
  const [preview,setPreview]=useState<"female"|"male">("female");
  const gender=sexOf(sheet)??preview;
  const attire=canRehearse(sheet)&&sheet.attire?.worn?sheet.attire:
    {worn:{top:{name:"月白衫"},bottom:{name:"长裤"},shoes:{name:"布鞋"}}};
  return <>
    <button type="button" className={css.open} onClick={()=>{show(true);dialog.current?.showModal()}}>三维</button>
    <dialog className={css.portrait} aria-label={name+" · 三维"} ref={dialog} onClose={()=>show(false)}>
      <header><b>{name}</b>{!sexOf(sheet)&&<button type="button" onClick={()=>setPreview(preview==="female"?"male":"female")}>切换身形</button>}<button type="button" onClick={()=>dialog.current?.close()}>返回</button></header>
      {shown&&<div className={css.model}><Doll3D actorName={name} actorSheet={sheet} gender={gender}
        pose="stand" side="front" attire={attire} showcase={false} hideControls allowTouch={false}/></div>}
    </dialog>
  </>;
}

type Door={present:string[];actor:SleepActorSlot;room:string;skin:string;disabled?:boolean};
export function BedDoor({actor,present,room,skin,disabled}:Door){
  const {key,player,sheets}=useRoster3D();
  const person=sheets[actor.name],self=sheets[player];
  const witness=roomWitness(actor.name,present,sheets);
  const dialog=useRef<HTMLDialogElement>(null);
  const frame=useRef<HTMLIFrameElement>(null);
  const [started,start]=useState(false);
  const [error,fail]=useState(false);
  async function closeRoom(){
    const win=frame.current?.contentWindow as (Window & {singleBed49?:{flush:()=>void;flushWorld?:()=>Promise<void>}})|null;
    win?.singleBed49?.flush();
    await win?.singleBed49?.flushWorld?.();
    dialog.current?.close();
    if(win?.singleBed49)notifyLedgerChanged('bedroom',actor.name);
  }
  const eligible=!!key&&actor.pose==="bed_sleep"&&actor.sleepDepth!=="sedated"&&
    actor.name!==player&&canRehearse(self)&&canRehearse(person)&&Number(actor.age??person?.age)>=18;
  useEffect(()=>{
    if(!started||!eligible)return;
    const timer=setTimeout(()=>fail(true),80000);
    function receive(e:MessageEvent){
      const view=frame.current?.contentWindow;
      if(!view||e.source!==view||e.origin!==location.origin)return;
      if(e.data==="yunxi:request"){
        const participant=bedActor(actor.name,actor.gender,person);
        participant.look=tintedCast(key,actor.name,actor.gender,person).look;
        view.postMessage({type:"yunxi:open",key,room,skin,witness,actor:participant},location.origin);
      }
      if(e.data==="yunxi:ready")clearTimeout(timer);
      if(e.data==="yunxi:error")fail(true);
      if(e.data==="yunxi:close")closeRoom();
    }
    window.addEventListener("message",receive);
    return ()=>{clearTimeout(timer);window.removeEventListener("message",receive)};
  },[started,eligible,key,room,skin,actor.name,actor.gender,person,witness?.name,witness?.partner]);
  useEffect(()=>{
    if(!eligible){start(false);fail(false)}
  },[eligible]);
  if(!eligible)return null;
  return <>
    <button type="button" className="srs-link-btn" disabled={disabled} onClick={()=>dialog.current?.showModal()}>入寝</button>
    <dialog data-yunxi-room="" ref={dialog} onCancel={e=>{e.preventDefault();closeRoom()}} className={css.bed} aria-label={actor.name+" · 寝房"} onClose={()=>{start(false);fail(false)}}>
      <header><b>{room}　·　{actor.name}</b><button type="button" onClick={closeRoom}>返回</button></header>
      {!started?<div className={css.prompt}><p>与{actor.name}自愿排演？</p>
        <button type="button" onClick={()=>start(true)}>双方同意</button></div>
       :error?<div className={css.prompt} role="alert">寝房载入失败 <button type="button" onClick={()=>{fail(false);start(false)}}>重试</button></div>
       :<iframe title="单人寝房" ref={frame} src="/dolls/yunxi/bed.html" onError={()=>fail(true)}/>}
    </dialog>
  </>;
}
