import {wearingMarketMask} from "./market-mask";
import {randomUUID} from "node:crypto";
import type {Context} from "./battle-exchange";
import type {GameItem} from "./types";
import {applyCastration,canCastrate,recordBattleCrime} from "./battle-consequences";
import {dropPossessions,lootRows,takeLoot} from "./battle-spoils";
import {findCaptive,rememberCaptive} from "./captive";
import {captiveKnownBy,rememberSource,seesCapture} from "./captive-news";
import {normalizeRelationState} from "./relation-state";
import {recordOathAction} from "./oath-consequences";
import {appendEvent} from "./world-memory";
import {bodyState} from "./body-state";
import {visitView} from "./town-visit";
import {sceneWitnesses} from "./study-catalog";

type Card = Record<string,any>;
type Action="kill"|"castrate";
function alive(s?:Card) {
  return !!s && !s.dead && s.alive!==false && s.status!=="死亡" && !s.status?.dead && !s.relationState?.dead;
}
export function captiveActions(card:Card):Action[] {
  if(!alive(card) || !card.battleCaptive?.id || !card.battleCaptive.holder)return [];
  return canCastrate(card) ? ["castrate","kill"] : ["kill"];
}

function scene(c:Context,target:string){
  const {sheets,me,ext}=c;
  const actor=sheets[me];
  const place=ext.places?.current || actor.location || actor.place || actor.currentPlace || "";
  // 被抓时的知情人不能据此成为后来处置的目击者。
  const visit=ext.townVisit?.venue && !ext.journey ? visitView(ext,me,sheets,c.items) : undefined;
  const candidates:string[]=visit ? visit.people : sceneWitnesses(sheets,[],place,me);
  const witnesses=[...new Set(candidates.filter(n=>n!==target && n!==me && seesCapture(sheets[n]) &&
    !ext.deaths?.includes(n) && !visit?.sleeping.includes(n)))];
  return {place:place||"押解途中",witnesses};
}

export function applyCaptiveAction(c:Context,id:string,mode:Action){
  const {sheets,me,ext,round}=c;
  const hit=findCaptive(sheets,c.items as GameItem[],me,id);
  if(!hit || !captiveActions(hit.card).includes(mode))throw Error("在押身份或状态已变，请重新确认。");
  const actor=sheets[me], state=bodyState(actor);
  if(!alive(actor) || state.captive || state.unconscious || !state.hands || actor.sleeping)
    throw Error("此刻无法亲自处置。");
  if(ext.battleMemory?.current && !ext.battleMemory.current.result)throw Error("请先结束交手。");
  const {name,card,item}=hit;
  const {place,witnesses}=scene(c,name);
  const masked=wearingMarketMask(ext,sheets,me,me);
  const label=masked?"蒙面刺客":me;
  const killed=mode==="kill", action=killed?"击杀":"阉割";
  const message=label+"在"+place+action+"了在押的"+name+"。";
  const loot:{name:string;quantity:number}[]=[];
  // 天道约书先行校验，普通违约与处置在同一笔事务提交。
  recordOathAction({sheets,me,name,ext,round},mode,masked?[]:witnesses);
  rememberCaptive(card,round,message);
  if(killed){
    // 使用与战后相同的掉落、拾取两步。同一事务提交，避免半途退出后凭空再领。
    const key="captive/"+randomUUID();
    c.items.splice(c.items.indexOf(item),1);
    delete card.battleCaptive;
    dropPossessions(c,name,key,place);
    const rows=lootRows(c,key);
    for(const row of rows)loot.push({name:row.name,quantity:row.quantity});
    if(rows.length)takeLoot(c,key,rows.map(r=>r.dropId),me,name);
  }else{
    applyCastration(card,message);
    delete card.battleCaptive.quote;
    if(!masked)card.battleCaptive.witnesses=[...new Set([...captiveKnownBy(card,ext.npcEvents),...witnesses])];
  }
  const testimony=!killed && !bodyState(card).unconscious ? [...witnesses,name] : witnesses;
  recordBattleCrime(c,{winner:me,loser:name,actor:label,victim:name,place,
    witnesses:testimony,homicide:killed,masked,publicPlace:false});
  const seen=[label,name,...witnesses];
  ext.npcEvents=appendEvent(ext.npcEvents,{source:"panel",kind:"deed",turnId:null,round,weight:"notable",
    who:[label,name],knownBy:seen,action,target:name,line:message,outcome:killed?"身亡":"重伤",seed:ext.npcEvents?.length||0});
  if(!killed && !masked)rememberSource(card,ext.npcEvents.at(-1));
  return {killed,message,loot,fear:normalizeRelationState(sheets[name].relationState).axes.fear};
}
