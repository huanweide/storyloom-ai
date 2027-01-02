import { BROTHEL_KEEPER } from "./brothel";
import { towerView } from "./rain-tower";
import { cityOfStop, rainPost } from "./workshop-presence";
import { workshopCity } from "./workshop-site";
import { captiveKnownBy } from "./captive-news";
import { bodyState } from "./body-state";
import {recordOathAction} from "./oath-consequences";
import { findCaptive, rememberCaptive } from "./captive";
import { normalizeEconomy } from "./economy";
import { applyRelationDelta, seedRelationState } from "./relation-state";
import { normalizeShopRegistry, resolveActiveManager } from "./shop-registry";
import { StateWriteError } from "./state-write";
import { visitTime, visitView } from "./town-visit";
import type { GameItem } from "./types";
import { adjustCurrencyItem, migrateLegacyEconomyToItems, mirrorWalletFromItems } from "./unified-inventory";
import { appendEvent } from "./world-memory";

type Rec = Record<string, any>;
type Market = { session?: string; round?: number; sheets: Rec; items: GameItem[]; ext: Rec; me: string };
type Offer = { id: string; name: string; buyer: string; price: number };

// 按身份的赎身价值与本事估价，畏惧、伤害和交易次数均不加价。
function appraisal(card: Rec) {
  const identity = [card.role, card.title, card.castOrigin, card.background].join(" ");
  const rank = /世子|皇子|公主|郡主|宗主|教主|王爷|掌门|帝王/.test(identity) ? 900
    : /少主|长老|将军|城主|家主|公子|千金|统领/.test(identity) ? 450 : 0;
  const skill = /宗师|金丹|元婴|化神|炼虚|合体|大乘|渡劫|陆地神仙/.test(String(card.realm || "")) ? 400
    : card.realm ? 120 : 0;
  return {price:360 + rank + skill, risk:(rank===900?3:rank===450?2:0)+(skill===400?1:0)};
}

export function captivePrice(card: Rec): number {
  return appraisal(card).price;
}

function available(s: Rec | undefined) {
  return s && !s.dead && s.alive !== false && !s.status?.dead && !s.relationState?.dead &&
    !s.imprisoned && !s.relationState?.imprisoned;
}


const routes={
  blackmarket:"黑市 · 黑门暗铺或牙行",
  brothel:"青楼 · 花厅",
  rain:"青楼 · 上楼见听雨楼楼主，须获准入内",
};
type Venue=keyof typeof routes;
export type CaptiveQuote={venue:Venue;buyer:string;price:number;reason:string;available:boolean};
const venues=Object.keys(routes) as Venue[];

function mayReceive(p:Rec|undefined){
  return !!p && available(p) && !p.battleCaptive && !bodyState(p).unconscious &&
    !p.status?.imprisoned && !p.captive && !p.absent && !p.missing && !p.away &&
    !p.status?.missing && !p.status?.away && !p.unavailable && !p.sleeping && !p.travelling;
}

// 只认这一次实际见到的掌柜。听雨楼沿用上楼的本次通行与获准会见记录。
function counter(c:Market):{venue:Venue;buyer:string}|undefined {
  const {sheets,items,ext,me}=c;
  const battle=ext.battleMemory?.current;
  const room=ext.townVisit?.venue;
  if(!["blackmarket","brothel"].includes(room) || ext.journey || (battle && !battle.result) || !mayReceive(sheets[me]))return;
  const at=visitView(ext,me,sheets,items);
  const {v,entry,closed,watch}=at;
  if(v.venue!==room || closed || entry.outside || entry.infiltrated || watch.held || watch.guard || v.night.scene)return;
  const contact=(venue:Venue,buyer?:string)=>{
    if(!buyer || buyer===me || !mayReceive(sheets[buyer]) || at.sleeping.includes(buyer))return;
    return {venue,buyer};
  };
  if(room==="blackmarket"){
    if(ext.brothel?.entered || !["black","slave"].includes(v.room))return;
    const manager=resolveActiveManager(normalizeShopRegistry(ext.shopRegistry).black,sheets);
    const keeper=sheets[manager.managerName];
    const city=workshopCity(ext);
    const places=[keeper?.city,keeper?.place,keeper?.location,keeper?.status?.location].filter(Boolean);
    if(places.some(p=>![city,"黑市","黑门","牙行","黑门暗铺","奴隶市场"].includes(cityOfStop(c,p))))return;
    if(!manager.vacant)return contact("blackmarket",manager.managerName);
    return;
  }
  if(!ext.brothel?.entered || v.room!==ext.brothel.room)return;
  const tower=towerView({...c,session:c.session||"",round:c.round??0});
  if(tower?.place==="upper" && tower.upper?.audience && c.session){
    const host=tower.upper.office?.court.find(x=>x.art==="shenzhaowei");
    if(!host)return;
    const buyer=sheets[host.name];
    if(buyer?.office?.owner || rainPost(c,host.name,workshopCity(ext)))return contact("rain",host.name);
  }
  const keeper=sheets[BROTHEL_KEEPER];
  if(keeper?.origin!=="brothel-seed" && !/青楼掌事|青楼掌柜/.test(keeper?.role||""))return;
  if(tower?.place==="floor" && v.room==="hall" && at.people.includes(BROTHEL_KEEPER) &&
     rainPost(c,BROTHEL_KEEPER,workshopCity(ext)))return contact("brothel",BROTHEL_KEEPER);
}

// 先问后卖会留目击记录。当事人、当前掌柜都不重复计作外泄，避免两次操作之间平白改价。
function quote(c:Market,venue:Venue,buyer:string,card:Rec,name:string):CaptiveQuote {
  const person=c.sheets[buyer];
  const refusal=(reason:string)=>({venue,buyer,reason,price:0,available:false});
  const {price:base,risk}=appraisal(card);
  const known=captiveKnownBy(card,c.ext.npcEvents).filter(n=>![name,buyer,c.me,card.battleCaptive.alias].includes(n));
  const style=[person.personality,person.motif,person.traits].join(" ");
  const faction=person.faction && !/^(无|未知|未详|散修|无门无派)$/.test(person.faction) && person.faction===card.faction;
  if(faction)return refusal("这是我自家门里的人，这笔买卖我不接。");
  const caution=/胆小|怕事|谨慎|怕惹|畏首|保守/.test(style.replace(/不怕事/g,""));
  const daring=/胆大|贪婪|逐利|好赌|冒险|不怕事|敢接/.test(style);
  const capacity=({blackmarket:5,brothel:2,rain:6}[venue])+(caution?-2:daring?1:0);
  const danger=risk+Math.min(known.length,4);
  if(danger>capacity) {
    if(known.length>=2)return refusal("这事已经传开了，接手就得防着人来堵门。我不收。");
    if(risk>1)return refusal("这人的来头太大，我这间铺子担不起背后的追索。");
    return refusal("我手下没人看得住他，这笔钱我不挣。");
  }
  const rate={blackmarket:100,brothel:75,rain:90}[venue]-Math.min(known.length,4)*5;
  const price=Math.max(1,Math.floor(base*rate/100));
  return {venue,buyer,price,available:true,reason:known.length?"外头已经有人知情，我得留一笔看守的钱。":"我可以接手，一手交钱，一手交人。"};
}

export function captiveQuotes(c:Market,id:string):CaptiveQuote[]{
  const hit=findCaptive(c.sheets,c.items,c.me,id);
  if(!hit || !available(hit.card) || hit.card.forSale)return [];
  const local=counter(c);
  return venues.map(venue=>{
    if(local?.venue===venue && local.buyer!==hit.name)return quote(c,venue,local.buyer,hit.card,hit.name);
    return {venue,buyer:"",price:0,available:false,reason:routes[venue]+"。需与在场掌柜当面谈。"};
  });
}

// 旧货架只展示当地愿接手的黑市掌柜，不把内楼买家暴露在其他店铺。
export function captiveOffers(c: Market): Offer[] {
  if(c.ext.townVisit?.venue!=="blackmarket" || !c.items.some(i=>i?.captiveId && i.owner===c.me))return [];
  const local=counter(c);
  if(local?.venue!=="blackmarket")return [];
  const offers: Offer[]=[];
  for(const item of c.items){
    const id=item?.captiveId;
    if(!id || item.owner!==c.me)continue;
    const hit=findCaptive(c.sheets,c.items,c.me,id);
    if(!hit || !available(hit.card) || hit.card.forSale || hit.name===local.buyer)continue;
    const q=quote(c,local.venue,local.buyer,hit.card,hit.name);
    const receipt=hit.card.battleCaptive.quote;
    if(q.available && receipt && receipt.venue==="blackmarket" && receipt.buyer===q.buyer && receipt.price===q.price &&
       c.session && receipt.sessionId===c.session && receipt.round===c.round)offers.push({id,name:hit.name,buyer:q.buyer,price:q.price});
  }
  return offers;
}

// 在会话和人物共用的事务内重新询价。客户端报价仅供核对，不能指定收款人或成交价。
export function settleCaptiveSale(c: Market, order: Rec, round: number, world: string) {
  const { sheets, items, ext, me } = c;
  const id=order.id;
  const venue=order.venue===undefined?"blackmarket":order.venue;
  // 旧货架只接受黑市交割，楼内买卖必须经带会话身份的当面询价入口。
  if(venue!=="blackmarket" && !c.session)throw new StateWriteError("请重新当面询价。",409);
  const offer=captiveQuotes({...c,round},id).find(q=>q.venue===venue && q.available);
  if (!offer) throw new StateWriteError("此处没有能接手的人，请重新当面询价。", 409);
  const { buyer,price }=offer;
  if (order.price !== price || order.buyer !== buyer) throw new StateWriteError("买家或出价已变，请重新核对。", 409);
  const { card,item,name }=findCaptive(sheets,items,me,id)!;
  const econ = normalizeEconomy(ext.economy, world);
  const { amount, currency } = econ.wallet;
  const bag = migrateLegacyEconomyToItems({ items, meName:me, currencyName:currency, legacyWalletAmount:amount, round });
  const gain = adjustCurrencyItem(bag.items, me, currency, price, round);
  if (!gain.ok || !Number.isSafeInteger(gain.balance)) throw new StateWriteError("钱袋无法入账。", 409);

  recordOathAction({sheets,ext,me,name,round},"sell",[buyer]);
  const people = [me,name,buyer];
  const line = me + "在" + ({blackmarket:"黑市",brothel:"青楼花厅",rain:"听雨楼"}[offer.venue]) + "以" + price + currency + "将受缚的" + name + "交卖给" + buyer + "，由" + buyer + "接押。";
  const cap = card.battleCaptive;
  cap.holder = buyer;
  cap.witnesses = people;
  cap.identified = true;
  delete cap.draft;
  delete cap.quote;
  delete cap.captureEvent;
  delete cap.pursuedBy;
  delete cap.pursuit;
  delete cap.newsEvents;
  item.owner = buyer;
  item.bound = buyer;
  item.hidden = true;
  card.relationState = applyRelationDelta(seedRelationState({existing:card.relationState}),
    { fear:10, trust:-30, affection:-20 }, line).next;
  rememberCaptive(card, round, line);
  const npcEvents = appendEvent(ext.npcEvents, {
    line, kind:"trade", who:people, knownBy:people, round, weight:"notable", action:"转卖", target:name,
  });
  const wallet = mirrorWalletFromItems(gain.items, me, currency);
  return {
    items:gain.items, msg:buyer + "接走了" + name + "。收讫 " + price + " " + currency + "。",
    patch:{...visitTime(ext,1), economy:{...econ,wallet}, npcEvents},
  };
}
