import { z } from "zod";
import { observers, type Scene } from "./commission-actions";
import { alive, BoardError, dayOf, windowOf } from "./commission-sources";
import { pactAction, tradable, stopPursuit, type Pact, type PactCommand, type PactTerms } from "./pact-ledger";
import { visitView } from "./town-visit";
import { readPactNews, currentStep, pactPin, other } from "./pact-news";
import { at, contacts, decide, hearers, type PactReply } from "./pact-dialogue";
import { registerPactPlaces, type PactPin } from "./pact-map";
import { cleanPlaceName } from "./place-ledger";
import { buildPlaceTree } from "./place-tree";
import { estimateTravel } from "./travel";
import { hostile, activeHunt, bindTrail, noteHunt, joinHunt, leaveHunt, moveHunter, hunterEncounter, inspectTrail, targetPresent, cardPlace } from "./pact-hunt";
import { decideRevenge } from "./pact-dialogue";

const short=z.string().trim().max(80);
const citySchema=z.object({name:short.min(1), revision:z.number().int().nonnegative().safe()});
export const requestSchema=z.object({
  city:citySchema.optional(),automatic:z.boolean().optional(),publish:z.boolean().optional(),
  sessionId:short.min(1),id:short.optional(),version:z.number().int().positive().optional(),
  action:z.enum(["interpret","draft","revise","respond","agree","post","pickup","perform","deliver","pay","breach","withdraw","tell","tick","expire","inspect","lead","join"]),
  terms:z.unknown().optional(),text:z.string().trim().max(800).optional(),to:short.optional(),
  requestId:short.min(1), reason:z.string().trim().max(135).optional()
});
export type PactRequest=z.infer<typeof requestSchema>;
const live=(w:Scene)=>w.ext.pacts?.jobs||[];
const current=(w:Scene,id?:string)=>live(w).find(j=>j.id===id);
const invalid=(s:string):never=>{throw new BoardError(s)};
/** 仅挂在当前请求的 Scene 上，不改主线地点和角色位置。 */
export function bindPactCity(w:Scene,raw:unknown,b?:PactRequest){
  const old=current(w,b?.id);
  const signing=b&&["draft","revise","respond","agree"].includes(b.action);
  if(raw===undefined){
    if(signing&&old?.terms.onsite)invalid("请回到对方面前继续商议。");
    return;
  }
  const parsed=citySchema.safeParse(raw);
  if(!parsed.success)return invalid("请重新打开现场约定。");
  const {name,revision}=parsed.data;
  const view=visitView(w.ext,w.me,w.sheets);
  if(view.v.revision!==revision||w.ext.journey)invalid("现场已变化，请回到城镇重新打开约定。");
  const people=view.people.filter((n:string)=>{
    const s=w.sheets[n];
    return n!==w.me && Object.hasOwn(w.sheets,n) && alive(s) && !view.sleeping.includes(n)
      && !s.imprisoned && !s.relationState?.dead && !s.relationState?.imprisoned;
  });
  if(!people.includes(name))invalid("对方不在场或无法交谈。");
  if(old&&other(old,w.me)!==name)invalid("请找这份约定的当事人。");
  if(b?.action==="tick")invalid("请从主约定簿查收新进展。");
  w.cityAt={name,place:view.place,people};
}
const news=(w:Scene)=>w.ext.pactNews??=readPactNews();
function due(w:Scene,j:Pact){
  const s=currentStep(j);
  if(j.terms.until!=null && dayOf(w)>j.terms.until && ["draft","open","active","proved"].includes(s))return "expire";
  if(s==="open")return "public";
  if(j.trail&&["active","proved"].includes(s)){
    if(j.trail.turned&&j.stage!=="broken")return "turned";
    if(j.trail.repelled||!alive(w.sheets[j.terms.holder]))return "stopped";
    if(j.trail.joined&&(w.ext.journey||j.proof&&w.ext.places?.current!==j.origin))return "";
    if(j.trail.incoming&&j.trail.alerted&&targetPresent(w,j,j.trail.identified||""))return "";
  }
  if(s==="active"&&j.trail&&j.terms.hunt?.together&&!j.trail.joined&&j.stage!=="broken")return "";
  if(s==="active"&&j.trail?.joined&&!j.trail.result&&j.trail.began===undefined)return "";
  if(s==="due"&&j.terms.exchange==="loan"&&j.terms.until!=null&&dayOf(w)<j.terms.until)return "";
  if(s==="due"&&j.terms.issuer!==w.me)return "settle";
  if(["active","proved"].includes(s)&&j.terms.holder!==w.me)return "route";
  return "";
}
function nextJob(w:Scene,automatic=false) {
  const stamps=w.ext.pactNews?.turns||{};
  // 同一时辰最多每单一次，轮换承接者，长挂的旧榜不能把新单一直压住。
  const ready=live(w).filter(j=>(!automatic||j.terms.hunt)&&due(w,j)&&stamps[j.id]!==windowOf(w));
  const age=(j:Pact)=>{const [,round,day,period]=(stamps[j.id]||"").split("/");
    return (Number(day)||0)*10000000+(Number(period)||0)*100000+(Number(round)||0)};
  return ready.sort((a,b)=>age(a)-age(b))[0];
}
export function pins(w:Scene):PactPin[]{
  const list=live(w).flatMap(j=>{const pin=pactPin(j,w.me);return pin?[pin]:[]});
  for(const job of w.book.jobs) {
    const {destination,parent}=job;
    if(job.holder===w.me&&job.stage==="taken"&&destination)
      list.push({id:job.id,title:job.title,name:destination,parent:parent||"",until:job.until});
  }
  return list;
}
export function pactView(w:Scene){
  const here=w.cityAt?.place||w.ext.places?.current||"", present=observers(w);
  const jobs=live(w).filter(j=>([j.terms.issuer,j.terms.holder].includes(w.me)||j.trail?.incoming&&j.terms.subject===w.me)&&(!w.cityAt||other(j,w.me)===w.cityAt.name)).map(j=>{
    const copy={...j,log:j.log.filter(l=>l.knownBy.includes(w.me))};
    delete copy.requestIds;delete copy.held;delete copy.cargo;
    if(j.trail){
      copy.trail={...j.trail};delete copy.trail.key;
      if(!targetPresent(w,j,here)||here!==j.trail.identified)delete copy.trail.identified;
    }
    return copy;
  }).reverse();
  const n=w.ext.pactNews;
  return {jobs,pins:pins(w),me:w.me,place:here,parent:w.ext.places?.parents?.[here]||"",currency:w.currency,
    day:dayOf(w),present,contacts:w.cityAt?[w.cityAt.name]:contacts(w),journey:w.ext.journey,
    city:w.cityAt?{name:w.cityAt.name,
      mine:w.items.filter(i=>tradable(w,w.me,i)).map(i=>i.name),
      theirs:w.items.filter(i=>tradable(w,w.cityAt!.name,i)).map(i=>i.name)}:undefined,
    messages:n?.messages.filter(m=>jobs.some(j=>j.id===m.id)).slice(-50)||[],needsTick:!w.cityAt&&!!(nextJob(w)||hostile(w)),stamp:windowOf(w),
    autoHunt:!w.cityAt&&!!(nextJob(w,true)||hostile(w)),
    party:w.ext.partyMembers||[],targets:targetNames(w),
    story:w.narrative.slice(-390),goods:w.items.filter(i=>i.quantity>0&&!i.hidden&&(!i.owner||i.owner===w.me)).map(i=>i.name),
    places:w.ext.places?.known||[]};
}
export type PactView=ReturnType<typeof pactView>;
function message(w:Scene,j:Pact,a:PactReply,n:string) {
  const book=news(w),text=a.say.slice(0,175);
  book.messages.push({id:j.id,kind:a.decision,who:n,text,day:dayOf(w)});
  const detail=a.decision==="walk"?(text.startsWith(n)?text:n+" · "+text):n?n+"说「"+text+"」":text;
  j.log.push({action:a.decision,actor:n||"榜房",line:detail,day:dayOf(w),round:w.round,knownBy:[w.me,n].filter(Boolean)});
  return j.log.at(-1)!.line;
}
function targetNames(w:Scene){
  const known=new Set([...contacts(w),...Object.keys(w.relations),...w.entities,...w.ext.partyMembers||[]]);
  return Object.keys(w.sheets).filter(n=>n!==w.me&&known.has(n)&&alive(w.sheets[n])&&!w.sheets[n].relationState?.dead);
}
function safeTerms(w:Scene,b:PactRequest){
  const t=b.terms as PactTerms;
  if((t?.onsite||t?.exchange)&&!w.cityAt)return invalid("交易需从城镇现场发起。");
  if(w.cityAt&&t&&typeof t==="object"){
    if(!t.holder||(t.issuer===w.me?t.holder:t.issuer)!==w.cityAt.name)return invalid("商议对象已变更。");
    t.onsite=true;
    if(t.exchange){
      t.name=w.cityAt.place;
      t.parent="";
      if(!t.name||t.name.length>80)return invalid("请核对交易地点。");
    }
  }
  if(t?.freeform){
    if(t.exchange||t.hunt)return invalid("自由约定请独立提交，不与交易或人物悬赏混用。");
    if(!t.issuer||typeof t.holder!=="string"||typeof t.text!=="string"||!t.text.trim())
      return invalid("请填写约定或悬赏的内容。");
    if(t.issuer!==w.me&&t.holder!==w.me)return invalid("只能以自己的身份立约。");
    const n=t.issuer===w.me?t.holder:t.issuer;
    if(n&&!contacts(w).includes(n))return invalid("还没有见到这位人物或接通联系。");
    if(t.witnesses&&(!Array.isArray(t.witnesses)||t.witnesses.some(x=>!observers(w).includes(x))))
      return invalid("见证人必须在场。");
    const text=t.text.trim().slice(0,800);
    return {
      freeform:true,
      ...(t.onsite?{onsite:true as const}:{}),
      issuer:t.issuer,
      holder:t.holder,
      title:(t.title||text.replace(/\s+/g," ").slice(0,22)).trim()||"自由约定",
      text,
      name:"",
      parent:"",
      subject:"",
      recipient:"",
      returnProof:false,
      until:null,
      kind:"deed" as const,
      mode:"credit" as const,
      reward:{kind:"promise" as const,text:"依原话约定"},
      ...(t.witnesses?.length?{witnesses:t.witnesses}:{}),
    } satisfies PactTerms;
  }
  if(!t||!t.issuer||typeof t.holder!=="string"||typeof t.name!=="string"||typeof t.parent!=="string"||
      (!t.exchange&&(!cleanPlaceName(t.name)||cleanPlaceName(t.name)!==t.name||t.name===t.parent||t.parent&&cleanPlaceName(t.parent)!==t.parent)))
    return invalid("请写清实际地点，上级区域与终点要分开。");
  if(t.issuer!==w.me&&t.holder!==w.me)return invalid("只能以自己的身份立约。");
  if(t.hunt){
    if(t.hunt.source==="card"&&!targetNames(w).includes(t.subject))return invalid("请从见过的角色卡中选人，或改为口述线索。");
    if(t.hunt.together&&t.issuer!==w.me)return invalid("请由发榜人约定同行。");
    if(t.subject===w.me||w.ext.partyMembers?.includes(t.subject))return invalid("目标不能是自己或当前队员，请先处理同行关系。");
  }
  if([t.name,t.parent].some(x=>["__proto__","prototype","constructor"].includes(x)))return invalid("地名不可用。");
  if([t.name,t.parent].some(x=>x&&(x===w.me||Object.hasOwn(w.sheets,x))))return invalid("人物名字不能作为地图地址。");
  const n=t.issuer===w.me?t.holder:t.issuer;
  if(n && !contacts(w).includes(n))return invalid("还没有见到这位人物或接通联系。");
  if(t.witnesses&&(!Array.isArray(t.witnesses)||t.witnesses.some(n=>!observers(w).includes(n))))
    return invalid("见证人必须在场。");
  if(t.kind==="delivery"&&t.recipient===t.issuer)return invalid("收件人不能是交出原物的委托人。");
  return t;
}
function introduce(w:Scene,j:Pact,a:PactReply) {
  const n=a.speaker?.trim()||"";
  if(a.decision==="pass")return "";
  if(!/^[\p{Script=Han}a-zA-Z·]{1,20}$/u.test(n)||n in Object.prototype||n===w.me||j.terms.recipient===n)
    return invalid("没有收到有效署名，未替你接单。");
  if(n===j.terms.issuer||n===j.terms.subject&&j.terms.hunt||!Object.hasOwn(w.sheets,n)&&live(w).some(k=>k.terms.hunt&&k.terms.subject===n))return invalid("发榜人和被追索者不能冒名揭榜。");
  if(Object.hasOwn(w.sheets,n)) {
    if(!hearers(w,j).includes(n))return invalid("回帖人不在此地或另有任务，不能代签。");
  }else{
    if(!a.role||!a.motive)return invalid("陌生人没有留下身份来历。");
    w.sheets[n]={name:n,role:a.role,goal:a.motive,personality:a.motive,status:{location:j.origin},source:"悬赏榜来客"};
  }
  return n;
}
function act(w:Scene,j:Pact,action:PactCommand["action"],actor:string,extra:Partial<PactCommand>={}){
  return pactAction(w,{id:j.id,version:j.version,actor,action,...extra});
}
// 未跟随的接单人也从自己的位置出发，不能在一次更新中跑完全程。
function npcStep(w:Scene,j:Pact,a:PactReply){
  const t=j.terms,n=t.holder;
  if(!alive(w.sheets[n]))return invalid("接单人已失联。");
  if(a.decision==="breach")return act(w,j,"breach",n,{reason:a.say});
  if(a.decision==="wait")return j;
  if(j.trail?.joined&&!w.ext.partyMembers?.includes(n))return invalid("接榜人已离队，需要重新会合。");
  if(j.trail?.joined&&w.ext.journey)return invalid("请先处理途中的事情。");
  if(j.trail?.joined&&w.ext.places?.current)moveHunter(w,n,w.ext.places.current);
  if(t.freeform){
    try{
      const updated=act(w,j,"perform",n);
      a.say=updated.log.at(-1)?.line||"已按自由约定回应";
      return updated;
    }catch(e){
      if(!(e instanceof BoardError))throw e;
      a.say=e.message;
      return j;
    }
  }
  const pin=pactPin(j,n);
  if(!pin)return invalid("尚无可前往的地点。");
  if(j.trail?.joined&&at(w,n)!==pin.name&&!j.trail.result){a.say="跟随你同行，等到线索地点再核实。";return j}
  const from=at(w,n)||j.origin, to=pin.name;
  const routes=news(w).roads;
  if(from!==to&&!j.trail?.joined&&(!j.trail?.result||j.proof)){
    const p=w.ext.places;
    const tree=buildPlaceTree([...p?.known||[],from,to],p?.parents);
    let road=routes[j.id];
    if(!road||road.target!==to||road.from!==from){
      road=routes[j.id]={from,target:to,left:Math.max(2,estimateTravel(tree,from,to).steps)};
    }
    if(--road.left>0){
      a.say=(j.proof?"返程":"在途")+"，从"+from+"往"+to+"，还剩"+road.left+"程。";
      return j;
    }
    delete routes[j.id];
    const s=w.sheets[n];s.status={...s.status,location:to};s.location=to;
  }
  if(j.trail&&!j.proof&&!j.trail.result){
    a.say=hunterEncounter(w,j,to);
    if(!j.trail.result)return j;
  }
  const action=currentStep(j)==="proved"?"deliver":t.kind==="delivery"&&!j.picked?"pickup":"perform";
  try{
    const updated=act(w,j,action,n,{event:news(w).evidence[j.id]});
    a.say=updated.log.at(-1)?.line||"已抵达"+to;
    return updated;
  }
  catch(e){
    if(!(e instanceof BoardError))throw e;
    a.say="停在"+to+"。"+e.message;
    return j;
  }
}
export type ReplyPlan={a?:PactReply;id?:string;step?:string;automatic?:boolean;enemy?:Awaited<ReturnType<typeof decideRevenge>>};
export async function prepare(w:Scene,b:PactRequest):Promise<ReplyPlan>{
  if(b.action==="respond"){
    const j=current(w,b.id);
    if(!j||j.stage!=="draft"||!j.terms.holder||j.version!==b.version||j.agreed.length)
      return invalid("请重新查看草案。对方已答应的条款无需再问。");
    return {a:await decide(w,j.terms,"respond",j),id:j.id,step:"respond"};
  }
  if(b.action==="tick"){
    const j=nextJob(w,b.automatic);
    if(!j&&hostile(w))return {step:"enemy",automatic:b.automatic,enemy:await decideRevenge(w)};
    if(!j)return invalid("此刻没有新的进展，推进剧情后再来。");
    const step=due(w,j);
    if(!step||step==="expire"||step==="turned"||step==="stopped")return {id:j.id,step};
    // 已选出发的路程和已开始的交锋由世界时钟推进，抵达或交手后再问下一步。
    if(step==="route"&&j.trail&&(w.ext.pactNews?.roads[j.id]||j.trail.result&&!j.proof||
        j.trail.began!==undefined&&j.log.at(-1)?.action==="walk"))
      return {id:j.id,step,a:{decision:"walk",say:"按原定行动推进"}};
    return {id:j.id,step,a:await decide(w,j.terms,step,j)};
  }
  return {};
}
function applyReply(w:Scene,b:PactRequest,plan:ReplyPlan){
  const {a,step}=plan;
  let j=current(w,plan.id);
  if(!j)return invalid("约定已变动。");
  if(b.action==="tick"){
    if(nextJob(w,b.automatic)?.id!==j.id||due(w,j)!==step)return invalid("已有新的进展，请重读。");
    if(step==="expire")return act(w,j,"expire",j.terms.issuer);
    if(step==="stopped")return stopPursuit(w,j);
    if(step==="turned"){
      const broken=act(w,j,"breach",w.me,{reason:"向同行的接榜人出手"});
      leaveHunt(w,broken);
      return broken;
    }
  }
  if(!a)return invalid("尚未收到答复。");
  let n=step==="route"?j.terms.holder:other(j,w.me);
  if(step==="respond"){
    if(j.terms.witnesses?.some(n=>!observers(w).includes(n)))return invalid("见证人已经离场，请先修改草案。");
    if(a.decision==="agree")j=act(w,j,"agree",n);
    if(a.decision==="counter"){
      const t=j.terms;
      const reward=a.amount&&t.reward.kind==="money"?{...t.reward,amount:a.amount}:t.reward;
      const mode=t.exchange?t.mode:a.mode||t.mode;
      if(mode!==t.mode||reward!==t.reward)j=act(w,j,"revise",n,{terms:{...t,reward,mode}});
    }
  }else if(step==="public"){
    // 同一人连着嘲讽同一张榜不算新消息。保留他改口询价或接单的机会。
    const last=news(w).messages.filter(m=>m.id===plan.id).at(-1);
    if(j.terms.hunt&&a.decision==="mock"&&last?.kind==="mock"&&last.who===a.speaker?.trim()){
      news(w).turns[j.id]=windowOf(w);
      return j;
    }
    n=introduce(w,j,a);
    if(a.decision==="take")j=act(w,j,"take",n);
  }else if(step==="route"){
    j=npcStep(w,j,a);
  }else if(step==="settle"){
    if(a.decision==="pay")j=act(w,j,"pay",n);
    if(a.decision==="breach")j=act(w,j,"breach",n,{reason:a.say});
  }
  if(b.action==="tick")news(w).turns[j.id]=windowOf(w);
  message(w,j,a,n);
  return j;
}
export function issueRevenge(w:Scene,plan:ReplyPlan){
  const enemy=hostile(w),a=plan.enemy;
  if(!enemy||!a||enemy.name!==a.name||nextJob(w,plan.automatic))return invalid("局势已变，稍后再听消息。");
  news(w).turns["enemy/"+a.name]=String(dayOf(w));
  if(a.aim==="pass"||a.amount<1||a.amount>enemy.budget||!a.text)return;
  const order={find:"寻人",fight:"击败",kill:"追杀"}[a.aim];
  const t:PactTerms={title:order+" · "+w.me,issuer:a.name,holder:"",subject:w.me,
    kind:"deed",name:enemy.lead,parent:"",mode:"escrow",reward:{kind:"money",amount:a.amount},
    hunt:{source:"card",together:false,aim:a.aim},text:a.text,until:dayOf(w)+5};
  let job=pactAction(w,{actor:a.name,action:"draft",terms:t});
  bindTrail(w,job,true);
  job=act(w,job,"post",a.name);
  news(w).turns[job.id]=windowOf(w);
  return noteHunt(w,job,a.name+"悬赏"+a.amount+w.currency+"，请人"+order+"「"+w.me+"」。");
}
export function applyPact(w:Scene,b:PactRequest,plan:ReplyPlan){
  const action=b.action;
  const existing=current(w,b.id);
  if(existing?.trail?.incoming&&action!=="tick")return invalid("追索令属于对方，不能替他改约。");
  if(action==="inspect"||action==="lead"||action==="join"){
    const j=existing,h=j?.trail;
    if(!j||!h||j.version!==b.version||!activeHunt(j)||w.ext.journey||h.result||
       ![j.terms.holder,j.terms.issuer].includes(w.me))return invalid("请核对当前追索进度。");
    if(action==="join"&&j.stage!=="broken")return joinHunt(w,j);
    if(j.stage==="broken")return invalid("已经反目，不能再替对方安排追索。");
    if(action==="lead"){
      if(!b.to||!w.ext.places?.known?.includes(b.to)||b.to===h.lead)return invalid("请选择另一处已经发现的地点。");
      h.lead=b.to;delete h.identified;delete h.began;delete news(w).roads[j.id];
      return noteHunt(w,j,"新线索指向"+b.to+"，尚待核实。");
    }
    if(j.terms.holder!==w.me&&(!h.joined||!w.ext.partyMembers?.includes(j.terms.holder)))return invalid("接榜人尚未同行。");
    if(b.to==="assist"){
      if(!h.joined||!h.identified||h.identified!==w.ext.places?.current||!targetPresent(w,j,h.identified)||h.began!==undefined)
        return invalid("须先与接榜人在场核实目标。");
      h.began=w.round;
      return noteHunt(w,j,j.terms.holder+"已收到共同出手的请求，待下一步回应。");
    }
    return noteHunt(w,j,inspectTrail(w,j,w.ext.places?.current||""));
  }
  if(action==="interpret")return invalid("草案还没有提交。");
  let j:Pact;
  if(action==="tick"||action==="respond")j=applyReply(w,b,plan);
  else {
    const t=action==="draft"||action==="revise"?safeTerms(w,b):undefined;
    const old=current(w,b.id);
    if(action==="agree"&&(!old||!old.agreed.includes(other(old,w.me))))return invalid("对方还没同意这版。");
    if(action==="agree"&&old?.terms.witnesses?.some(n=>!observers(w).includes(n)))return invalid("见证人已经离场，请重新确认见证范围。");
    if(w.ext.journey&&["perform","pickup","deliver"].includes(action))return invalid("仍在路上，请先抵达。");
    j=pactAction(w,{action,id:b.id,version:b.version,requestId:b.requestId,actor:w.me,reason:b.reason,
      to:b.to,terms:t,pending:true,event:old?news(w).evidence[old.id]:undefined});
    if(action==="draft"&&b.publish&&!j.terms.holder){
      j=pactAction(w,{action:"post",id:j.id,version:j.version,actor:w.me});
    }
  }
  if(action==="draft"||action==="revise")bindTrail(w,j);
  if(j.terms.hunt?.together&&activeHunt(j)&&j.stage!=="broken"&&!j.trail?.joined&&
    (w.ext.partyMembers?.includes(j.terms.holder)||((w.ext.partyMembers?.length||0)<4&&cardPlace(w.sheets[j.terms.holder])===w.ext.places?.current&&!w.ext.journey)))joinHunt(w,j);
  if(j.trail?.joined&&!["active","proved"].includes(j.stage))leaveHunt(w,j);
  if(!j.terms.freeform&&["active","proved"].includes(currentStep(j))){
    const t=j.terms;
    const goals=[{id:j.id,title:t.title,name:t.name,parent:t.parent},...pins(w)];
    w.ext.places=registerPactPlaces(w.ext.places,goals);
  }
  return j;
}
