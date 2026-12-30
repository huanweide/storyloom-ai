import { ordinaryGiftQuantity } from "./manuscript";
import { normalizeEconomy } from "./economy";
import { observedIdentity } from "./night-identity";
import { isSelfOwner } from "./trade-bag";
import { pay } from "./trade-wallet";
import { splitTradeUnit, validTradeLot } from "./trade-unit";
import type { GameItem } from "./types";
import type { CraftContext } from "./workshop";
import { isCurrencyItem } from "./unified-inventory";

function available(items:GameItem[],i:GameItem,me:string,currency:string){
  if(!ordinaryGiftQuantity(i,me) || typeof i.name!=="string" || !i.name.trim() ||
     i.name.trim().length>60 || isCurrencyItem(i,currency) || i.hidden || i.bound || i.equipped ||
     i.damaged || i.manorTitle || i.residentId || i.craft || "cityRelic" in i || "sceneKey" in i ||
     ["title","deed","quest"].includes(i.category))return false;
  return validTradeLot(items,i);
}

export function listGifts(items:GameItem[],me:string,currency:string) {
  return [...new Set(items.filter(i=>available(items,i,me,currency)).map(i=>i.name.trim()))].slice(0,30);
}

// 只在对方接下礼物后调用，钱袋、双方行囊与卡片由同一次会话事务提交。
export function deliverGift(c:CraftContext,to:string,name:string,amount:number) {
  const person=c.sheets[to];
  if(!Object.hasOwn(c.sheets,to) || !person || isSelfOwner(to,[c.me]) || person.dead || person.status?.dead ||
    person.alive===false || person.missing || person.relationState?.dead || c.ext.deaths?.includes(to))
    throw Error("对方不在场。");
  if(!Number.isSafeInteger(amount) || amount<0 || (!amount && !name))throw Error("这份礼物有变。");
  const currency=normalizeEconomy(c.ext.economy).wallet.currency;
  const item=name ? c.items.find(i=>available(c.items,i,c.me,currency) && i.name.trim()===name) : undefined;
  if(name && !item)throw Error("这件礼已不在手上。");
  if(amount)pay(c,c.me,to,amount,"赠送 "+to);
  if(!item)return;
  const row=splitTradeUnit(c.items,item,"lot",1);
  row.owner=to;
  row.from=observedIdentity(c.me,!!c.ext.justice?.masked);
  row.fromRound=row.acquiredRound=c.round;
  row.source=row.from+"所赠";
  delete row.to;
}

