"use client";
import {useEffect} from "react";
import {DOLL_GESTURES,type DollGesture} from "./doll-expressions";

// 只在按住期间生效。切页、鼠标移出后释放、触控取消都要收回，不能改人物卡。
export function CloudActions({canLift,lift,onLift,gesture,onGesture}:{
  canLift:boolean;lift:boolean;onLift:(v:boolean)=>void;gesture:DollGesture;onGesture:(m:DollGesture)=>void
}){
  useEffect(()=>{
    if(!canLift)onLift(false);
    const end=()=>onLift(false);
    window.addEventListener("blur",end);
    document.addEventListener("visibilitychange",end);
    return ()=>{window.removeEventListener("blur",end);document.removeEventListener("visibilitychange",end)};
  },[canLift,onLift]);
  return <div style={{display:"flex",flexWrap:"wrap",gap:5,alignItems:"center"}}>
    <select aria-label="表情动作" value={gesture} className="dg-chip" onChange={e=>onGesture(e.target.value as DollGesture)}>
      {Object.entries(DOLL_GESTURES).map(([key,title])=><option key={key} value={key}>{title}</option>)}
    </select>
    {canLift&&<button type="button" data-cloud-lift className="dg-chip" aria-pressed={lift} style={{touchAction:"none",userSelect:"none"}}
      onPointerDown={e=>{if(e.button===0){e.currentTarget.setPointerCapture(e.pointerId);onLift(true)}}}
      onLostPointerCapture={()=>onLift(false)} onPointerCancel={()=>onLift(false)} onPointerUp={()=>onLift(false)}
      onContextMenu={e=>e.preventDefault()} onBlur={()=>onLift(false)}
      onKeyDown={e=>{if([" ","Enter"].includes(e.key)){e.preventDefault();onLift(true)}}}
      onKeyUp={e=>{if([" ","Enter"].includes(e.key))onLift(false)}}>
      {lift?"松开回落":"按住 · 御风掀裙"}
    </button>}
  </div>;
}
