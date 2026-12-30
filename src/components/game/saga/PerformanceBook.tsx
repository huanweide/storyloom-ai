"use client";
import {useRef,useState} from "react";
import {ACTION_SLOTS,type ActionSlotKey} from "@/core/game/action-model-registry";
import {ActionStage3D} from "./ActionStage3D";
import css from "./PerformanceBook.module.css";

export function PerformanceBook({onOpen,gender}:{gender?:"female"|"male";onOpen:(open:boolean)=>void}){
 const ref=useRef<HTMLDialogElement>(null);
 const [open,show]=useState(false);
 const [slot,select]=useState<ActionSlotKey>("brothel_dance");
 return <>
  <button type="button" className="ih-detail-btn" onClick={()=>{ref.current?.showModal();show(true);onOpen(true)}}>动作册</button>
  <dialog ref={ref} className={css.book} aria-label="云汐动作册" onClose={()=>{show(false);onOpen(false)}}>
   <header><b>云汐 · 动作册</b><button type="button" onClick={()=>ref.current?.close()}>返回</button></header>
   {open&&<div className={css.body}>
    <div className={css.screen}><ActionStage3D soloGender={gender} actionSlot={slot} stageHeight={Math.min(560,Math.floor(window.innerHeight*.57))} showSkinPicker/></div>
    <nav aria-label="选动作">{ACTION_SLOTS.map(entry=><button key={entry.slot} type="button" aria-pressed={slot===entry.slot}
      data-performance={entry.slot} onClick={()=>select(entry.slot)}>{entry.brothelName}<small>{entry.label}</small></button>)}</nav>
   </div>}
  </dialog>
 </>
}
