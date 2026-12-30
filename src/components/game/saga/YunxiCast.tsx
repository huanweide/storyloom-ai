"use client";
import {createContext,useContext,useEffect,useState,type ReactNode} from "react";
import {suiteColors} from "@/core/game/yunxi-palette";
import {LEDGER_EVENT} from "@/core/game/ledger-bus";
import {castFor,type Sex3D,type Sheet3D} from "@/core/game/yunxi";

type Roster={sheets:Record<string,Sheet3D>;player:string};
type Scope=Roster & {key:string;request?:()=>void};
const empty:Roster={sheets:{},player:""};
const CastContext=createContext<Scope>({...empty,key:""});

// 同一游戏存档首次打开三维宿主才取角色名录。切档即销毁旧索引。
export function YunxiCast({sagaId,sessionId,children}:{sagaId:string;sessionId:string|null;children:ReactNode}){
  const [needed,request]=useState(false);
  const [roster,update]=useState<Roster>(empty);
  const [,revision]=useState(0);
  useEffect(()=>{
    const refresh=()=>revision(value=>value+1);
    window.addEventListener("yunxi-hair",refresh);
    return ()=>window.removeEventListener("yunxi-hair",refresh);
  },[]);
  useEffect(()=>{
    if(!needed)return;
    let controller:AbortController|undefined;
    function load(){
      controller?.abort();
      const {signal}=controller=new AbortController();
      const query=sessionId?"?sessionId="+encodeURIComponent(sessionId):"";
      fetch("/api/game/saga/"+encodeURIComponent(sagaId)+"/characters"+query,{signal,cache:"no-store"})
        .then(res=>res.ok?res.json():null)
        .then(data=>{
          if(!signal.aborted&&data?.ok&&data.sheets)update({sheets:data.sheets,player:data.playAsName||""});
        }).catch(()=>{if(!signal.aborted)update(empty)});
    }
    load();
    window.addEventListener(LEDGER_EVENT,load);
    return ()=>{controller?.abort();window.removeEventListener(LEDGER_EVENT,load)};
  },[needed,sagaId,sessionId]);
  return <CastContext.Provider value={{...roster,key:JSON.stringify([sagaId,sessionId]),request:needed?undefined:()=>request(true)}}>{children}</CastContext.Provider>;
}
export function useRoster3D(){
  const scope=useContext(CastContext);
  const request=scope.request;
  useEffect(()=>{request?.()},[request]);
  return scope;
}
export function tintedCast(key:string,name:string,gender:Sex3D,sheet?:Sheet3D){
  const cast=castFor(name,gender,sheet);
  const tintKey="yunxi:hair:"+JSON.stringify([key,cast.id,gender]);
  const suiteKey='yunxi:suite:'+JSON.stringify([key,cast.id,gender]);
  let tint='',suite='';
  if(key&&typeof window!=="undefined"){
    try{tint=localStorage.getItem(tintKey)??"";suite=localStorage.getItem(suiteKey)??""}catch{}
  }
  if(!/^#[0-9a-f]{6}$/i.test(tint))tint="";
  const hair=tint||cast.hair;
  const dyes=suiteColors(suite);
  return {...cast,tint,tintKey,hair,suite,suiteKey,dyes,look:{...cast.look,...dyes,hairColor:hair}};
}
export function useCast3D(name:string|undefined,gender:Sex3D,sheet?:Sheet3D){
  const {sheets,key}=useRoster3D();
  if(!name)return;
  return tintedCast(key,name,gender,sheet??sheets[name]);
}
