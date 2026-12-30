import {inspectDue} from "./palace-inspection";
import {visitAction,visitView} from "./town-visit";
import {isCourtAction} from "./palace-service";
import {applyRelationDelta,seedRelationState} from "./relation-state";
import {appendEvent} from "./world-memory";
import {normalizeEconomy} from "./economy";
import {townPossessions} from "./city-property";
import {advanceWorkshops} from "./workshop-story";
import {stateWriter,type SessionCtx} from "./state-write";
import type {CraftContext} from "./workshop";
type Row=Record<string,any>;

// 本次约定一经撤回便失效。只封存刚刚看到的同一份约定，绝不覆盖并发换房、换人或新一轮。
export async function sealWithdrawnAccord(sessionId:string,view:ReturnType<typeof visitView>){
  const seen=view.v.palace.service.shift?.accord;
  if(!seen?.closed)return;
  const {result}=await stateWriter.updateSession(sessionId,({ext})=>{
    const v=ext.townVisit,p=v?.palace,t=p?.service?.shift,active=t?.accord;
    if(!active||active.closed||v.revision!==view.v.revision||v.venue!=="palace"||p.holder!==view.v.palace.holder||
      active.name!==seen.name||active.room!==seen.room||t.day!==view.clock.day)return {};
    active.closed=true;
    v.revision++;
    p.service.last="本次约定已停。";
    v.last=p.service.last;
    return {patch:{townVisit:v},result:v.revision as number};
  });
  if(typeof result==="number"){
    view.v.revision=result;
    view.v.last=view.v.palace.service.last="本次约定已停。";
  }
}

// 调用者已持有会话和角色卡的写锁。验衣、核价和入档用同一份最新行囊与人物。
export function settleCourtAction(ctx:SessionCtx,me:string,sheets:Row,body:Row,roll=Math.random()){
  const {ext,round,items,stateId}=ctx;
  if(!isCourtAction(body.op)||!stateId)throw Error("请先完成开场，待行囊可用再来。");
  const here=visitView(ext,me,sheets,items);
  if(!here.palace||here.v.revision!==body.revision)throw Error("进度已更新，请重试。");
  if(here.v.night.scene)throw Error("请先结束这段交谈。");
  const out=visitAction(ext,me,sheets,body,round,roll,items);
  const patch:Row=out.patch,change=patch.__court;
  delete patch.__court;
  if(!change)throw Error("值房记录不全，请再试。");
  if(change.hero)sheets[me]=change.hero;
  if(change.peers&&typeof change.peers==="object"){
    for(const [k,v] of Object.entries(change.peers))if(!Object.hasOwn(sheets,k))sheets[k]=v;
  }
  if(change.person&&change.target)sheets[change.target]=change.person;
  if(change.delta&&change.target){
    const npc=sheets[change.target];
    const rel=seedRelationState({existing:npc.relationState,tendency:npc.tendency});
    const next=applyRelationDelta(rel,change.delta,out.msg,{kind:"verb"}).next;
    sheets[change.target]={...npc,relationState:next};
  }
  const who=change.target?[me,change.target]:[me];
  patch.npcEvents=appendEvent(ext.npcEvents,{round,line:here.place+" · "+out.msg,kind:"panel",who,knownBy:who,
    weight:["palaceInspection","palaceMeet"].includes(body.op)?"notable":"minor"});
  const wallet=patch.economy?normalizeEconomy(patch.economy).wallet:undefined;
  const bag=townPossessions(change.items??items,me,round,out.patch.townVisit.estate.deed,wallet);
  const c:CraftContext={me,ext:{...ext,...patch},round,sheets,items:bag};
  const {changed,lines}=advanceWorkshops(c,true);
  if(changed)patch.workshops=c.ext.workshops;
  const inspection=inspectDue(c.ext,sheets);
  if(inspection)patch.repute=c.ext.repute;
  const msg=[out.msg,...lines,inspection].filter(Boolean).join(" ");
  // 换装或身份改变后再判一次，旧门签绝不从界面回传。
  const next=visitView({...ext,...patch},me,sheets,c.items);
  next.v.last=msg;
  patch.townVisit=next.v;
  return {patch,msg,items:c.items,view:next};
}
