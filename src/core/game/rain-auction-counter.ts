import { createHash } from "node:crypto";
import { attireOfSheetGendered, ATTIRE_SLOT_IDS, slotLabel, type AttireSlot } from "./attire";
import { citizen, forSale, type Goods } from "./caravan-exchange";
import { normalizeEconomy } from "./economy";
import { isSelfOwner } from "./trade-bag";
import { splitTradeUnit, validTradeLot } from "./trade-unit";
import { pay, purse } from "./trade-wallet";
import { isCurrencyItem } from "./unified-inventory";
import { releaseCraft } from "./workshop-gear";
import type { RainAuctionState, Ticket } from "./rain-auction";
import type { AuctionContext } from "./rain-auction-game";
import {stolenRisk} from "./shadow-policy";
import type { GameItem } from "./types";

export function lostOwner(item:GameItem) {
  const legacy=item.source?.startsWith("窃自")?item.source.slice(2):"";
  if(item.origin?.kind==="stolen")return item.origin.owner;
  return legacy || (item.source==="stolen"?item.from:"");
}

export function possessions(c: AuctionContext) {
  const currency = normalizeEconomy(c.ext.economy).wallet.currency;
  const a = attireOfSheetGendered(c.sheets[c.me]);
  const result: Asset[] = [];
  function add(item: Goods, slot?: AttireSlot, synthetic = false) {
    if (item.studyPiece?.dosed || !item.name || item.name.length > 60 || !isSelfOwner(item.owner,[c.me]) ||
        (item.hidden && !stolenRisk(item,"pawn").risk) || item.bound || item.manorTitle || item.sceneKey || item.residentId ||
        "cityRelic" in item || item.source === "传闻" || isCurrencyItem(item, currency) ||
        !Number.isSafeInteger(item.quantity) || item.quantity < 1 || !validTradeLot(c.items,item) ||
        !["other","resource","material","consumable","equipment","clothing","tool","goods"].includes(item.category) ||
        /地契|房契|凭信/.test(item.name) ||
        c.ext.commissions?.seals?.some((s:{owner:string;item:string})=>isSelfOwner(s.owner,[c.me])&&s.item===item.name)) return;
    if (item.craft && !forSale({rev:0,areas:[]},c,citizen(c,c.me),item)) return;
    const worn = !!item.equipped || !!(slot && a?.worn?.[slot]?.state !== "off" && a?.worn?.[slot]);
    const key = createHash("sha256").update(JSON.stringify([item,slot,worn,synthetic])).digest("hex");
    const value = item.price ?? (item.craft ? 80 : slot ? 35 : item.category === "equipment" ? 55 : 12);
    if (!Number.isSafeInteger(value) || value < 1 || value > 1000000) return;
    result.push({key, item, slot, synthetic, worn, value, label:slot ? slotLabel(slot) : ""});
  }
  for (const i of c.items) {
    const slot = ATTIRE_SLOT_IDS.find(k => i.craft ? a?.worn?.[k]?.itemId === i.craft.id :
      a?.worn?.[k]?.name === i.name || a?.off?.[k] === i.name);
    add(i,slot);
  }
  for (const slot of ATTIRE_SLOT_IDS) {
    const garment = a?.worn?.[slot];
    const name = garment?.name || a?.off?.[slot];
    if (!name || garment?.itemId || a.offIds?.[slot] ||
        c.items.some(i=>i.name===name && isSelfOwner(i.owner,[c.me]))) continue;
    add({name,quantity:1,category:"clothing",source:"衣橱",acquiredRound:c.round,owner:c.me},slot,true);
  }
  return result;
}
type Asset = {key:string; item:GameItem; slot?:AttireSlot; worn:boolean; synthetic:boolean; value:number; label:string};

export function estimate(c: AuctionContext, asset: Asset, keeper: string, text: string, days:number, cash=true) {
  const trust = c.sheets[keeper]?.relationState?.axes?.trust ?? 22;
  const { item, value } = asset;
  const style = /账房|掌柜|商人/.test(c.sheets[keeper]?.role) ? 0.42 : 0.50;
  const scarcity = /孤品|绝版|传世|珍|古玉/.test(item.name + item.description) ? 0.16 : 0;
  const provenance = /来路不明|拾得/.test(item.source) ? -0.23 : item.craft ? 0.1 : 0;
  const condition = item.damaged ? 0.3 : /里衣|贴身/.test(item.name) ? 0.6 : 1;
  const ratio = style + scarcity + provenance + (days ? 0 : 0.12) + (trust>55 ? 0.08 : 0) -
    (/急|救命|马上/.test(text) ? 0.1 : 0);
  return Math.min(cash?(purse(c,keeper) ?? 0):value, Math.max(1,Math.floor(value * condition * ratio)));
}

export function deposit(c: AuctionContext, asset: Asset, t: Ticket) {
  if (c.items.some(i=>i.owner===t.id) || Object.hasOwn(c.sheets,t.id)) throw Error("柜号已占。");
  if (asset.synthetic) c.items.push(asset.item);
  const item=splitTradeUnit(c.items,asset.item,"auction",Number(t.id.slice(3)));
  if (item.craft) c.sheets[c.me]=releaseCraft(c.sheets[c.me],item);
  const a=c.sheets[c.me].attire ??= attireOfSheetGendered(c.sheets[c.me]);
  if (asset.slot && a) {
    const slot=asset.slot;
    if (a.worn?.[slot]?.name===item.name) delete a.worn[slot];
    if (a.off?.[slot]===item.name) {
      delete a.off[slot];
      if (a.offIds) delete a.offIds[slot];
    }
    t.slot=slot;
  }
  item.equipped=false;
  item.owner=t.id;
  item.hidden=true;
}
export function held(c: AuctionContext,t: Ticket) {
  const rows=c.items.filter(i=>i.owner===t.id);
  const row=rows[0];
  if (rows.length===1 && row.name===t.name && row.quantity===1 && row.hidden &&
      !row.bound && !row.equipped && !row.manorTitle && !isCurrencyItem(row,t.currency) && validTradeLot(c.items,row)) return row;
}
export function deliver(c: AuctionContext,t: Ticket,to: string) {
  const row=held(c,t);
  if (!row) throw Error("柜上的实物对不上。");
  row.owner=to;
  if(stolenRisk(row,"pawn").risk)row.hidden=true;
  else delete row.hidden;
  const a=c.sheets[to]?.attire;
  if (a && t.slot && ATTIRE_SLOT_IDS.includes(t.slot as AttireSlot) && !a.off?.[t.slot] && !a.worn?.[t.slot]) {
    a.off={...a.off,[t.slot]:row.name};
    if(row.craft) a.offIds={...a.offIds,[t.slot]:row.craft.id};
  }
  return row;
}
export function redeem(c: AuctionContext,state: RainAuctionState,t: Ticket) {
  if (!t.redeem || t.borrower!==c.me || !held(c,t) || !Object.hasOwn(c.sheets,t.seller) ||
      normalizeEconomy(c.ext.economy).wallet.currency!==t.currency) return "当票对不上，掌柜请你再查一遍。";
  if ((purse(c,c.me)??0)<t.redeem) return "连本带息还差些钱，掌柜把票推了回来。";
  pay(c,c.me,t.seller,t.redeem,"赎回"+t.name);
  deliver(c,t,c.me);
  state.tickets=state.tickets.filter(x=>x.id!==t.id);
  return "付清"+t.redeem+t.currency+"，赎回「"+t.name+"」。";
}
