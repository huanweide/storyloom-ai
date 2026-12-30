import { clockIndex, normalizeClock } from "./world-clock";
import { credibility, siteFinding, station } from "./tidings-traces";
import { sellToResident, shelfOffer } from "./workshop-market";
import { normalizeEconomy } from "./economy";
import { rainPost, workshopLocal } from "./workshop-presence";
import { workshopCity } from "./workshop-site";
import { streetAlive } from "./town-residents";
import type { CraftContext, Shop, WorkshopBook } from "./workshop";
import { actionable, arrival, canRetell, faceName, heard, instant, ledger, originate, reach, speech, tell, type Word, type Errand } from "./tidings-network";

const valid=(c:CraftContext,n:string)=>{
  const a=Object.hasOwn(c.sheets,n)&&c.sheets[n];
  return !!a&&streetAlive(a)&&!a.trainingState?.fainted&&!a.away&&!a.missing&&!a.travelling&&!a.imprisoned&&!a.relationState?.imprisoned;
};
const about=(c:CraftContext,word:Word)=>{
  const shop=word.target?.shop;
  return (c.ext.workshops as WorkshopBook|undefined)?.shops.find(x=>x.city===word.city&&x.kind===shop&&x.keeper===word.target?.keeper);
};
export const inTown=(c:CraftContext,n:string,city:string,day=normalizeClock(c.ext.clock).day)=>{
  if(!valid(c,n))return false;
  return workshopLocal(c,{kind:"sword",city,keeper:""},n,day);
};
const uniqueQueue=(c:CraftContext,j:Errand)=>{
  const net=ledger(c);
  if(net.jobs.length>=80||net.jobs.some(k=>k.key===j.key&&k.who===j.who&&k.to===j.to&&k.kind===j.kind))return false;
  net.jobs.push(j);return true;
};
export function sendOn(c:CraftContext,r:Word,from:string,to:string,at=instant(c)){
  if(!heard(r,from)||heard(r,to)||!canRetell(r,from,at)||!valid(c,to))return false;
  return uniqueQueue(c,{key:r.key,who:from,kind:"carry",to,at,due:at+2,city:r.city});
}
/** 先在真实货架留下痕迹。认识铺主的搬运人、常客才有机会收到口信。 */
export function captureShelf(c:CraftContext,shop:Shop,day:number){
  const market=shop.market;
  if(!market||!valid(c,shop.keeper))return;
  const place=shop.kind==="sword"?"锻造坊":"制衣坊";
  for(const id of market.onShelf){
    const offer=shelfOffer(c,shop,id,day);
    if(!offer)continue;
    const item=offer.item;
    const at=clockIndex({day:item.craft.day,period:0});
    const event="made:"+id;
    if(c.ext.tidings?.records.some((r:Word)=>r.event===event))continue;
    const label=faceName(c,shop.keeper);
    const r=originate(c,{event,actor:shop.keeper,voice:label,claim:place+"刚挂出一件新货。「"+item.name+"」还在架子上。",city:shop.city,place,open:true,at,
      target:{kind:"shelf",id,name:item.name,keeper:shop.keeper,shop:shop.kind}});
    const contact=Object.keys(c.sheets).find(n=>{
      const a=c.sheets[n];
      return n!==shop.keeper&&n!==c.me&&inTown(c,n,shop.city,day)&&
       (/脚夫|搬运|船工|牙人|行商|跑堂|货郎/.test(a.role||"")||a.relations?.[shop.keeper]?.level>0);
    });
    if(contact)sendOn(c,r,shop.keeper,contact,at);
  }
}
export function profile(c:CraftContext,n:string) {
  const a=c.sheets[n]||{};
  const role=String(a.role||"");
  const trade=/掮客|掌柜|商人|商贾|行商|货郎|牙人|账房|楼主|掌事|镖|帮主|商会|长老/.test(role);
  const artisan=/匠|铸|锻|裁缝|制衣|织工/.test(role)||!!a.craftPost;
  const contacts=Object.keys(a.relations||{}).filter(k=>valid(c,k)&&k!==n&&Number(a.relations[k]?.level??a.relations[k])>0);
  const judge=Math.max(artisan?2:0,/大师|宗师|鉴|大匠|神匠/.test(role)?3:0,Math.min(3,Math.floor((Number(a.knowledge)||0)/30)));
  const dispatch=trade||contacts.length>1||/地头蛇|帮众|差役|家主|掌门|家臣|司事|首领/.test(role);
  const appetite=trade?3:/护卫|刀客|剑|猎户|军|捕快/.test(role)?2:1;
  return {trade,artisan,judge,dispatch,appetite,contacts};
}
export function actOnNews(c:CraftContext,r:Word,who:string,kind:"check"|"seek"){
  if(!actionable(r,who,instant(c))||!valid(c,who)||who===c.me||who===r.target?.keeper)return false;
  const at=instant(c), day=normalizeClock(c.ext.clock).day;
  const here=inTown(c,who,r.city,day);
  const p=profile(c,who);
  const risk=/封山|凶险|埋伏|伏兵|截杀|陷阱/.test(speech(r,who))?3:0;
  const source=arrival(r,who,at)?.from;
  if(kind==="seek"&&(p.appetite<=risk||source&&credibility(c,r,who,source)<1))return false;
  // 异地得有真正在当地、愿意接手的熟人。没人接应的委托不先扣钱。
  const proxy=!here&&p.dispatch?p.contacts.find(n=>n!==c.me&&n!==r.target?.keeper&&inTown(c,n,r.city,day)):undefined;
  if(!here&&!proxy)return false;
  const wait=here?(p.dispatch?2:3):8;
  return uniqueQueue(c,{key:r.key,who,kind,at,...(proxy?{to:proxy}:{}),due:at+wait,city:workshopCity(c.ext)});
}
function inspect(c:CraftContext,r:Word,day:number){
  const t=r.target,shop=about(c,r);
  if(!t)return "沿着这句话问了一圈，没人拿得出实物。";
  if(t.kind==="shelf"&&shop){
    const row=shelfOffer(c,shop,t.id,day);
    if(row&&row.item.name===t.name)return "架上有「"+t.name+"」，价签写着"+row.price+normalizeEconomy(c.ext.economy).wallet.currency+"。";
    return "那处货架已经空了，没见到原来那件「"+t.name+"」。";
  }
  if(t.kind==="person")return inTown(c,t.id,r.city,day)?"有人在这儿见过"+faceName(c,t.id)+"。":"在那里没找到这个人。";
  if(t.kind==="site")return siteFinding(c,r);
  if(t.kind==="goods"&&t.keeper){
    if(!inTown(c,t.keeper,r.city,day))return "店家出门了，这趟没问到。";
    const onHand=c.items.some(i=>i.name===t.name&&i.owner===t.keeper&&!i.damaged&&!i.hidden&&!i.bound&&i.quantity>0);
    return onHand?"铺子还摆得出「"+t.name+"」。":"问过店里，现下没有「"+t.name+"」摆出来。";
  }
  if(t.kind==="sale")return "原先摆货的地方已经换了样。";
  if(t.kind==="goods"||t.kind==="held")return "附近的人各执一词，没能查清这件货的下落。";
  return "问了一圈，眼下还没碰到亲历的人。";
}
export function investigate(c:CraftContext,r:Word,place:string) {
  if(!actionable(r,c.me,instant(c)))throw Error("没听清这件事的细节。");
  const shop=about(c,r);
  const atWorkshop=shop&&c.ext.townVisit?.venue==="merchant-street"&&c.ext.townVisit.room===shop.kind;
  if(r.city!==workshopCity(c.ext)||!(atWorkshop||r.place===place||r.place===c.ext.places?.current||r.place===r.city&&r.target?.kind==="person"))return "眼下站的地方与那人口中的去处对不上。";
  const {day}=normalizeClock(c.ext.clock);
  const result=inspect(c,r,day);
  const e=arrival(r,c.me);
  if(e)e.via=result;
  return result;
}
function pass(c:CraftContext,r:Word,job:Errand,day:number){
  const n=job.to;
  if(!n||heard(r,n)||!canRetell(r,job.who,job.at)||!inTown(c,n,r.city,day))return;
  if(!job.who.startsWith("field:")&&!inTown(c,job.who,r.city,day))return;
  const voice=job.who===r.actor?r.voice:faceName(c,job.who);
  const words=speech(r,job.who);
  const said=job.who===r.actor?words:"听人提过，"+words.slice(0,135);
  tell(c,r,job.who,n,{kind:"relay",voice,said,open:true,at:job.due});
  // 只沿关系或真实来往再走一程，不能因为楼层高就自动学会。
  if(reach(r)>=6)return;
  const card=c.sheets[n],contacts=profile(c,n).contacts;
  const next=Object.keys(c.sheets).find(name=>{
    const role=c.sheets[name]?.role||"";
    const staff=rainPost(c,name,r.city)&&c.sheets[name]?.origin!=="rain-inner"&&/^(?:青楼[ ·]*)?(掌事|账房|茶房|小婢)$/.test(role);
    const access=contacts.includes(name)||
      (card.rain?.visits>0&&staff)||
      (card.craftPost&&/行商|跑堂|伙计/.test(role))||
      (rainPost(c,n,r.city)&&card.origin!=="rain-inner"&&/掌事|账房|小婢/.test(card.role||"")&&staff);
    return name!==c.me&&!heard(r,name)&&access&&inTown(c,name,r.city,day);
  });
  if(next)sendOn(c,r,n,next,job.due);
}
export function advanceTidings(c:CraftContext,until=instant(c)){
  const net=c.ext.tidings as ReturnType<typeof ledger>|undefined;
  if(!net?.jobs?.length)return false;
  let changed=false;
  for(let i=0;i<96;i++){
    const next=net.jobs.filter(j=>j.due<=until).sort((a,b)=>a.due-b.due).at(0);
    if(!next)break;
    net.jobs.splice(net.jobs.indexOf(next),1);
    changed=true;
    const {who,due}=next;
    const r=net.records.find(w=>w.key===next.key);
    if(!r)continue;
    const day=Math.floor(due/4)+1;
    if(next.kind==="carry"){pass(c,r,next,day);continue}
    if(!valid(c,who)||!actionable(r,who,next.at))continue;
    if(next.kind==="report"){
      if(next.result&&next.to===c.me&&next.city===workshopCity(c.ext)){
        const result=originate(c,{actor:who,voice:faceName(c,who),claim:next.result,city:r.city,place:r.place,open:false,at:due});
        tell(c,result,who,c.me,{kind:"report",at:due,open:false});
      }else if(next.to===c.me && next.due-next.at<32)uniqueQueue(c,{...next,due:due+4});
      continue;
    }
    const investigator=next.to||who;
    if(!inTown(c,investigator,r.city,day))continue;
    if(investigator!==who&&!heard(r,investigator))
      tell(c,r,who,investigator,{kind:"relay",at:due,open:false});
    if(!actionable(r,investigator,due))continue;
    const shop=about(c,r);
    const sale=next.kind==="seek"&&shop&&r.target?.kind==="shelf"&&
      sellToResident(c,shop,r.target.id,investigator,day);
    const posted=next.kind==="seek"&&station(c,r,investigator,due);
    let result=posted||inspect(c,r,day);
    if(sale&&shop&&r.target){
      result="我赶到"+r.place+"，买下了「"+r.target.name+"」。";
      shop.news=faceName(c,investigator)+"买走了「"+r.target.name+"」，原来挂它的地方只剩个空钩。";
      if(c.ext.workshops)c.ext.workshops.revision++;
    }
    const seen=originate(c,{event:sale?"sale:"+r.target!.id:"look:"+r.key+":"+due,actor:investigator,voice:faceName(c,investigator),claim:result,city:r.city,place:r.place,open:false,at:due});
    if(investigator!==who)tell(c,seen,investigator,who,{kind:"report",at:due,open:false});
    if(next.kind==="check")uniqueQueue(c,{key:seen.key,who,at:due,due:due+2,kind:"report",to:c.me,result,city:next.city});
  }
  return changed;
}
