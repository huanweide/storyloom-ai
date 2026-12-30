import { classifyAttireVisibility } from "./attire-tags";
import { allowedClose } from "./rain-salon";
import { resolveRoomSkin } from "./room-skin-kit";
import { sceneCue } from "./scene-cue";
import { observedIdentity, witnessView } from "./night-identity";
import type { SleepSceneView } from "./sleep-scene";
import type { visitView } from "./town-visit";

type Row = Record<string, any>;
type RoomKind = "talk"|"chat"|"inspect"|"wake"|"kiss"|"hug"|"withdraw";
type Choice = "kiss"|"hug"|"none";
export type RoomReply = { line:string; invitation:Choice };
type Exchange = {
  id:string; roomKey:string; target:string; speaker:string;
  words:string; response:string; kind:RoomKind; invitation:Choice;
};
const kinds = new Set<string>(["talk","chat","inspect","wake","kiss","hug","withdraw"]);
const clean = (s:unknown, len=280) => typeof s==="string" ? s.trim().slice(0,len) : "";
const invitation = (s:unknown):Choice => s==="kiss"||s==="hug" ? s : "none";

export function readRoomHistory(raw: unknown):Exchange[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(-40).flatMap(row => {
    if(!row || !kinds.has(row.kind) || !clean(row.target) || !clean(row.id) || !clean(row.roomKey)) return [];
    return [{id:clean(row.id,80),roomKey:clean(row.roomKey),target:clean(row.target,80),
      speaker:clean(row.speaker,80),words:clean(row.words),response:clean(row.response,400),
      kind:row.kind,invitation:invitation(row.invitation)}];
  });
}
export function roomState(history:Exchange[],roomKey:string,me:string,masked:boolean,scene:SleepSceneView,
  names:string[],sheets:Row,sleeping:string[],sedated:string[]) {
  const actor=observedIdentity(me,masked);
  const onStage=scene.active && scene.mode==="room_bed";
  const present=onStage ? scene.actors.map(p=>p.name).filter(n=>names.includes(n)) : names;
  const local=onStage ? history.filter(m=>m.roomKey===roomKey&&present.includes(m.target)&&m.speaker===actor) : [];
  const last=local.at(-1);
  const dialogue=local.slice(-12).flatMap(m=>[
    ...(m.words?[{target:m.target,speaker:m.speaker,line:m.words}]:[]),
    ...(m.response?[{target:m.target,speaker:m.target,line:m.response}]:[]),
  ]);
  const access = (name:string) => {
    const card=sheets[name]??{};
    const player=sheets[me];
    const able=(p:Row)=>!!p && !p.dead && p.alive!==false && !p.fainted && !p.unconscious && !p.bound
      && !p.relationState?.imprisoned && !p.relationState?.dead && !p.relationState?.bound && !p.sedated;
    const ready=onStage && !sleeping.includes(name)&&!sedated.includes(name)&&!sedated.includes(me)
      && able(player) && able(card) && allowedClose(player,card);
    const prior=local.filter(m=>m.target===name).at(-1);
    const choice=ready&&!masked&&prior?.kind==="chat"?prior.invitation:"none";
    const visibleClothes=onStage?classifyAttireVisibility(card.attire).visible
      .filter(x=>!["underwear","intimate","里衣","内裤"].includes(x.slot))
      .map(({slot,name})=>({slot,name})):[];
    return {visibleClothes,canKiss:choice==="kiss",canHug:choice==="hug"};
  };
  return {present,access,dialogue,lastCue:last?{target:last.target,kind:last.kind,id:last.id}:undefined};
}

type View = ReturnType<typeof visitView>;
export function checkRoomInput(view: View, body:Row) {
  const {crime,v,sleepScene,entry}=view;
  if (!sleepScene.active || sleepScene.mode!=="room_bed" || entry.outside || v.night.scene) throw Error("请先进入房间。");
  if(body.roomKey!==crime.roomKey) throw Error("房间已经变了。");
  if(typeof body.requestId!=="string"||!/^[-\w]{5,80}$/.test(body.requestId)) throw Error("请重新选择行动。");
  if(v.roomHistory.some(m=>m.id===body.requestId))throw Error("这一步已处理，请勿重复。");
  const actor=crime.targets.find(p=>p.name===body.target);
  if(!actor || !sleepScene.actors.some(p=>p.name===actor.name))throw Error("此人已不在房间。");
  if(!kinds.has(body.kind))throw Error("没有这项行动。");
  const words=body.kind==="chat"?clean(body.text):"";
  if(body.kind==="chat" && !words)throw Error("还未开口。");
  const cue=words?sceneCue(words):null;
  const kind:RoomKind=cue&&kinds.has(cue)?cue as RoomKind:body.kind;
  if(kind==="withdraw"&&!(entry.infiltrated || (entry.privateDoor&&!entry.mine&&!entry.paid)))throw Error("请从原路离开。");
  if(kind==="kiss"&&!actor.canKiss||kind==="hug"&&!actor.canHug)throw Error("需双方清醒且明确应允。");
  if(actor.sedated&&!["inspect","withdraw"].includes(kind))throw Error("对方还未清醒。");
  if(kind==="wake"&&!actor.sleeping)throw Error("对方已经醒了。");
  if(kind==="chat" && actor.sleeping)throw Error("对方仍在睡，先轻声唤醒。");
  return {actor,words,kind};
}

export function roomStep(view:View,body:Row,me:string,reply?:RoomReply) {
  const {actor,words,kind}=checkRoomInput(view,body);
  const {v,crime,sleepScene}=view;
  const target=actor.name;
  let line="";
  const speaker=observedIdentity(me,crime.masked);
  switch(kind) {
    case "withdraw":
      v.night.access="outside"; v.night.scene=null; v.zone="";
      if(["workshop","arena","brothel","erotic-shop","manor"].includes(v.venue))v.room="";
      line="已退到门外。";break;
    case "wake":
      v.awake=[...new Set([...v.awake,target])].slice(-12);
      line=target+"睁开眼睛，循声望来。";break;
    case "talk": line=actor.sleeping?target+"还在睡。":target+"看了过来。";break;
    case "kiss": line=target+"回应了这个吻。";break;
    case "hug": line=target+"回抱了你。";break;
    case "chat": line=clean(reply?.line,400)||target+"听完，一时没接话。";break;
    case "inspect": {
      const prop=resolveRoomSkin(sleepScene.skinId).propSet.id;
      const layer=actor.visibleClothes.find(x=>x.slot===body.slot);
      if(body.slot && !layer)throw Error("此处没有这件衣物。");
      if(layer){line=target+"身上的"+layer.name+"。";break;}
      if(body.part==="chest"&&prop!=="inn_chest")throw Error("这里没有木箱。");
      if(body.part==="table"&&prop!=="tea_table"&&prop!=="manor_vanity")throw Error("这里没有茶几。");
      const parts=new Map([["bed","床榻"],["chest","行李木箱"],["table",prop==="manor_vanity"?"梳妆台":"茶几与茶盏"]]);
      const regions=new Map([["head","面容"],["hand","手边"],["foot","脚边"],["torso","身前"],["clothes","衣着"],["person","模样"]]);
      line=parts.has(body.part)?view.place+" · "+parts.get(body.part):
        target+" · "+(regions.get(body.part)??"模样")+"，"+(actor.sleeping?"呼吸平稳。":"目光清明。");break;
    }
  }
  const heard=witnessView(me,crime.masked).line(words,"来客提起了一个名字。");
  const entry:Exchange={id:body.requestId,roomKey:crime.roomKey,target,speaker,words:heard,kind,response:line,
    invitation:kind==="chat"&&!crime.masked?invitation(reply?.invitation):"none"};
  v.roomHistory=[...v.roomHistory,entry].slice(-40);
  return line;
}
