"use client";

import { useEffect, useRef, useState } from "react";
import { ROOM_SKIN_PRESETS, type RoomSkinPresetId } from "@/core/game/room-skin-kit";
import css from "./MirrorScene.module.css";
import {useRoster3D,tintedCast} from "./YunxiCast";
import type {Sheet3D} from "@/core/game/yunxi";
import {useStageExit} from "./use-stage-exit";

type Piece = { name: string; state: string };
type Player = {
  name: string;
  gender: "female" | "male";
  attire?: { worn?: { top?: Piece; shoes?: Piece } } | null;
};
export type MirrorPair = {
  first: Player;
  second: Player;
  shot?: keyof typeof shots;
};
type Props = MirrorPair & { skinId?: RoomSkinPresetId };
const shots = { mirror:8, tea:12, collar:10, salute:13, toast:14, fan:15, lantern:16, scroll:17, plum:18 };
const tops = ["海盐条纹衫","月白圆领衫","炭灰高领衫","栗色针织衫"];
const shoes = {
  female: ["黑漆便鞋","青缎绣鞋","棕色搭扣鞋","绛红小皮鞋","奶油平底鞋","灰蓝布鞋"],
  male: ["长靴","胡桃骑靴","黑革便靴","铜扣军靴","墨蓝翘头靴"],
};

export function mirrorSource({first,second,skinId,shot="mirror"}: Props, version:46|47=46, sheets:Record<string,Sheet3D>={},scope="") {
  const a=tintedCast(scope,first.name,first.gender,sheets[first.name]);
  const b=tintedCast(scope,second.name,second.gender,sheets[second.name]);
  const query = new URLSearchParams({
    embedded:"1",cast:(first.gender==="female"?"f":"m")+(second.gender==="female"?"f":"m"),
    shot:String(version===46 && shots[shot]>12 ? shots.mirror : shots[shot]),room:String(Math.max(1,ROOM_SKIN_PRESETS.findIndex(s=>s.id===skinId)+1)),
    a:String(a.index),b:String(b.index),aH:a.hair.slice(1),bH:b.hair.slice(1),
  });
  const add = (key:string, piece: Piece|undefined, allowed:string[])=>{
    if (piece?.state !== "worn") return;
    const index=allowed.indexOf(piece.name);
    if(index>=0) query.set(key,String(index));
  };
  for (const [key,p] of [["a",first],["b",second]] as const) {
    if(p.gender==="female") add(key+"T",p.attire?.worn?.top,tops);
    add(key+"S",p.attire?.worn?.shoes,shoes[p.gender]);
  }
  return "/dolls/actions/mirror-v"+version+".html?"+query;
}

export function MirrorScene(props: Props) {
  // 切人、换房或换装后卸载旧舞台，连同 WebGL 上下文一起释放。
  const {sheets,key}=useRoster3D();
  const src=mirrorSource(props,47,sheets,key), legacy=mirrorSource(props,46,sheets,key);
  return <MirrorDialog key={JSON.stringify([props.first.name,props.second.name,src])}
    src={src} legacy={legacy} title={props.first.name+" · "+props.second.name}/>;
}
function MirrorDialog({src,legacy,title}:{src:string;legacy:string;title:string}) {
  const [active,setActive]=useState(src);
  const button=useRef<HTMLButtonElement>(null);
  const dialog=useRef<HTMLDialogElement>(null);
  const frame=useRef<HTMLIFrameElement>(null);
  const [state,setState]=useState<"closed"|"loading"|"checking"|"fallback"|"ready"|"error">("closed");
  const show=state==="ready"||state==="loading";
  const opened=state!=="closed";
  const {ready,close,leaving,finishing}=useStageExit(frame,"mirror-v47",()=>{
    dialog.current?.close();
    setState("closed");
    button.current?.focus();
  });
  useEffect(()=>{
    if(!opened)return;
    const receive=(event:MessageEvent)=>{
      if(!dialog.current?.open || !frame.current || event.source!==frame.current.contentWindow || event.origin!=="null")return;
      if(finishing(event.data))return;
      if(event.data==="mirror-v46:close")close();
      if(event.data==="mirror-v46:ready"){
        ready.current=frame.current.getAttribute("src")===src;
        setState(prev=>prev==="loading"?"ready":prev);
      }
    };
    window.addEventListener("message",receive);
    return ()=>window.removeEventListener("message",receive);
  },[opened]);
  useEffect(()=>{
    if(state!=="checking" && state!=="fallback")return;
    // 先核实资源。新包缺失就尝试旧镜室，两个版本都缺失时保留返回按钮。
    let disposed=false;
    const controller = new AbortController();
    const timeout = window.setTimeout(()=>controller.abort(),8000);
    async function choose(){
      for(const url of state==="fallback"?[legacy]:[src,legacy]){
        if(disposed || controller.signal.aborted)break;
        try{
          const r=await fetch(url,{method:"HEAD",signal:controller.signal,cache:"no-store",redirect:"error"});
          if(!disposed && dialog.current?.open && !controller.signal.aborted && r.ok && r.headers.get("content-type")?.split(";",1)[0].trim().toLowerCase()==="text/html"){
            setActive(url);
            setState("loading");
            return;
          }
        }catch{ /* 继续检查旧镜室 */ }
      }
      throw Error("镜室资源不可用");
    }
    choose()
      .catch(()=>{if(!disposed && dialog.current?.open)setState(prev=>prev===state?"error":prev)})
      .finally(()=>window.clearTimeout(timeout));
    return ()=>{disposed=true;controller.abort();window.clearTimeout(timeout)};
  },[state,src,legacy]);
  // 能拿到 HTML 也可能没有可用的首帧。先卸载坏帧，独立预检旧镜室，最多切换一次。
  useEffect(()=>{
    if(state!=="loading")return;
    const el=frame.current;
    function fail(){
      if(!dialog.current?.open || frame.current!==el)return;
      setState(prev=>prev==="loading"?(active===src?"fallback":"error"):prev);
    }
    const timeout=window.setTimeout(fail,60000);
    el?.addEventListener("error",fail);
    return ()=>{
      window.clearTimeout(timeout);
      el?.removeEventListener("error",fail);
    };
  },[state,active,src]);
  return <>
    <button ref={button} type="button" className={css.open} data-testid="mirror-open" aria-haspopup="dialog"
      onClick={()=>{ready.current=false;dialog.current?.showModal();setState("checking")}}>镜室 · 双人夜话</button>
    <dialog ref={dialog} className={css.screen} aria-label="镜室 · 双人夜话" onCancel={e=>{e.preventDefault();close()}}
      onKeyDown={e=>{if(e.key==="Escape")e.stopPropagation()}}>
      <div className={css.bar}>
        <span>{title}</span><small>{show && active===legacy?"旧版镜室":"全衣演出"} · 试衣仅此场有效</small>
        <button type="button" data-testid="mirror-close" onClick={close}>{leaving?"正在返回…":"返回原视窗　×"}</button>
      </div>
      {show && <iframe key={active} title="镜室 · 双人演出" sandbox="allow-scripts allow-downloads" referrerPolicy="no-referrer"
        ref={frame} src={active}/>}
      {state==="fallback" && <p role="alert">新版镜室未能启动，正在切换至备用镜室…</p>}
      {(state==="checking" || state==="loading") && <p role="status">正在布置镜室，请稍候…</p>}
      {state==="error" && <p role="alert">镜室未能启动。请返回原视窗，原人偶和存档均保留。</p>}
    </dialog>
  </>;
}
