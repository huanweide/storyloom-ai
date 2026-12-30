import { randomInt } from "node:crypto";
import { nightTargetProfile, rollNightSteal } from "./crime-engine";
import { relationFor } from "./rain-house";
import { applyRelationDelta } from "./relation-state";
import { adjustRepute } from "./reputation";
import { resent } from "./world-hatred";
import { noteIntel, readIntel } from "./world-intelligence";
import { normalizeClock } from "./world-clock";
import { appendEvent, type NpcEventEffects } from "./world-memory";
import { splitTradeUnit } from "./trade-unit";
import { possessions } from "./rain-auction-counter";
import type { AuctionContext } from "./rain-auction-game";
import type { RainAuctionState } from "./rain-auction";
import type { Verb } from "./rain-auction-intent";

export type Scene = {
  c: AuctionContext;
  state: RainAuctionState;
  present: string[];
  label: (n:string)=>string;
  publicText: (line:string)=>string;
  day: number;
  place: string;
};
export function hear(scene: Scene,action:string,line:string,target:string,
  effects:NpcEventEffects={},audience=scene.present,actor=scene.c.me) {
  const {c,state,label,publicText}=scene;
  const words=publicText(line).slice(0,155);
  state.lines=[...state.lines,words].slice(-10);
  const seen=[...new Set([actor,...audience])];
  const who=seen.includes(target) ? [actor,target] : [actor];
  c.ext.npcEvents=appendEvent(c.ext.npcEvents,{
    kind:"deed",action,source:"panel",turnId:null,round:c.round,weight:"notable",
    seed:state.serial*17+state.lines.length,who:who.map(label),knownBy:seen.map(label),
    target:label(target),outcome:words.slice(0,75),effects:{stateNote:words,...effects},
    line:scene.place+" · "+words,
  });
}
export function arts(c: AuctionContext) {
  const card=c.sheets[c.me];
  const sources=[card?.abilities,card?.moves,card?.skills,c.ext.cultivationState?.arts];
  return [...new Set(sources.flatMap(list=>Array.isArray(list)?list:[])
    .map(x=>typeof x==="string"?x:x?.name).filter((x):x is string=>typeof x==="string"&&!!x&&x.length<=40))];
}
export const usable=(name:string)=>/粉|香|药|毒|酒|符|暗器|飞针|飞刀|烟|钥匙|工具|信|绳|锁|针/.test(name);

export function social(scene: Scene,verb: Verb,text:string,target:string,die=()=>randomInt(1,21)) {
  const {c,state,day,label,present,place}=scene;
  const me=label(c.me), name=label(target), card=c.sheets[target];
  const peers=present.filter(n=>n!==c.me && n!==target);
  const prior=state.reactions.find(x=>x.person===target&&x.day===day);
  const relation=relationFor(c,target);
  const role=String(card.role||"");
  const guarded=/护院|守卫|捕快|巡守|官差/.test(role);
  const mask=me!==c.me;
  const proof=name===target && c.ext.worldIntel?.some((x:{about:string;verdict:string})=>x.about===target&&x.verdict==="confirmed");
  const friends=c.ext.partyMembers?.some((n:string)=>present.includes(n)&&/护院|刺客/.test(c.sheets[n]?.role));
  let audience=present;
  let note="",stance="",fear=0,trust=0;
  const effects:NpcEventEffects={};
  if (verb==="covert_use") {
    const asset=possessions(c).filter(x=>!x.worn&&usable(x.item.name)).sort((a,b)=>b.item.name.length-a.item.name.length)
      .find(x=>text.includes(x.item.name));
    const art=arts(c).find(x=>text.includes(x));
    if (!asset && !art) return "袖里没找到这件东西，也没学过这门本事。";
    const cover=Number(mask)+Number(normalizeClock(c.ext.clock).period>=4)+Number(!!friends)+
      Number(/雅间|暗巷|厢房|浴房|夜宴/.test(place))+Number(peers.length>=4)+Number(prior?.stance==="失态");
    const skill=arts(c).some(n=>/暗|手法|伪装|毒理|符箓|开锁/.test(n));
    const check=rollNightSteal({
      skill:(skill?5:0)+cover*3,luck:0,noise:prior?.stance==="警觉"?3:0,bag:c.ext.townBag||{},
      awake:true,sedated:false,masked:mask,die:die(),target:nightTargetProfile(target,role,card)
    });
    const tool=asset?.item.name||art!;
    const success=cover>0&&check.ok;
    const spy=peers.find(n=>/暗探|密探|巡捕/.test(c.sheets[n]?.role));
    const witness=peers.length>0&&(!cover || die() + cover < (success?6:12)+(spy?4:0)) && !check.criticalFail;
    if (asset && /粉|酒|药|符|烟|毒|香/.test(tool)) {
      const spent=splitTradeUnit(c.items,asset.item,"auction",state.serial);
      c.items.splice(c.items.indexOf(spent),1);
    }
    if (witness) {
      const observer=spy||peers[0];
      note=label(observer)+(asset?"瞥见了"+me+"手中的"+tool:"看出了"+me+"的手法")+"，转身去叫护院。";
      stance="目击"; audience=[c.me,observer];
      effects.nextHint="目击者已去传话";
    } else if (!success) {
      note=name+"扣住了"+me+"的手腕。“当着我的面也敢？”";
      stance="识破"; trust=-9;
    } else if (check.total<check.dc+3) {
      note=name+"察觉身边不对，换了座，叫人盯住了杯盏。";
      stance="警觉"; audience=[c.me,target];
    } else {
      const result=/酒|粉|药|毒|香|烟/.test(tool)?"困倦":/暗器|飞刀|针/.test(tool)?"手伤":"分心";
      note=me+"暗用"+tool+"，"+name+"一时"+result+"，未察觉缘故。";
      stance=result; audience=[c.me];
      if (/开锁|钥匙/.test(tool) && /守|护/.test(role)) {
        unlock(c,name);
        note+="侧门的锁簧松了。";
      }
    }
    effects.reactionMode=stance;
  } else if (verb==="intimidate") {
    const hurt=card.attire?.wounds?.length || card.attire?.restraints?.length || card.status?.injured;
    const weak=hurt || proof || relation.axes.fear>=35 || card.debt || card.wanted || /商|账房|婢/.test(role);
    const leverage=proof || friends || hurt || /暗巷/.test(place) ||
      Number(c.sheets[c.me]?.power||0)>Number(card.power||0) || relation.axes.fear>=45;
    trust=-6;
    if (proof || (weak && leverage && !prior)) {
      fear=15; stance="退让";
      if (guarded) { unlock(c,name); note=name+"压低声音，递来了上楼的口信。"; }
      else { note=name+"收了号牌，答应这件不再争。"; }
    } else if (prior || guarded || peers.length>3 && !weak) {
      stance="反咬";note=name+"高声喊来护院，要当众对质。";
    } else if (weak) {
      fear=5;stance="佯应";note=name+"嘴上应着，转身往人群里递了个眼色。";
    } else {
      stance="记恨";note=name+"推开桌上的东西。“还有什么底牌？”";
    }
    effects.nextHint=stance==="佯应"?"找靠山告发":"旧怨待解";
  } else if (verb==="provoke") {
    const hit=[card.taboo,card.title,role].some(v=>typeof v==="string"&&v.length>1&&text.includes(v)) ||
      (/买不起|穷|身价|花牌/.test(text)&&/商|掌柜|楼主|头牌|花魁|公子/.test(role));
    trust=-4;
    if (guarded || /武|刀|剑|杀手/.test(role)) {
      stance="先手";note=name+"先拔了刀，旁人纷纷避开。";
    } else if (prior?.stance==="退让" || proof) {
      stance="漏口";note=name+"脱口道：“这件货早有人托我盯着！”";
      c.ext.worldIntel=noteIntel(readIntel(c.ext.worldIntel),{claim:note,source:name,about:name});
    } else if (hit && peers.length) {
      stance="失态";note=name+"拍案而起。“再加一口，谁说我买不起？”";
    } else if (/冷静|沉稳|谨慎/.test(String(card.personality||"")) || prior) {
      stance="记恨";note=name+"把话咽回去，仔细记下了你的座次。";
    } else {
      stance="反将";note=name+"笑着摊手。“那你先报个价？”旁席也跟着起哄。";
    }
  } else {
    audience=verb==="whisper"?[c.me,target]:present;
    const boost=verb==="praise";
    stance=boost?"追价":verb==="disparage"?"迟疑":"会意";
    note=name+(boost?"重新打量起拍品。":verb==="disparage"?"停下了举牌的手。":"低声道：“我听着。”");
  }
  if ((trust || fear) && !mask) {
    card.relationState=applyRelationDelta(relation,{trust,fear},note).next;
    effects.relationChanged={trust,fear};
    if (trust<0) Object.assign(card,resent(card,Math.abs(trust),note,c.round));
  }
  if(state.active?.leader===target && ["退让","困倦","手伤","先手"].includes(stance)) {
    state.active.leader="";
    state.active.price=0;
  }
  if(!mask && audience.length>2 && !prior && ["失态","反将","反咬","识破"].includes(stance)) {
    const loser=stance==="失态"?target:c.me;
    if(label(loser)===loser)c.ext.repute=adjustRepute(c.ext.repute,{name:loser,fame:-1,corruption:0,round:c.round}).book;
  }
  card.auctionMood={day,stance,place};
  state.reactions=[...state.reactions.filter(x=>x.person!==target),{person:target,day,stance,note}].slice(-40);
  const line=verb==="covert_use"?note:me+"「"+text.slice(0,50)+"」"+note;
  hear(scene,verb,line,target,effects,audience);
  return "";
}

function unlock(c:AuctionContext,sponsor:string) {
  const career=c.sheets[c.me].rainCareer ??= {};
  career.tower={...career.tower,sponsor};
}
