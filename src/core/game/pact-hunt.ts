import { alive, BoardError, dayOf, purse, type Sheet } from "./commission-sources";
import type { Scene } from "./commission-actions";
import type { Pact, PactBook } from "./pact-ledger";
import { currentStep } from "./pact-news";
import { levelOf } from "./relation-ledger";
import { affinityLabel } from "./bond-law";
import { markDead } from "./character-admission";
import { planAction, resolveAction } from "./world-actions";
import { appendEvent } from "./world-memory";

const fail=(s:string):never=>{throw new BoardError(s)};
const here=(w:Scene)=>w.ext.journey?"":w.cityAt?.place||w.ext.places?.current||"";
export function cardPlace(s?:Sheet):string {return String(s?.status?.location||s?.location||"").trim()}
export const activeHunt=(j:Pact)=>!!j.trail&&currentStep(j)==="active";
export function hostile(w:Scene){
  if(w.cityAt||!here(w)||w.ext.pacts?.jobs.some(j=>j.trail?.incoming&&["open","active"].includes(j.stage)))return;
  const n=Object.keys(w.relations).filter(n=>{
    const s=w.sheets[n];
    return n!==w.me&&Object.hasOwn(w.sheets,n)&&alive(s)&&!!(cardPlace(s)||w.entities.includes(n))&&!s.imprisoned&&!s.relationState?.dead&&
      affinityLabel(levelOf(w.relations,n))==="仇敌"&&purse(w,n,s).budget>0&&
      !w.ext.partyMembers?.includes(n)&&w.ext.pactNews?.turns["enemy/"+n]!==String(dayOf(w))&&
      !w.ext.pacts?.jobs.some(j=>j.trail?.incoming&&j.terms.issuer===n&&j.log.at(-1)?.day===dayOf(w));
  }).sort((a,b)=>levelOf(w.relations,a)-levelOf(w.relations,b))[0];
  if(!n)return;
  const s=w.sheets[n], at=cardPlace(s);
  // 仇家只拿最近一次可确定的线索，不读玩家的隐藏行踪。
  const seen=w.ext.pacts?.jobs.slice().reverse().find(j=>j.origin&&
    j.log.some(l=>l.knownBy.includes(n)&&l.knownBy.includes(w.me)&&["agree","take"].includes(l.action))&&
    !j.trail?.incoming&&j.terms.onsite)?.origin;
  const lead=at===here(w)||w.entities.includes(n)&&!at?here(w):seen||at;
  if(!lead)return;
  return {name:n,lead,affinity:levelOf(w.relations,n),reason:w.relations[n]?.reason,
    role:s.role,character:s.personality,trust:s.relationState?.axes?.trust,budget:purse(w,n,s).budget};
}
export function bindTrail(w:Scene,j:Pact,incoming=false){
  const t=j.terms;
  delete j.trail;
  if(!t.hunt)return;
  const s=w.sheets[t.subject];
  const h:Pact["trail"]={lead:t.name,description:t.subject+" · 只听过描述，未核实身份",incoming};
  if(t.hunt.source==="card"){
    if(!incoming&&(!s||!alive(s)||s.relationState?.dead))return fail("目标角色卡不在或已离场。");
    h.key=incoming?"self/"+w.me:(s.pactIdentity ||= crypto.randomUUID());
    h.description=[t.subject,s?.role,s?.faction].filter(Boolean).join(" · ").slice(0,110);
  }
  j.trail=h;
}
export function noteHunt(w:Scene,j:Pact,line:string){
  const knownBy=[...new Set([w.me,j.terms.issuer,j.terms.holder,...(j.trail?.joined?w.ext.partyMembers||[]:[])].filter(Boolean))];
  j.log.push({action:"hunt",actor:j.terms.holder||j.terms.issuer,line,day:dayOf(w),round:w.round,knownBy});
  w.ext.npcEvents=appendEvent(w.ext.npcEvents,{kind:"witness",who:knownBy,knownBy,line,round:w.round,weight:"notable",source:"world"});
  return j;
}
export function joinHunt(w:Scene,j:Pact){
  const h=j.trail,t=j.terms,n=t.holder;
  if(!h||!t.hunt?.together||t.issuer!==w.me||!activeHunt(j)||!alive(w.sheets[n]))return fail("本约没有谈妥同行。");
  const team=w.ext.partyMembers||[];
  if(!team.includes(n)){
    if(team.length>=4)return fail("队伍已满，先腾出一个位置。");
    if(!here(w)||cardPlace(w.sheets[n])!==here(w)&&!w.cityAt?.people.includes(n))return fail("先与接榜人在同一地点会合。");
    w.ext.partyMembers=[...team,n];h.hired=true;
  }
  h.joined=true;
  return noteHunt(w,j,n+"与"+w.me+"同行，所寻为「"+h.description+"」，线索在"+h.lead+"。");
}
export function leaveHunt(w:Scene,j:Pact){
  const h=j.trail,n=j.terms.holder;
  if(!h?.joined)return;
  if(h.hired&&!w.ext.pacts?.jobs.some(k=>k.id!==j.id&&k.trail?.joined&&k.terms.holder===n))
    w.ext.partyMembers=w.ext.partyMembers?.filter(x=>x!==n);
  h.joined=false;
  if(here(w)&&w.sheets[n])moveHunter(w,n,here(w));
}
export function moveHunter(w:Scene,n:string,to:string){
  const s=w.sheets[n];s.status={...s.status,location:to};s.location=to;
}
export function targetPresent(w:Scene,j:Pact,at:string){
  const h=j.trail,t=j.terms,s=w.sheets[t.subject];
  if(!at||!h?.key)return false;
  if(h.incoming)return t.subject===w.me&&h.key==="self/"+w.me&&here(w)===at;
  return alive(s)&&!s.relationState?.dead&&s.pactIdentity===h.key&&
    (w.ext.partyMembers?.includes(t.subject)?here(w):cardPlace(s))===at;
}
export function inspectTrail(w:Scene,j:Pact,at:string){
  const h=j.trail!,t=j.terms;
  if(!at||h.lead!==at)return fail("还没到线索所指的地方。");
  if(h.result)return h.result;
  if(!targetPresent(w,j,at)){
    delete h.identified;delete h.began;
    return "到了"+at+"，没能核实「"+t.subject+"」的身份。可以继续打听、换线索或质问委托人。";
  }
  h.identified=at;
  if(h.incoming&&t.hunt?.aim!=="find"){h.alerted=true;return "在"+at+"认出了你，正按榜追来。可以交涉、迎战或离开。"}
  if(t.hunt?.aim==="find"){
    h.result="在"+at+"找到了"+t.subject;h.resultRound=w.round;
    return h.result;
  }
  return "在"+at+"核实了原角色「"+h.description+"」。尚未交手。";
}

// 独自追索沿用世界行动的延迟与风险。追到玩家本人时留在主回合应对。
export function hunterEncounter(w:Scene,j:Pact,at:string){
  const h=j.trail!,t=j.terms;
  if(!h.identified||!targetPresent(w,j,at)||h.incoming||h.result)return inspectTrail(w,j,at);
  if(h.joined&&(!w.ext.partyMembers?.includes(t.holder)||here(w)!==at))return fail("同行已经中断。");
  const kind=t.hunt?.aim==="kill"?"kill":"fight";
  const seed=Number(j.id.split("-")[1])||1;
  if(h.began===undefined)h.began=w.round;
  const attempt=planAction({actor:t.holder,target:t.subject,kind,place:at,round:h.began,seed});
  const result=resolveAction(attempt,{round:w.round,seed,conditions:{coLocated:true}});
  if(result.status==="waiting")return "正与"+t.subject+"交锋，胜负未定。";
  delete h.began;
  if(result.status!=="done")return result.outcome||"交锋未果。";
  const card=w.sheets[t.subject];
  if(kind==="kill")w.sheets[t.subject]=markDead(card,w.round);
  else card.lastDefeat={by:t.holder,round:w.round,place:at};
  h.result=t.holder+"在"+at+(kind==="kill"?"击杀":"击败")+t.subject;
  h.resultRound=w.round;
  return h.result;
}

export function huntBrief(book:PactBook|undefined,me:string,team:string[],at:string){
  const lines:string[]=[];
  for(const j of book?.jobs||[]){
    const t=j.terms,h=j.trail;
    if(!h||!activeHunt(j)||!t.hunt)continue;
    if(h.incoming){
      if(h.alerted&&at===h.identified)lines.push(t.holder+"受"+t.issuer+"悬赏追到此处，与你对峙。此人是原接榜人。按玩家回应推演交涉、逃离或战斗，不能预判生死。");
      continue;
    }
    const group=h.joined&&team.includes(t.holder)?team.filter(n=>n!==t.subject).join("、"):"";
    const goal={find:"找到",fight:"击败",kill:"追杀"}[t.hunt.aim];
    lines.push(t.issuer+"委托"+t.holder+"沿"+h.lead+"的线索"+goal+t.subject+"。"+
      (group?"同行 "+group+" 都听过这份线索。":t.holder!==me?"对方独自行动，不能假定就在你身旁。":"")+
      "所寻「"+t.subject+"」"+(h.key?"只指原角色卡 "+h.description:"只是委托人口述，可能虚构。禁止补造此人或认定同名者")+
      "。"+(h.result||((h.identified&&h.identified===at)?"已当面核实。":"未当面核实，只能按线索寻找。"))+
      "接单人可以怀疑、查证、反悔，双方都可能另有打算，依据实际行为推演。");
  }
  return lines.length?"\n【人物悬赏】"+lines.slice(-8).join("\n"):"";
}
export function reservedTarget(book:PactBook|undefined,name:string){
  return !!book?.jobs.some(j=>j.terms.hunt&&j.terms.subject===name&&
    (j.terms.hunt.source==="rumor"||["draft","open","active","proved"].includes(j.stage)));
}
export function recordHuntTurn(book:PactBook,team:string[],me:string,place:string,cards:Record<string,Sheet>,target:string,verb:string,outcome:string,round:number,departure?:{from:string;to:string}){
  for(const j of book.jobs){
    const h=j.trail,t=j.terms;
    if(!activeHunt(j)||!h||h.result)continue;
    if(h.incoming){
      // 亲眼见到离开才追这条路，不持续读取主角的位置。绕道后可能扑空。
      if(h.alerted&&departure?.to&&departure.from===h.identified&&cardPlace(cards[t.holder])===departure.from){
        h.lead=departure.to;delete h.identified;delete h.alerted;
        continue;
      }
      if(h.alerted&&place&&place===h.identified&&target===t.holder&&cardPlace(cards[target])===place&&
        ["kill","spar"].includes(verb)&&["gained","fatal"].includes(outcome))h.repelled=true;
      continue;
    }
    if(h.joined&&team.includes(t.holder)&&target===t.holder&&place&&t.issuer===me&&
        ["kill","steal"].includes(verb)&&["fatal","gained","costly","blocked"].includes(outcome)){
      h.turned=true;delete h.began;continue;
    }
    if(h.joined&&!team.includes(t.holder))h.joined=false;
    if(!h.joined&&t.holder!==me)continue;
    if(!place||place!==h.identified||cards[t.subject]?.pactIdentity!==h.key){delete h.identified;delete h.began;continue}
    if(!h.key||t.subject!==target||!(t.holder===me||h.joined&&t.issuer===me))continue;
    const card=cards[target];
    if(!alive(card)||cardPlace(card)!==place)continue;
    const kill=t.hunt?.aim==="kill"&&verb==="kill"&&outcome==="fatal";
    const fight=t.hunt?.aim==="fight"&&["spar","kill"].includes(verb)&&["gained","costly"].includes(outcome);
    if(!kill&&!fight)continue;
    h.result=me+"在"+place+(kill?"击杀":"击败")+target;
    h.resultRound=round;
  }
  return book;
}
