import type { Book } from "./field-district";
import type { Field } from "./field-story";
import type { Life } from "./field-life";
import type { CraftContext, Shop } from "./workshop";
import type { GameItem } from "./types";
import { releaseCraft, setCraftWorn } from "./workshop-gear";
import { visibleWorkshopOutfit } from "./workshop-visible";
import { normalizeEconomy } from "./economy";
import { workshopCity } from "./workshop-site";
import { isSelfOwner } from "./trade-bag";
import { purse, setPurse } from "./trade-wallet";
import {marketMaskOf} from "./mask-catalog";
import { faceName, instant, originate, tell } from "./tidings-network";
import { splitTradeUnit, validTradeLot } from "./trade-unit";
import { ledgerOf } from "./caravan-ledger";
import { appendEvent } from "./world-memory";

export type Goods=GameItem&{sceneKey?:string};
export type Dealer={
  id:string; name:string; role:string; life?:Life; home?:Field; index?:number;
};
export type Stall={city:string;place:string;field?:Field;at?:number};
const publicSlots=new Set(["held","armor","outer","top","bottom","shoes","accessory"]);
const privateText=/里衣|亵衣|亵裤|内衣|内裤|贴身|肚兜|胸衣|\b(?:wf|rd|field|order|design):|[<>|\n\r]/iu;
export const vendor=(p:Dealer)=>/商人|行商|商贾|客商|商旅|商贩|商队|货郎|掌柜|牙人|商会|铺主|掮客/.test(p.role);
export const citizen=(c:CraftContext,id:string):Dealer=>({id,name:faceName(c,id),role:String(c.sheets[id]?.role||"")});
/** 蒙面影响旁人听到的称呼，不改本人的身份、职业和账本。 */
export function tradeFace<P extends {name:string;role:string}>(person:P,sheet?:Life["sheet"]){
  if(marketMaskOf(sheet)?.worn)return {...person,name:"蒙面客",role:"过客"};
  return /蒙面|覆面/.test(person.role)?{...person,role:person.role.replace(/(?:蒙面|覆面)的?/g,"")||"旅人"}:person;
}
export function traveler(f:Field,i:number):Dealer{
  const life=f.actors[i].life!;
  const p=f.w.people[i];
  return {id:life.id,name:tradeFace(p,life.sheet).name,role:p.role.replace(/(?:蒙面|覆面)的?/g,""),life,home:f,index:i};
}
function sheet(c:CraftContext,d:Dealer):Record<string,any>{
  return d.life?.sheet||c.sheets[d.id]||{};
}
function outfit(c:CraftContext,d:Dealer,s:Record<string,any>){
  if(d.life)d.life.sheet=s;
  else c.sheets[d.id]=s;
}
export function money(c:CraftContext,d:Dealer){
  if(!d.life)return purse(c,d.id);
  if(Object.hasOwn(c.sheets,d.id)||d.life.id!==d.id||d.life.currency!==normalizeEconomy(c.ext.economy).wallet.currency||
    !Number.isSafeInteger(d.life.cash)||d.life.cash<0)return null;
  return d.life.cash;
}
function credit(c:CraftContext,d:Dealer,value:number,line:string){
  if(d.life)d.life.cash=value;
  else setPurse(c,d.id,value,line);
}
export function carries(c:CraftContext,d:Dealer,i:Goods){
  if(d.life)return i.owner===d.id&&(i.sceneKey?!i.residentId||i.residentId===d.id:i.residentId===d.id);
  if(i.residentId)return false;
  return d.id===c.me?isSelfOwner(i.owner,[c.me]):i.owner===d.id;
}
export function tag(i:Goods){
  return i.craft?.id||i.sceneKey||i.tradeLot||"lot/"+i.name+"/"+i.acquiredRound;
}
function source(book:Book,i:Goods){
  if(!i.sceneKey)return;
  const list=book.areas.flatMap(a=>a.fields.flatMap(f=>f.objects.flatMap((o,k)=>f.id+"."+k===i.sceneKey?[{o,f,k}]:[])));
  return list.length===1?list[0]:undefined;
}
/** 全行囊核唯一性。先筛物主再查重号，会把异主冲突误认成两件真货。 */
export function transferable(b:Book,c:CraftContext,d:Dealer,i:Goods){
  if(!carries(c,d,i)||i.studyPiece?.dosed||i.hidden||i.damaged||i.bound||i.manorTitle||!i.name||i.name.length>40||privateText.test(i.name)||
      i.name===normalizeEconomy(c.ext.economy).wallet.currency||!Number.isSafeInteger(i.quantity)||i.quantity<1||
      ["currency","quest","title","deed"].includes(i.category)||i.source==="传闻")return false;
  if (!validTradeLot(c.items,i))return false;
  const craft=i.craft;
  if(craft){
    const made=i.studyPiece?.id===craft.id && /^wf:study:[^\s<>|]+:\d+$/.test(craft.id) &&
      craft.recipe==="design:study:"+i.studyPiece.kind && ["metal","cloth"].includes(i.studyPiece.kind);
    if(i.sceneKey||(!made && !/^wf:[1-9]\d*$/.test(craft.id))||!publicSlots.has(craft.slot)||!Number.isFinite(craft.durability)||
       craft.durability<=0||craft.resale||i.quantity!==1||!Array.isArray(craft.history)||
       c.items.filter(x=>x.craft?.id===craft.id).length!==1)return false;
    if(c.ext.workshops?.shops?.some((s:Shop)=>s.market?.onShelf.includes(craft.id)||s.orders.some(o=>o.finished?.craft.id===craft.id)))return false;
    const worn=sheet(c,d).attire?.worn?.[craft.slot];
    if(i.equipped||worn?.itemId===craft.id){
      if(worn?.itemId!==craft.id||worn?.state!=="worn"||i.equipped===false)return false;
      if(d.id!==c.me&&!visibleWorkshopOutfit({me:d.id,items:c.items,sheets:{[d.id]:sheet(c,d)}}).some(x=>x.slot===craft.slot&&x.name===i.name))return false;
    }
    return true;
  }
  if(i.sceneKey){
    const x=source(b,i);
    return !!x&&i.quantity===1&&!x.o.lost&&!x.o.hidden&&x.o.owner===i.owner&&x.f.w.things[x.k].name===i.name&&
      c.items.filter((row:Goods)=>row.sceneKey===i.sceneKey).length===1;
  }
  return !i.equipped&&["consumable","material","other","resource"].includes(i.category);
}

export function wants(c:CraftContext,p:Dealer,item:Goods){
  if(p.id===c.me)return true;
  if(item.craft&&c.items.some(x=>x.owner===p.id&&x.craft?.recipe===item.craft!.recipe&&!x.damaged))return false;
  if(vendor(p))return true;
  if(item.craft){
    const slot=item.craft.slot;
    if(sheet(c,p).attire?.worn?.[slot]?.itemId)return false;
    if(["held","armor"].includes(slot))return /护卫|兵|镖|刀|剑|武|匠|铸|侠|猎|门人|弟子|巡|捕快|军|守卫/.test(p.role)||
      Number(sheet(c,p).needs?.risk)>55;
    return true;
  }
  if(item.sceneKey)return true;
  if(/医|药/.test(p.role))return /药|草|参|芝|花|药|叶|根/.test(item.name);
  return /匠|铁|裁缝|织|锻|铸/.test(p.role)&&/铁|铜|布|银矿|木|皮|丝|炭|铜矿/.test(item.name);
}
export function forSale(b:Book,c:CraftContext,p:Dealer,i:Goods){
  if(!transferable(b,c,p,i))return false;
  if(p.id===c.me)return true;
  if(sheet(c,p).refuseTrade)return false;
  if(i.sceneKey){
    const origin=source(b,i);
    return !!origin&&(origin.o.price>0||vendor(p)&&p.home?.id!==origin.f.id);
  }
  return vendor(p)||(!i.equipped&&!!i.craft&&i.craft.maker===p.id&&/匠|铸|裁缝|织/.test(p.role));
}
export function quote(b:Book,i:Goods,playerSelling:boolean){
  const marked=source(b,i)?.o.price||0;
  if(marked>0&&!playerSelling)return marked;
  const value=i.price??(i.craft?12:i.sceneKey?8:3);
  if(!Number.isSafeInteger(value)||value<1||value>1000000)return 0;
  return Math.max(1,playerSelling?Math.floor(value*0.8):Math.ceil(value*1.2));
}
const fail=():never=>{throw Error("人、货或钱袋已经有变，这笔没有成交。")};
export function exchange(b:Book,c:CraftContext,where:Stall,seller:Dealer,buyer:Dealer,item:Goods,cost:number){
  if(seller.id===buyer.id||!c.items.includes(item)||!transferable(b,c,seller,item)||!Number.isSafeInteger(cost)||cost<0)return fail();
  if(cost>0&&(!forSale(b,c,seller,item)||!wants(c,buyer,item)||quote(b,item,seller.id===c.me)!==cost))return fail();
  const a=money(c,seller),z=money(c,buyer),currency=normalizeEconomy(c.ext.economy).wallet.currency;
  if(a==null||z==null||z<cost||!Number.isSafeInteger(a+cost))return fail();
  const price=cost?"，付了"+cost+currency:"";
  const line=cost?buyer.name+"从"+seller.name+"手中买下「"+item.name+"」"+price+"。":seller.name+"把「"+item.name+"」交给了"+buyer.name+"。";
  const origin=source(b,item);
  const net=ledgerOf(c);
  if(net.serial>=Number.MAX_SAFE_INTEGER)return fail();
  if(cost>0){
    // 钱袋同步可能重建货币行。先核双方余额，玩家侧写入失败就不能动另一人的账。
    if(buyer.id===c.me){credit(c,buyer,z-cost,line);credit(c,seller,a+cost,line)}
    else {credit(c,seller,a+cost,line);credit(c,buyer,z-cost,line)}
  }
  const row=splitTradeUnit(c.items,item,"lot",net.serial+1);
  const id=tag(row);
  if(row.craft){
    outfit(c,seller,releaseCraft(sheet(c,seller),row));
    row.craft.history=[...row.craft.history,line].slice(-40);
  }
  row.owner=buyer.id;
  row.from=seller.name;
  row.fromRound=c.round;
  row.acquiredRound=c.round;
  row.equipped=false;
  delete row.to;
  if(buyer.life&&!row.sceneKey)row.residentId=buyer.id;
  else delete row.residentId;
  if(row.craft&&buyer.id!==c.me&&!sheet(c,buyer).attire?.worn?.[row.craft.slot]){
    outfit(c,buyer,setCraftWorn(sheet(c,buyer),row,true));
    row.equipped=true;
  }
  if(origin){
    const {f,o,k}=origin;
    o.owner=buyer.id;o.hidden=false;o.price=0;
    if(buyer.id===c.me||buyer.home===f)delete o.carrier;
    else o.carrier=buyer.id;
    o.at=where.field?.id===f.id&&(buyer.home?.id===f.id||buyer.id===c.me)?where.at??-1:-1;
    o.trail=[...o.trail,line].slice(-5);
    if(buyer.id===c.me||seller.id===c.me)(f.witnessed??={})[k]={owner:buyer.id};
  }
  const serial=++net.serial,at=instant(c);
  net.trades=[...net.trades,{serial,at,city:where.city,place:where.place,item:id,name:item.name,from:seller.id,to:buyer.id,price:cost,currency}].slice(-120);
  for(const d of [seller,buyer]){
    if(d.life)d.life.memory=[...d.life.memory,{you:"",said:line}].slice(-8);
  }
  const area=b.areas.find(a=>a.key===workshopCity(c.ext));
  if(where.field&&area?.fields[area.active]===where.field&&where.field.site==="p"+where.at){
    where.field.log.push({site:where.field.site,who:"",line,to:""});
    where.field.log=where.field.log.slice(-60);
  }
  const people=[seller.id,buyer.id];
  const speaker=seller.id===c.me?buyer:seller,listener=speaker===buyer?seller:buyer;
  const r=originate(c,{actor:speaker.id,voice:speaker.name,city:where.city,place:where.place,event:"barter/"+serial,open:true,
    claim:line,target:{kind:"goods",name:item.name,id}});
  tell(c,r,speaker.id,listener.id,{kind:"witness",voice:speaker.name,open:true});
  if(people.includes(c.me)){
    // 真名留给物权账；当面记忆只用彼此能认出的称呼。
    const [actor,other]=seller.id===c.me?[seller,buyer]:[buyer,seller];
    const parties=[actor.name,other.name];
    c.ext.npcEvents=appendEvent(c.ext.npcEvents,{line,kind:"panel",weight:"minor",round:c.round,
      who:parties,knownBy:parties,source:"panel",turnId:null,seed:serial,
      action:cost?"trade":"gift",target:other.name,outcome:"completed"});
  }
  return line;
}
