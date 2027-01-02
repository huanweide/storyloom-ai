import type {Context} from "./battle-exchange";
import {genderOfSheet} from "./attire";
import {adultCard} from "./practice";
import {applyRelationDelta,normalizeRelationState} from "./relation-state";
import {normalizeJustice,openCase,removeDeadWitnesses} from "./justice";
import {buildWantedMarks} from "./justice-marks";
import {normalizeEconomy} from "./economy";

type Card=Context["sheets"][string];
export function canCastrate(card:Card) {
  return adultCard(card) && genderOfSheet(card)==="male" && !card.eunuch;
}

export function applyCastration(card:Card,reason:string){
  card.eunuch=true;
  card.relationState=applyRelationDelta(normalizeRelationState(card.relationState),
    {fear:20,trust:-30,affection:-30},reason).next;
}

// 战场与押解共享司法规则。调用者只交入此次实际可见的姓名和证据。
export function recordBattleCrime(c:Context, facts:{
  winner:string; loser:string; actor:string; victim:string; place:string; witnesses:string[];
  homicide:boolean; masked:boolean; publicPlace:boolean;
}){
  const {winner,loser,actor,victim,place,witnesses,homicide,masked,publicPlace}=facts;
  const law=normalizeJustice(c.ext.justice);
  const base=homicide?removeDeadWitnesses(law,[loser],c.round).state:law;
  if(winner!==c.me){
    c.ext.justice=base;
  }else{
    const seen=witnesses.length>0 || publicPlace;
    const evidence=witnesses.map(name=>({kind:"witness" as const,witnessName:name,weight:2,
      text:name+"亲眼看见"+actor+"在"+place+(homicide?"杀死":"重伤")+victim+"。"}));
    c.ext.justice=openCase(base,{crime:homicide?"homicide":"assault",round:c.round,location:place,
      masked,identityConfirmed:seen && !masked,suspectAlias:masked?"蒙面刺客":seen?undefined:"无名凶手",
      evidence:[...evidence,{kind:"physical",weight:2,text:place+"留下了"+victim+"的血迹。"}]}).state;
  }
  c.ext.worldMarks=buildWantedMarks(c.ext.worldMarks,c.ext.justice,c.me,c.round,normalizeEconomy(c.ext.economy).wallet.currency);
}
