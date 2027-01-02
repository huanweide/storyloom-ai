import {appendEvent} from "./world-memory";
import {wearingMarketMask} from "./market-mask";
import {canChat} from "./world-contacts";
import {openThread,pushOutgoing,appendNpcReply,normalizeThreads} from "./world-inbox";
import {syncChatMemoryFromThreads} from "./world-chat-memory";
import {battleKey} from "./captive-news-key";
import { bodyState } from "./body-state";
import { canStandHere } from "./boon-presence";
import { visitView } from "./town-visit";
import { parseRealm } from "./combat";
import type { Context,Exchange } from "./battle-exchange";

type Card=Record<string,any>;
export type Scene={place:string; people:string[]; source:"town"|"story"|"field"; key:string};
type World={ext:Card;me:string;sheets:Record<string,Card>;items:readonly unknown[];place?:string;present?:string[];scene?:Scene};
export const locationOf=(s:Card)=>String(s.status?.location||s.location||s.place||s.currentPlace||"").trim();
export function capable(s?:Card){
  if(!s||s.dead||s.status?.dead||s.status==="死亡"||s.alive===false||s.relationState?.dead||s.captive||s.battleCaptive||
     s.imprisoned||s.relationState?.imprisoned||s.missing||s.away||s.travelling||s.sleeping||s.status?.sleeping||
     s.trainingState?.fainted||s.status?.hp===0||!canStandHere(s,""))return false;
  return !bodyState(s).unconscious;
}
export function fieldScene(region:string,site:string,place:string,people:string[]):Scene{
  return {place,people,source:"field",key:JSON.stringify(["field",region,site,place])};
}
export function sceneOf(w:World):Scene {
  if(w.scene)return w.scene;
  const v=w.ext.townVisit;
  if(v?.venue){
    const town=visitView(w.ext,w.me,w.sheets,w.items);
    const people=town.sleepScene.active||town.watch.held?[]:town.people.filter(n=>!town.sleeping.includes(n)&&!town.v.night.sedated?.includes(n));
    return {place:town.place,source:"town",people,key:JSON.stringify([v.venue,v.room,v.zone,v.roomEntry,town.place])};
  }
  const place=String(w.ext.places?.current||w.place||locationOf(w.sheets[w.me]||{}));
  return {place,source:"story",key:"story:"+place,people:w.present||[]};
}
export function hereNow(w:World,name:string,scene=sceneOf(w)){
  const s=w.sheets[name];
  if(!scene.place||!name||name===w.me||!Object.hasOwn(w.sheets,name)||!capable(s)||w.ext.deaths?.includes(name))return false;
  if(scene.source!=="story")return scene.people.includes(name);
  const loc=locationOf(s);
  if(loc && !/^(未知|未详|行踪不明)$/.test(loc))return loc===scene.place;
  return scene.people.includes(name);
}
export function sceneCrowd(c:Context,b:Exchange){
  const s=sceneOf(c);
  if(b.place!==s.place||b.venue!=="street"||b.defense)return [];
  const used=new Set(b.fighters.map(f=>f.ref));
  return [...new Set([...s.people,...(s.source==="story"?Object.keys(c.sheets):[])])].filter(n=>{
    const card=c.sheets[n];
    return hereNow(c,n,s)&&!b.leftScene?.includes(identity(c,n))&&!wearingMarketMask(c.ext,c.sheets,c.me,n)&&!card.injured&&!card.blind&&!used.has(identity(c,n));
  });
}
export const identity=(c:Context,name:string)=>battleKey(c.sagaId,c.me,name);
export function crowdChance(c:Context,b:Exchange,n:string){
  const s=c.sheets[n];
  const expert=(parseRealm(s?.realm||s?.powerPanel?.realm).rank||0)>=6 || /高手|大侠|宗师|长老/.test(s?.role||"");
  const adventure=!!(b.site||c.ext.journey||/秘境|遗迹|历险|险地|洞天|试炼/.test(b.place));
  const remote=/野外|山野|荒|林|郊|山谷|山道|荒漠|密道|山路|野地/.test(b.place);
  const base=adventure?(expert ? .65:.24):remote ? .07:c.scene?.source==="town"||/集市|酒楼|客栈|街|码头|广场|青楼/.test(b.place) ? .44:.24;
  return Math.min(.92,base+(b.rounds.some(r=>r.moves.some(m=>m.damage)) ? .09:0));
}

/** 通知与回话各写一条，派遣本身不改变任何人的位置。 */
export function contactable(w:World,from:string,to:string){
  return canChat(w.ext.links,from,to).allowed && capable(w.sheets[from]) && capable(w.sheets[to]) &&
    ![from,to].some(n=>bodyState(w.sheets[n]).speech==="blocked"||w.ext.deaths?.includes(n));
}
export function dispatch(w:World&{session:string;round:number},from:string,to:string,request:string,accepted:boolean){
  if(!contactable(w,from,to))throw Error("传音未通。");
  const seed=parseInt(battleKey(w.session,from,to,request).slice(0,7),16),round=w.round;
  const sent=pushOutgoing(openThread({kind:"dm",from,with:to,topic:"请援",round,seed}),{round,from,text:request,seed});
  const answer=accepted?"我应了，遇见才动手。":"这桩事我不接。";
  const thread=appendNpcReply(sent,{round,from:to,texts:[answer],seed});
  w.ext.threads=[...normalizeThreads(w.ext.threads).filter(t=>t.id!==thread.id),thread].slice(-40);
  w.ext.chatMemory=syncChatMemoryFromThreads(w.ext.chatMemory,[thread],{round});
  for(const line of [from+"传音给"+to+"："+request,to+"回音："+answer]){
    w.ext.npcEvents=appendEvent(w.ext.npcEvents,{kind:"witness",source:"world",who:[from,to],knownBy:[from,to],line,round,weight:"notable"});
  }
  return {from,to,session:w.session,round,accepted,threadId:thread.id};
}
export function confirmed(ext:Card,order?:Card){
  if(!order?.accepted||!order.threadId)return false;
  const thread=normalizeThreads(ext.threads).find(t=>t.id===order.threadId);
  return !!thread&&thread.kind==="dm"&&thread.members?.includes(order.from)&&thread.members.includes(order.to)&&
    thread.messages[0]?.from===order.from&&thread.messages[1]?.from===order.to&&thread.messages[1].text==="我应了，遇见才动手。";
}
export function relayTreasure(w:World&{session:string;round:number}){
  for(const ev of w.ext.worldAutoEvents?.events||[]){
    if(ev.status!=="claimed"||ev.treasure?.holder!==w.me||ev.interception)continue;
    const q=ev.propagationQueue?.find((q:Card)=>q.delivered&&q.seenDay<q.dueDay&&q.dueDay<=w.ext.clock?.day&&
      q.witness!==w.me&&ev.witnesses?.includes(q.witness)&&q.faction&&w.sheets[q.witness]?.faction===q.faction&&
      capable(w.sheets[q.witness])&&bodyState(w.sheets[q.witness]).speech!=="blocked");
    if(!q||hereNow(w,q.witness))continue;
    const from=q.witness;
    const to=Object.keys(w.sheets).find(n=>n!==w.me&&n!==from&&w.sheets[n].faction===q.faction&&
      contactable(w,from,n)&&
      (w.sheets[n].guardFor===from||/亲卫|护卫|刺客|杀手/.test(w.sheets[n].role||"")));
    if(!to)continue;
    const s=w.sheets[to];
    const accepted=!s.injured&&!/怯懦|畏事|怕事/.test(s.personality||"")&&(s.guardFor===from||/忠|逐利|贪财|杀手|刺客/.test([s.role,s.personality].join(" ")));
    ev.interception={...dispatch(w,from,to,"请拦住"+w.me+"，取回"+ev.treasure.name+"。",accepted),target:w.me};
  }
}

// 旧式战录也只能从同一场景的在场者中选人，推演器不能凭名字添一张角色卡。
export function recordCandidates(w:World,participants:string[]){
  const scene=sceneOf(w);
  return Object.keys(w.sheets).filter(n=>!participants.includes(n)&&hereNow(w,n,scene)&&
    !wearingMarketMask(w.ext,w.sheets,w.me,n)&&!w.sheets[n].injured);
}
