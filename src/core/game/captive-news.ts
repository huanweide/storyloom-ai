import {confirmed,contactable,dispatch,sceneOf,hereNow,type Scene} from "./battle-presence";
import { bodyState } from "./body-state";
import { captiveRecall, findCaptive, releaseCaptive } from "./captive";
import { battleKey, rescueHookId } from "./captive-news-key";
import { appendEvent, normalizeNpcEvents, type NpcEvent } from "./world-memory";
import type { GameItem } from "./types";

type Card = Record<string,any>;
export const protectedCaptiveChange=(items:GameItem[],name:string)=>/^(龟甲缚|俘虏)\s*·/.test(name) || items.some(i=>i.captiveId && i.name===name);
// 生成正文期间可能有人刚完成出示。保留新到的证词，同时并入本轮确实收到转述的人。
export function mergeTurnEvents(extensions:unknown, generated:NpcEvent[]){
  const fresh=normalizeNpcEvents((extensions as Card|null)?.npcEvents);
  const byId=new Map(fresh.map(e=>[e.id,e]));
  for(const event of normalizeNpcEvents(generated)){
    const current=byId.get(event.id);
    if(!current)byId.set(event.id,event);
    else current.knownBy=[...new Set([...current.knownBy,...event.knownBy])];
  }
  return [...byId.values()];
}

// 正文不能覆盖同时发生的抓获、传音交易、转卖或脱身。
export function custodyStamp(sheets:Record<string,Card>){
  return JSON.stringify(Object.entries(sheets).filter(([,c])=>c?.battleCaptive || c?.captiveOaths?.length)
    .map(([n,c])=>[n,c.battleCaptive,c.captiveHistory,c.captiveOaths]));
}
type World = {
  scene?:Scene; me:string; session:string; round:number; present:string[]; place:string;
  sheets:Record<string,Card>; items:GameItem[]; ext:Card;
};
const alive=(card:Card)=>card && !card.dead && card.alive!==false && !card.status?.dead && card.status!=="死亡" && !card.relationState?.dead;
const free=(card:Card)=>alive(card) && !card.missing && !card.away && !card.travelling && !card.sleeping &&
  !card.status?.sleeping && !card.imprisoned && !card.relationState?.imprisoned && !card.battleCaptive && !card.captive;
export function seesCapture(card:Card){
  if(!free(card))return false;
  const body=bodyState(card);
  return !body.unconscious && !body.blind;
}

// 旧档抓获和出示分别写过事件。只承认同一持有人、同一人、最近一次抓获以后的实证。
export function captiveKnownBy(card:Card, events:NpcEvent[]=[]):string[]{
  const cap=card.battleCaptive;
  if(!cap)return [];
  const {holder,alias}=cap;
  const known=new Set<string>([holder,alias,...(cap.witnesses||[])]);
  const capture=cap.captureEvent ? events.find(e=>e.id===cap.captureEvent) :
    !Array.isArray(cap.witnesses) ? [...events].reverse().find(e=>e.kind==="deed" && e.line===holder+"以龟甲缚擒住"+alias+"，带在身边。") : undefined;
  for(const ev of events.slice(capture?events.indexOf(capture):0)){
    if(ev===capture && cap.identified!==false || cap.newsEvents?.includes(ev.id)){
      for(const name of ev.knownBy)if(name!=="众人")known.add(name);
    }else if(capture && ev.kind==="witness" && ev.who[0]===holder && ev.who[1] &&
      ev.line===holder+"向"+ev.who[1]+"出示「龟甲缚 · "+alias+"」，"+ev.who[1]+"看过后把它还给了你。"){
      known.add(ev.who[1]);
    }
  }
  return [...known].filter(Boolean);
}
export function rememberSource(card:Card,ev:NpcEvent){
  const cap=card.battleCaptive;
  cap.newsEvents=[...(cap.newsEvents||[]),ev.id].slice(-16);
}

function close(w:World,a:string,b:string){
  const x=w.sheets[a],y=w.sheets[b];
  if(!x||!y||a===b)return false;
  if(w.ext.links?.some((e:Card)=>e.status==="accepted" && ["kin","master","disciple","sworn","lover","spouse","ally","friend"].includes(e.bond) &&
    ((e.a===a && e.b===b)||(e.a===b && e.b===a))))return true;
  if(x.faction && !/^(未知|未详|无|散修|无门无派)$/.test(x.faction) && x.faction===y.faction)return true;
  const family=(person:Card,name:string)=>[person.role,person.background,person.bio].some(t=>typeof t==="string" &&
    (["之父","之母","之子","之女","的父亲","的母亲","的师父","的弟子","的亲卫","的护卫"].some(suffix=>t.includes(name+suffix)) ||
      ["父亲","母亲","父王","儿子","女儿","弟子","保护","护送","守护"].some(prefix=>t.includes(prefix+name))));
  return family(x,b)||family(y,a);
}
const located=(card:Card)=>card.location || card.place || card.currentPlace || card.status?.location;
const currentPlace=(w:World)=>sceneOf(w).place;
function inReach(w:World,n:string){
  return hereNow(w,n) && seesCapture(w.sheets[n]) && !w.sheets[n].injured && !w.ext.partyMembers?.includes(n);
}
function plan(w:World){
  w={...w,scene:sceneOf(w)};
  const result=[];
  for(const item of w.items){
    if(!item.captiveId||!item.owner)continue;
    const hit=findCaptive(w.sheets,w.items,item.owner,item.captiveId);
    if(!hit || !alive(hit.card))continue;
    const {name,card}=hit,cap=card.battleCaptive,holder=w.sheets[item.owner];
    const known=captiveKnownBy(card,w.ext.npcEvents);
    const informed=known.filter(n=>n!==name && n!==cap.alias && n!==cap.holder && free(w.sheets[n]));
    const broken=holder && (!alive(holder)||bodyState(holder).unconscious);
    // 受托与听说分开，接令者必须另有到场证据。
    const order=cap.rescueRequest;
    const sent=order?.holder===cap.holder && order.session===w.session && confirmed(w.ext,order) &&
      order.round<w.round && known.includes(order.from) && known.includes(order.to) && order.from!==order.to ? order.to : "";
    const pursuer=!broken && item.owner===w.me && w.ext.townVisit?.venue!=="arena" &&
      !w.ext.battleMemory?.current?.pending && informed.find(n=>inReach(w,n) && (n!==order?.to || n===sent) &&
        !w.ext.battleMemory?.used?.includes(battleKey(rescueHookId(cap.id,n))) &&
        (n===sent || close(w,n,name)||/逐利|贪财|绑匪|人贩|劫匪|山贼|赏金猎人/.test([w.sheets[n].role,w.sheets[n].personality].join(" "))));
    result.push({name,card,cap,known,broken,pursuer,informed,sent});
  }
  return result;
}

// 给叙事者的事实边界。知道有人打过一场不能推断战后谁带走了谁。
export function captivePrompt(w:World){
  const lines=plan(w).map(({name,cap,known,broken,pursuer})=>{
    if(!known.includes(w.me))return "";
    const custody=cap.holder+"押着"+name+"本人，凭据不是仿品或可复制的货物。只有"+known.join("、")+"知道归属，街市、声名与战报都不构成目击，其他人不得据此行动。";
    if(broken)return custody+"看守已失去行动能力，"+name+"趁隙脱身，仍记得受缚之辱。";
    return custody+"看守有效，不能反抗、参战、逃跑或自行解缚，能私下传音与谈条件。"+
      (pursuer?pursuer+(close(w,pursuer,name)?"为救人":"为夺人")+"追到眼前，将拦路交手；只写来意和逼近，不预判战果。":"");
  }).filter(Boolean);
  for(const name of new Set(w.present)){
    const card=w.sheets[name];
    if(!free(card) || bodyState(card).unconscious || (located(card) && located(card)!==currentPlace(w)))continue;
    const recall=captiveRecall(card);
    if(recall)lines.push(name+"的"+recall);
  }
  return lines.length?"\n【在押实情 · 仅供判定，不叙述知情名单】\n"+lines.join("\n"):"";
}

export function advanceCaptives(w:World){
  w={...w,scene:sceneOf(w)};
  for(const {name,card,cap,known,broken,pursuer,informed,sent} of plan(w)){
    const holder=cap.holder;
    if(broken){
      const line=holder+"失去看守能力，"+name+"趁隙脱身。";
      releaseCaptive(w.sheets,w.items,holder,cap.id,w.round,line);
      w.ext.npcEvents=appendEvent(w.ext.npcEvents,{kind:"deed",who:[name,holder],knownBy:[name,holder],line,round:w.round,weight:"notable"});
      continue;
    }
    cap.witnesses=known;
    if(pursuer){
      cap.pursuit={actor:pursuer,session:w.session,round:w.round,place:currentPlace(w),sceneKey:sceneOf(w).key,holder,
        ...(pursuer===sent?{sender:cap.rescueRequest.from}:{})};
    }else delete cap.pursuit;
    // 有救人动机的知情人可以传音求援。回话、接令和亲身赶到分开留证。
    if(!pursuer && !cap.rescueRequest && holder===w.me){
      const from=informed.find(n=>close(w,n,name)&&seesCapture(w.sheets[n])&&bodyState(w.sheets[n]).speech!=="blocked");
      const to=from && Object.keys(w.sheets).find(n=>n!==from && n!==name && n!==holder && free(w.sheets[n])&&contactable(w,from,n)&&
        close(w,from,n)&&!bodyState(w.sheets[n]).unconscious&&bodyState(w.sheets[n]).speech!=="blocked"&&
        (w.sheets[n].guardFor===from||/亲卫|侍卫|护卫|弟子|义士/.test(w.sheets[n].role||"")));
      if(from && to){
        const helper=w.sheets[to];
        const accepted=!helper.injured && !/胆怯|怯懦|畏事|怕事/.test(helper.personality||"") &&
          (helper.guardFor===from || close(w,to,name)||/忠|侠义|仗义/.test(helper.personality||""));
        cap.rescueRequest={...dispatch(w,from,to,"请援救被"+holder+"押着的"+name+"。",accepted),holder};
        cap.witnesses=[...new Set([...known,to])];
        rememberSource(card,w.ext.npcEvents.at(-1));
        continue;
      }
    }
    // 每回合至多传一跳。受缚者和持有人不主动通风报信。
    for(const from of informed){
      if(!seesCapture(w.sheets[from]) || bodyState(w.sheets[from]).speech==="blocked")continue;
      const to=Object.keys(w.sheets).find(n=>!known.includes(n) && n!==name && free(w.sheets[n]) &&
        !bodyState(w.sheets[n]).unconscious && close(w,from,n) &&
        (contactable(w,from,n)||located(w.sheets[from]) && located(w.sheets[from])===located(w.sheets[n])));
      if(!to)continue;
      cap.witnesses=[...known,to];
      w.ext.npcEvents=appendEvent(w.ext.npcEvents,{kind:"witness",source:"world",who:[from,to],knownBy:[from,to],
        line:from+"私下告知"+to+"："+name+"被"+holder+"押着。",round:w.round,weight:"notable"});
      rememberSource(card,w.ext.npcEvents.at(-1));
      break;
    }
  }
}

export function captiveRaid(w:World){
  for(const item of w.items){
    if(!item.captiveId || item.owner!==w.me)continue;
    const cap=findCaptive(w.sheets,w.items,w.me,item.captiveId)?.card.battleCaptive;
    const raid=cap?.pursuit;
    if(!raid || raid.holder!==w.me || raid.session!==w.session || !Number.isInteger(raid.round) || raid.round>w.round ||
      raid.place!==currentPlace(w) || !cap.witnesses?.includes(raid.actor))continue;
    if(raid.sceneKey && raid.sceneKey!==sceneOf(w).key)continue;
    if(!inReach(w,raid.actor))continue;
    if(raid.sender){
      const order=cap.rescueRequest;
      if(!confirmed(w.ext,order)||order.from!==raid.sender||order.to!==raid.actor||order.session!==w.session||order.holder!==w.me||order.round>=raid.round)continue;
    }
    return {id:cap.id as string,actor:raid.actor as string};
  }
}
