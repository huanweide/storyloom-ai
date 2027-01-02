import { checkSeals } from "./rain-auction-seals";
import { appendEvent } from "./world-memory";
import { visitView } from "./town-visit";
import type { CraftContext } from "./workshop";
import { makePromise } from "./world-promise";
import { arts, hear, social, usable, type Scene } from "./rain-auction-social";
import { deposit, deliver, estimate, held, possessions, redeem } from "./rain-auction-counter";
import { bidAmount, intent, numberIn, terms, type Verb } from "./rain-auction-intent";
import type { Ticket } from "./rain-auction";
import { noteIntel, readIntel } from "./world-intelligence";
import { createHash } from "node:crypto";
import { citizen, forSale, vendor, wants, type Goods } from "./caravan-exchange";
import { normalizeEconomy } from "./economy";
import { buildMerchantStreet } from "./merchant";
import { portraitOrSilhouette } from "./portrait-library";
import { normalizeRainAuction, type RainAuctionState, type RainLot } from "./rain-auction";
import type { RainState } from "./rain-house";
import { towerView } from "./rain-tower";
import { cleanWord, faceName } from "./tidings-network";
import { splitTradeUnit } from "./trade-unit";
import {stolenRisk} from "./shadow-policy";
import {lostOwner} from "./rain-auction-counter";
import { personalPieces, selectedPiece } from "./item-reference";
import { isSelfOwner } from "./trade-bag";
import { pay, purse } from "./trade-wallet";
import { isCurrencyItem } from "./unified-inventory";
import type { GameItem } from "./types";
import { workshopLocal } from "./workshop-presence";
import { workshopCity } from "./workshop-site";
import { normalizeClock } from "./world-clock";


import {hasMarketMask} from "./market-mask";
export type AuctionContext = RainState & { items: GameItem[]; street?: boolean };
export type AuctionAction = {
  op: "mask" | "open" | "consign" | "bid" | "call" | "pass" | "declare";
  target?: string;
  amount?: number;
  semantic?: Verb;
  key?: string;
  steps?: number;
  reserve?: number;
  text?: string;
};
const increment = (reserve: number) => Math.max(1, Math.ceil(reserve / 8));
const nextPrice = (a: RainLot, steps = 1) =>
  (a.price || a.reserve - increment(a.reserve)) + steps * increment(a.reserve);

type Entry = {
  item: Goods;
  seller: string;
  value: number;
  fingerprint: string;
  key: string;
  reserve: number;
  shop?: boolean;
  ticket?: Ticket;
  pledge?: boolean;
  sealed?: boolean;
};

// 行商街按轮次与掌柜记售出量。预展只引用有余货的柜台，交割时才从柜台移到行囊。
function shopEntries(c: AuctionContext, locals: string[], city: string): Entry[] {
  const economy = normalizeEconomy(c.ext.economy);
  const candidates = locals.map(name => ({ name, title: c.sheets[name].title || c.sheets[name].role }));
  const shops = buildMerchantStreet(candidates, economy.merchant, c.round, economy.priceScale);
  return shops.flatMap(({ keeper: seller, goods }, i) => {
    const good = goods.filter(g => g.stock > 0).sort((a,b) => b.price - a.price)[0];
    if (!good || isCurrencyItem({name:good.name,category:"other"},economy.wallet.currency)) return [];
    const value = good.listPrice ?? good.price;
    const item = { name: good.name, owner: seller, quantity: 1, price: value, description: good.note,
      category: /药材|干粮|茶点/.test(good.kind) ? "consumable" : "other", source: "行商街", acquiredRound: c.round };
    const fingerprint = createHash("sha256").update(JSON.stringify(["shop",city,seller,item])).digest("hex");
    return [{ item, seller, value, fingerprint, key: "shop" + i, reserve: value, shop: true }];
  });
}

function takeStock(c: AuctionContext, entry: Entry, personal: boolean, price: number) {
  const economy = normalizeEconomy(c.ext.economy);
  const book = economy.merchant ??= { shops: {} };
  const memory = book.shops[entry.seller] ??= {};
  const round = Math.max(1, c.round);
  const items = memory.roundBought?.round === round ? memory.roundBought.items : {};
  const name = entry.item.name;
  memory.roundBought = { round, items: { ...items, [name]: (items[name] ?? 0) + 1 } };
  if (personal) {
    memory.boughtTotal = (memory.boughtTotal ?? 0) + 1;
    memory.spentTotal = (memory.spentTotal ?? 0) + price;
  }
  c.ext.economy = economy;
  c.items.push(entry.item);
}

export function auctionAccess(c: AuctionContext) {
  if (c.ext.journey || c.ext.battleMemory?.current && !c.ext.battleMemory.current.result) return false;
  if (!c.street) return !!towerView(c)?.upper;
  const visit=visitView(c.ext,c.me,c.sheets,c.items);
  return !!c.ext.townVisit && !visit.closed && !visit.entry.outside && !visit.entry.infiltrated &&
    !visit.v.night.scene && !visit.watch.held && !visit.watch.guard &&
    ["market","merchant-street","black-market","blackmarket","arena","brothel","justice","dungeon"].includes(visit.v.venue);
}

function room(c: AuctionContext, background = false) {
  if (!background && !auctionAccess(c)) throw Error("请先登楼。");
  const state: RainAuctionState = normalizeRainAuction(c.ext.rainAuction) ??
    { serial: 0, masked: false, ledger: [], lines: [], tickets:[], contracts:[], reactions:[], claimed:[] };
  if(!hasMarketMask(c.ext,c.sheets,c.me,c.me)) state.masked=false;
  const wallet = normalizeEconomy(c.ext.economy).wallet;
  const city = workshopCity(c.ext);
  const day = normalizeClock(c.ext.clock).day;
  const visit=c.street && !background ? visitView(c.ext,c.me,c.sheets,c.items) : undefined;
  const venue=visit ? visit.v.venue : "tower";
  const place=visit?.place || "情报阁";
  const trade=background || !visit || ["market","merchant-street","black-market","blackmarket"].includes(venue) ||
    venue==="brothel" && ["hall","ledger","loft"].includes(visit.v.room);
  const dark=background || venue==="tower" || venue==="black-market" || venue==="blackmarket";
  const locals = Object.keys(c.sheets).filter(name => {
    const card = c.sheets[name];
    return card && card.origin!=="rain-inner" && (!visit || visit.people.includes(name)) && !card.refuseTrade && !card.rainCareer?.seat && !card.imprisoned &&
      !visit?.sleeping.includes(name) && workshopLocal(c, { city, keeper: "", kind: "sword" }, name, day)
      && purse(c, name) !== null;
  });
  const keeper=locals.find(n=>/账房|朝奉/.test(c.sheets[n].role)) ||
    locals.find(n=>/楼主|掌柜/.test(c.sheets[n].role)) || locals[0] || "";
  const limited=state.active && !background && (state.active.venue || "tower")!==venue;
  const label = (name: string) => {
    if (!name) return "";
    if (name === c.me && state.masked) return "蒙面人";
    return faceName(c, name);
  };
  const hidden = Object.keys(c.sheets).filter(n => n && label(n) !== n).sort((a,b) => b.length - a.length);
  const publicText = (line: string) => hidden.reduce((s, n) => s.replaceAll(n, label(n)), line);
  const catalog: Entry[] = c.items.flatMap((item: Goods, index) => {
    const seller = isSelfOwner(item.owner, [c.me]) ? c.me : item.owner!;
    if (!trade || item.sceneKey || item.equipped || stolenRisk(item,"auction").risk || isCurrencyItem(item, wallet.currency) ||
      (seller !== c.me && !locals.includes(seller)) ||
      !forSale({ rev: 0, areas: [] }, c, citizen(c, seller), item)) return [];
    const value = item.price ?? (item.craft ? 60 : 12);
    if (!Number.isSafeInteger(value) || value <= 0 || value > 1000000) return [];
    const fingerprint = createHash("sha256").update(JSON.stringify([city, seller, c.sheets[seller]?.streetId, item])).digest("hex");
    return [{ item, seller, value, fingerprint, key: "lot" + index, reserve: Math.max(1, Math.ceil(value * 0.8)) }];
  });
  if (trade) {
    catalog.push(...shopEntries(c, locals, city));
    for (const t of state.tickets) {
      if (t.city!==city || t.currency!==wallet.currency || t.due || t.starts>day || !dark && t.sealed) continue;
      const item=t.promise ? promiseItem(t.name,t.seller,t.value) : held(c,t);
      if (!item || !Object.hasOwn(c.sheets,t.seller)) continue;
      const fingerprint=hash([t.id,t.city,t.seller,t.name,t.reserve]);
      catalog.push({item,seller:t.seller,value:t.value,key:"t"+t.id.slice(3),fingerprint,reserve:t.reserve,
        sealed:t.sealed,ticket:t,pledge:t.promise});
    }
    for (const n of locals) {
      const card=c.sheets[n];
      const role=String(card.role||"");
      const offered=typeof card.auctionPromise==="string" ? cleanWord(card.auctionPromise).slice(0,40) : "";
      const term=offered || (/杀手|刺客/.test(role) ? "受托出手一次" :
        /楼主|花魁/.test(role) ? "夜宴上席一席" : /镖头|护卫/.test(role) ? "护送一程" : "");
      const sealed=!!offered || /杀手|刺客/.test(role);
      if(!term || sealed && !dark || state.contracts.some(x=>x.permanent && x.by===label(n) && x.text===publicText(term))) continue;
      const value=sealed?125:48;
      const fingerprint=hash(["promise",city,n,term,day]);
      if(state.claimed.includes(fingerprint)) continue;
      catalog.push({item:promiseItem(term,n,value),seller:n,key:"p"+catalog.length,fingerprint,
        value,reserve:Math.ceil(value*0.8),pledge:true,sealed});
    }
  }
  const a = state.active;
  const entry = a && catalog.find(x => x.fingerprint === a.fingerprint && x.seller === a.seller &&
    x.item.name === a.name && a.currency === wallet.currency);
  const voided = !!a && (!entry || (a.leader && !locals.includes(a.leader)) ||
    (a.seller !== c.me && a.reserve !== entry.reserve) || a.seats.includes(c.me));
  return { c, state, wallet, locals, label, publicText, catalog, entry, voided: !!voided,
    city,day,keeper,place,venue,trade,dark,limited,visit,background };
}
function hash(parts:unknown[]) {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}
function promiseItem(name:string,owner:string,price:number):GameItem {
  return {name,owner,price,source:"约书",quantity:1,category:"promise",acquiredRound:0,description:"在席诸人共同见证"};
}
type Room=ReturnType<typeof room>;

function suspect(item:GameItem) {
  return !!item.damaged || /赝|来路不明|窃自|假货|stolen/.test(item.source+" "+item.description);
}
function bidders(r: Room, entry: Entry) {
  const { c, state, locals, label } = r;
  const pool = state.active?.seats ?? locals;
  const mark=state.active?.sealed?state.active.interference:undefined;
  return pool.filter(n => n !== entry.seller && locals.includes(n) && !(mark?.kind==="intercept" && mark.seat===n)).map(name => {
    const p = citizen(c, name);
    const specialist = wants(c, p, entry.item) && !vendor(p);
    const prior = state.ledger.some(row => row.buyer === label(name) && row.name === entry.item.name);
    const collecting = /楼主|花魁|藏家|公子|掌事/.test(p.role);
    const plant=/托儿|抬价人/.test(p.role)||c.sheets[name]?.auctionPlant===true;
    const rival=Number(c.sheets[name]?.enmity?.level)>30 && label(c.me)===c.me;
    const factor = plant ? 1.55 : specialist ? 1.65 : collecting || rival ? 1.35 : vendor(p) ? 1.1 : 0.92;
    const doubt=state.active?.inspected && suspect(entry.item);
    const cap = Math.floor(entry.value * factor * (prior ? 0.65 : 1) * (doubt ? 0.35 : 1));
    const reaction = state.reactions.find(x=>x.person===name&&x.day===r.day)?.stance;
    const multiplier = ["退让","困倦","手伤","先手"].includes(reaction || "") ? 0 :
      ["失态","追价","反将","佯应"].includes(reaction || "") ? 1.35 :
      ["迟疑","分心","警觉"].includes(reaction || "") ? 0.72 : 1;
    const floor=state.active?.leader===name ? state.active.price : 0;
    const ceiling = Math.min(purse(c,name) ?? 0, Math.max(floor,Math.floor(cap * multiplier * (mark?.kind==="feint" && mark.seat===name ? 1.25 : 1))));
    const motive = plant ? "难得碰上，再添些。" : rival ? "偏要跟你争一回。" : prior ? "上回得过一件，这次少出些。" : specialist ? "正合我用。" :
      collecting ? "我想留着赏玩。" : vendor(p) ? "这货还有赚头。" : "再贵就不跟了。";
    return { name, ceiling, motive };
  }).sort((a,b) => b.ceiling - a.ceiling).slice(0, 6);
}

function people(r:Room) {
  const {c,state,entry,locals,keeper,visit}=r;
  const preview = state.active ? entry : r.catalog.find(x=>x.seller!==c.me);
  const roster = preview ? bidders(r,preview).map(x=>x.name) : locals;
  const seller = state.active?.seller ?? preview?.seller;
  const guard = locals.find(n=>/护院|守卫/.test(c.sheets[n].role));
  const nearby = visit?.people.filter(n=>locals.includes(n)) || [];
  const names=state.active && !r.limited ? [seller,keeper,guard,...state.active.seats] :
    r.trade && !r.limited ? [seller,keeper,guard,...nearby,...roster] : nearby;
  return [...new Set([c.me,...names.filter((n):n is string=>!!n && locals.includes(n))])].slice(0,8);
}
function scene(r: Room):Scene {
  return {...r,present:people(r)};
}
function visibleSeller(r:Room,x:Entry) {
  return x.ticket?.mask ? "蒙面人" : r.label(x.seller);
}
export function auctionView(c: AuctionContext) {
  const r = room(c);
  const { state, wallet, label, publicText, catalog, day } = r;
  const a = r.limited ? undefined : state.active;
  const lots = catalog.filter(x => x.seller !== c.me || x.ticket);
  const roster = people(r);
  const seller = a?.seller ?? lots[0]?.seller;
  const seat = (n: string) => {
    const reaction=state.reactions.find(x=>x.person===n&&x.day===day);
    const visible=label(n)===n;
    return {
      key:"s"+roster.indexOf(n), name:label(n), mine:n===c.me, seller:n===seller, leading:n===a?.leader,
      portrait:visible?portraitOrSilhouette(n,c.sheets[n]):"",
      role:n===r.keeper?"拍卖主人":/托儿|抬价人|暗探|密探/.test(c.sheets[n]?.role||"")?"来客":visible?publicText(cleanWord(c.sheets[n]?.role||"")).split(/[ ·，、]/)[0].slice(0,6):"",
      mood:reaction && !["分心","困倦","手伤"].includes(reaction.stance) ? reaction.stance : "",
    };
  };
  const show = (x: Entry) => ({
    key:x.key,name:publicText(x.item.name),reserve:x.reserve,seller:visibleSeller(r,x),sealed:!!x.sealed,
    pledge:!!x.pledge,detail:publicText(cleanWord(x.item.description || "").slice(0,64)),
  });
  const assets=possessions(c);
  const quote=state.quote;
  const tickets=state.tickets.filter(t=>t.city===r.city && (t.borrower===c.me||t.seller===c.me));
  return {
    balance:wallet.amount,currency:wallet.currency,masked:label(c.me)!==c.me,
    hasMask:hasMarketMask(c.ext,c.sheets,c.me,c.me),fixedMask:faceName(c,c.me)!==c.me,self:label(c.me),place:r.place,trade:r.trade&&!r.limited,dark:r.dark,
    keeper:label(r.keeper),
    assets:assets.map(x=>({name:publicText(x.item.name),worn:x.worn,canUse:usable(x.item.name)&&!x.worn})),
    skills:arts(c).map(publicText),
    quote:quote && quote.day===day && quote.city===r.city?{name:publicText(quote.name),amount:quote.amount,replacing:quote.swap?publicText(quote.swap.name):undefined}:null,
    upcoming:tickets.filter(t=>!t.due && t.starts>day).map(t=>({name:publicText(t.name),day:t.starts,sealed:t.sealed})),
    pawns:tickets.filter(t=>t.borrower===c.me && t.due && t.due>=day).map(t=>({name:publicText(t.name),due:t.due,redeem:t.redeem})),
    contracts:state.contracts.map(x=>({id:x.id,permanent:x.permanent,kept:x.kept,by:publicText(x.by),to:publicText(x.to),text:publicText(x.text)})),
    lots:r.limited?[]:lots.map(x=>({...show(x),host:{...seat(x.seller),seller:true}})),
    goods:catalog.filter(x=>x.seller===c.me&&!x.ticket).map(show),
    seats:roster.map(seat),
    active:a?{
      name:publicText(a.name),seller:r.entry?visibleSeller(r,r.entry):label(a.seller),mine:a.seller===c.me,reserve:a.reserve,
      price:a.sealed?0:a.price,leader:a.sealed?"":label(a.leader),voided:r.voided,step:increment(a.reserve),
      barred:a.interference?.kind==="caught",next:nextPrice(a),detail:r.entry?show(r.entry).detail:"",sealed:!!a.sealed,pledge:!!r.entry?.pledge,
    }:null,
    lines:r.limited?["另有一场未散，原席还留着你的号牌。"]:state.lines.map(publicText),
    ledger:state.ledger.map(row=>({...row,name:publicText(row.name),seller:publicText(row.seller),buyer:publicText(row.buyer)})),
  };
}
export type AuctionView=ReturnType<typeof auctionView>;

function record(r: Room,a: RainLot,line:string,actor:string,final=false) {
  const audience=[...new Set([a.seller,...a.seats.filter(n=>r.locals.includes(n)),actor])];
  if(!r.background) audience.push(r.c.me);
  const action=final ? /^(流拍|撤拍)/.test(line)?"auction_fail":"auction_win" : "auction_bid";
  hear(scene(r),action,line,a.seller,{semantics:[a.sealed?"暗拍":"明拍",r.publicText(a.name)]},audience,actor);
}

function bind(r:Room,a:RainLot,buyer:string) {
  const {c,state,label,publicText}=r;
  const by=r.entry!.ticket?.mask?"蒙面人":label(a.seller);
  const to=label(buyer);
  const text=publicText(a.name);
  const permanent=/永久|终身|终生|永不|不可违|奴隶契/.test(text);
  const promise=makePromise({by,to,what:text,madeRound:c.round,seed:state.serial,
    dueRound:permanent?99999999:c.round+6});
  if (!promise) throw Error("契书缺了落款。");
  promise.knownBy=[...new Set([by,to,...a.seats.map(label),...r.background?[]:[label(c.me)]])];
  c.ext.promises=[...(c.ext.promises||[]),promise].slice(-40);
  state.contracts.push({id:promise.id,text,by,to,permanent,own:a.seller===c.me});
  state.claimed=[...state.claimed,a.fingerprint].slice(-64);
  if (/夜宴/.test(text) && c.sheets[a.seller]) {
    const host=c.sheets[a.seller];
    host.rain={...host.rain,banquetGuest:to,banquetDay:r.day};
  }
}
function settle(r: Room, a: RainLot, buyer: string, price: number) {
  const { c, state, entry, label, publicText, voided } = r;
  const t=entry?.ticket || state.tickets.find(x=>x.id===a.ticket);
  const name=publicText(a.name);
  const line=voided ? "撤拍 · "+name+"，交割有变。" : !buyer ? "流拍 · "+name+"归还原主。" :
    label(buyer)+"以"+price+a.currency+"拍得「"+name+"」"+(entry?.pledge?"，满席为证。":"。");
  if (entry && buyer && !voided) {
    pay(c,buyer,a.seller,price,line);
    if (entry.pledge) bind(r,a,buyer);
    else {
      if (entry.shop) takeStock(c,entry,buyer===c.me,price);
      const row=t ? deliver(c,t,buyer) : splitTradeUnit(c.items,entry.item,"auction",state.serial);
      const owner=lostOwner(row);
      if(owner && !row.origin)row.origin={kind:"stolen",owner,day:r.day,round:row.fromRound||c.round,place:r.place};
      row.owner=buyer;
      row.from=t?.mask?"蒙面人":label(a.seller);
      row.fromRound=row.acquiredRound=c.round;
      row.source="情报阁拍卖";
      if(buyer===owner){delete row.origin;delete row.hidden;row.source="失而复得";}
      delete row.to;
      if(row.craft) row.craft.history=[...row.craft.history,line].slice(-40);
    }
  } else if(t && !t.promise && held(c,t)) deliver(c,t,t.seller);
  if(t) state.tickets=state.tickets.filter(x=>x.id!==t.id);
  state.ledger.unshift({name,seller:t?.mask?"蒙面人":label(a.seller),buyer:label(buyer),price,
    currency:a.currency,round:c.round,voided});
  state.ledger=state.ledger.slice(0,24);
  record(r,a,line,buyer||a.seller,true);
  delete state.active;
}

function compete(r: Room, a: RainLot, b: AuctionAction, words: string) {
  const { c, entry, label } = r;
  if (b.op === "pass" && r.voided) return settle(r, a, "", 0);
  if (!entry || r.voided) throw Error("交割有变，请撤拍。");
  const mine = a.seller === c.me;
  const seats = bidders(r, entry);
  if (a.leader && !seats.some(p => p.name === a.leader && p.ceiling >= a.price)) {
    if (b.op === "pass") return settle({ ...r, voided: true }, a, "", 0);
    throw Error("对方钱袋有变，请放弃。");
  }
  if (b.op === "bid" && !mine) {
    if(a.interference?.kind==="caught"){
      r.state.lines=[...r.state.lines,"号牌已收，只能等这场揭标。"].slice(-10);
      return;
    }
    if (![1,3,5].includes(b.steps ?? 1)) throw Error("叫价有误。");
    const price = b.amount ?? nextPrice(a,b.steps);
    if (!Number.isSafeInteger(price) || price < nextPrice(a) || price > 2000000) throw Error("主人摇头，至少要叫到"+nextPrice(a)+a.currency+"。");
    if (price > r.wallet.amount) throw Error("钱囊不足。");
    if (a.sealed) {
      record(r,a,label(c.me)+"递上封好的暗标。",c.me);
      const rival=seats[0];
      return rival && rival.ceiling>=price ? settle(r,a,rival.name,rival.ceiling) : settle(r,a,c.me,price);
    }
    record(r, a, label(c.me) + "出" + price + a.currency + words, c.me);
    const response = price + increment(a.reserve);
    const rival = seats.find(p => p.ceiling >= response && p.name !== a.leader) ??
      seats.find(p => p.ceiling >= response);
    if (!rival) return settle(r, a, c.me, price);
    a.leader = rival.name;
    a.price = response;
    record(r, a, label(rival.name) + "跟到" + response + a.currency + "。“" + rival.motive + "”", rival.name);
    return;
  }
  if (b.op !== (mine ? "call" : "pass")) throw Error("此刻不能这样叫价。");
  if (!r.background) record(r, a, label(c.me) + (mine ? "请槌" : "放弃") + words, c.me);
  // 放弃后按两位最高应价者的上限算出最后一口，保留同价先举牌者。
  const [first, second] = seats;
  if (!first || first.ceiling < a.reserve) return settle(r, a, "", 0);
  if (a.sealed) return settle(r,a,first.name,first.ceiling);
  const step = increment(a.reserve);
  const runner = second?.ceiling ?? 0;
  const target = a.reserve + Math.max(0, Math.floor((runner - a.reserve) / step) + 1) * step;
  const limit = a.reserve + Math.floor((first.ceiling - a.reserve) / step) * step;
  const price = Math.max(a.price, Math.min(limit, target));
  const winner = price === a.price && a.leader ? a.leader : first.name;
  const voice = seats.find(p => p.name === winner)!;
  record(r, a, label(winner) + "举牌。“" + voice.motive + "”", winner);
  settle(r, a, winner, price);
}

function open(r:Room,entry:Entry,reserve:number,words:string) {
  const {c,state,label}=r;
  if (!Number.isSafeInteger(reserve) || reserve<=0 || reserve>1000000) throw Error("底价有误。");
  const guard = r.locals.find(n=>/护院|守卫/.test(c.sheets[n].role));
  const seats=[...new Set([r.keeper,guard,...bidders(r,entry).map(p=>p.name)])]
    .filter((n):n is string=>!!n && n!==entry.seller).slice(0,6);
  const a:RainLot={
    name:entry.item.name,seller:entry.seller,currency:r.wallet.currency,reserve,
    fingerprint:entry.fingerprint,price:0,leader:"",seats,
    day:r.day,venue:r.venue,sealed:entry.sealed,ticket:entry.ticket?.id,
  };
  state.lines=[];
  state.active=a;
  if(!r.background) record(r,a,label(c.me)+(entry.seller===c.me?"寄拍":"看中")+"「"+a.name+"」"+words,c.me);
  return a;
}

// 柜台查验只看这件实物和这一天的记录；换个说法或反复询价不重新掷签。
function inspectOrigin(r:Room,item:GameItem,venue:"pawn"|"auction") {
  const channel=/^black-?market$/.test(r.venue)?"blackmarket":venue;
  const audit=stolenRisk(item,channel);
  if(!audit.risk)return {...audit,refused:false};
  const origin=lostOwner(item);
  const original=!!origin && origin===r.keeper;
  const roll=parseInt(hash([r.city,r.day,r.keeper,channel,item.tradeLot||item.name,origin]).slice(0,8),16)/4294967296;
  const refused=original || roll<audit.risk;
  if(refused) {
    const line=r.label(r.keeper)+(original?"认出了失物":"对过失物簿")+"，将「"+item.name+"」推了回来。";
    const audience=[r.c.me,r.keeper];
    const old=r.c.ext.npcEvents?.find((e:{action?:string;line:string})=>e.action==="check_goods" && e.line.endsWith(line));
    if(!old)hear(scene(r),"check_goods",line,r.keeper,{stateNote:"来路存疑"},audience);
    else r.state.lines=[...r.state.lines,line].slice(-10);
  }
  return {...audit,refused};
}

function namedPossession(c:AuctionContext,text:string) {
  const id=text.match(/〔([^〕]+)〕/u)?.[1];
  const rows=possessions(c).filter(x=>text.includes(x.item.name)||!!x.label&&text.includes(x.label));
  const byName=rows.filter(x=>text.includes(x.item.name));
  const selected=byName.length ? byName.filter(x=>!byName.some(p=>p.item.name!==x.item.name && p.item.name.includes(x.item.name))) : rows;
  const ordinal=id?.match(/^第([1-9]\d*)件$/)?.[1];
  if(ordinal)return {asset:selected[Number(ordinal)-1]};
  if(id) {
    const self=personalPieces(c.items,c.me);
    const name=selected[0]?.item.name;
    if(!name || selected.some(x=>x.item.name!==name))return {ambiguous:true};
    const ref=/^手作第[1-9]\d*件$/.test(id)?selectedPiece(self,name,id):id;
    return {asset:selected.find(x=>x.item.studyPiece && x.item.studyPiece.id===ref)};
  }
  if(selected.length>1)return {ambiguous:true};
  return {asset:selected[0]};
}

function counter(r:Room,verb:Verb,text:string) {
  const {state,c,day,keeper,city,wallet,label}=r;
  if(!r.trade || !keeper) return "此处无人收当，去柜前谈吧。";
  const q=state.quote;
  const assets=possessions(c);
  const swap=verb==="swap"?text.split(/更换押品|换押|换当物/):[];
  const {asset,ambiguous}=namedPossession(c,swap.length ? (swap[0].trim()||swap[1]) : text);
  const speak=(line:string)=>hear(scene(r),"pawn",line,keeper,{},[c.me,keeper]);
  if(verb==="redeem") {
    const pawns=state.tickets.filter(x=>x.borrower===c.me&&x.city===city&&x.due&&day<=x.due);
    const named=pawns.filter(x=>text.includes(x.name));
    const matches=named.filter(x=>!named.some(y=>x.name!==y.name && y.name.includes(x.name)));
    const order=text.match(/〔第([1-9]\d*)张〕/u)?.[1];
    if(matches.length>1 && (!order||matches.some(x=>x.name!==matches[0].name)))return "同名的当票有好几张，想赎哪张？";
    if(!order && /[〔〕]/u.test(text))return "对不上这张当票。";
    const ticket=order?matches[Number(order)-1]:matches[0] || (pawns.length===1 && /^赎回[。！]?$/.test(text)?pawns[0]:undefined);
    if(!ticket) return "找不到这张活当票。";
    speak(redeem(c,state,ticket));
    if(q?.swap?.id===ticket.id)delete state.quote;
    return "";
  }
  if(verb==="swap") {
    delete state.quote;
    const ref=swap[1]?.trim()||"";
    const pawns=state.tickets.filter(t=>t.borrower===c.me && t.city===city && t.seller===keeper &&
      t.currency===wallet.currency && t.due && t.due>=day && t.redeem);
    const named=pawns.filter(t=>ref.includes(t.name));
    const which=ref.match(/〔第([1-9]\d*)张〕/u)?.[1];
    if(ambiguous || !asset)return "请先点明用来换押的那件实物。";
    if(named.length>1 && !which)return "柜上有同名当票，想换哪张？";
    const old=which ? named[Number(which)-1] : named[0] || (pawns.length===1 && (!ref||!swap[0].trim()) ? pawns[0] : undefined);
    if(!old?.due || !old.redeem || !held(c,old))return "这张活当票对不上原物。";
    if(asset.worn && !/脱下|解下|卸下|取下/.test(text))return "掌柜请你先取下穿戴。";
    const days=Math.max(1,old.due-day);
    const audit=inspectOrigin(r,asset.item,"pawn");
    if(audit.refused)return "";
    const worth=Math.floor(estimate(c,asset,keeper,text,days,false)*audit.priceRate);
    if(worth<old.reserve)return "这件的估价不足，掌柜把原票推了回来。";
    state.quote={name:asset.item.name,asset:asset.key,amount:old.reserve,day,days,remove:asset.worn,
      currency:wallet.currency,keeper,city,raised:true,swap:{id:old.id,name:old.name,due:old.due,redeem:old.redeem}};
    speak(label(keeper)+"：“用「"+asset.item.name+"」换回「"+old.name+"」，赎价仍是"+old.redeem+wallet.currency+"，第"+old.due+"日到期。换吗？”");
    return "";
  }
  if(verb==="pawn") {
    delete state.quote;
    if(ambiguous)return "柜上有同名物件，请从行囊选一件。";
    if(!asset) return "掌柜只收你拿得出来的实物。";
    const remove=/脱下|解下|卸下|取下/.test(text);
    if(asset.worn && !remove) return "掌柜指了指"+asset.item.name+"：“先脱下这件，才好验。”";
    const days=/死当|卖断/.test(text)?0:numberIn(text.match(/[零一二两三四五六七八九十\d]+[日天]/)?.[0]||"")??3;
    if(days>30 || !Number.isInteger(days) || days<0 || !days&&!/死当|卖断/.test(text)) return "活当只收一至三十日。";
    const audit=inspectOrigin(r,asset.item,"pawn");
    if(audit.refused)return "";
    const full=estimate(c,asset,keeper,text,days);
    const amount=full?Math.max(1,Math.floor(full*audit.priceRate)):0;
    if(!amount)return "柜上没有现钱，掌柜摇了摇头。";
    state.quote={name:asset.item.name,asset:asset.key,amount,day,days,remove,currency:wallet.currency,
      keeper,city,raised:false};
    const cost=amount+Math.max(1,Math.ceil(amount*days/50));
    speak(audit.warning+label(keeper)+"掂了掂「"+asset.item.name+"」：“"+(days?"活当"+days+"天，连息赎价"+cost+wallet.currency:"死当卖断")+
      "，只给"+amount+wallet.currency+"。成吗？”");
    return "";
  }
  if(!q || q.city!==city || q.day!==day || q.currency!==wallet.currency || q.keeper!==keeper || !r.locals.includes(q.keeper))
    return "这口价已经作罢，请重新估价。";
  const offered=assets.find(x=>x.key===q.asset);
  if(!offered || offered.worn && !q.remove) { delete state.quote;return "原物已变，掌柜收回了报价。"; }
  if(q.swap){
    if(verb!=="accept")return "换押不另添银子。";
    const prior=q.swap;
    const ticket=state.tickets.find(t=>t.id===prior.id&&t.name===prior.name&&t.borrower===c.me&&
      t.seller===keeper&&t.reserve===q.amount&&t.due===prior.due&&t.due>=day&&t.redeem===prior.redeem&&t.city===city&&t.currency===wallet.currency);
    delete state.quote;
    if(!ticket || !held(c,ticket))return "这张当票已经作罢。";
    // 原物和新物在同一笔事务内交换。沿用柜号、赎价和期限，不重新放款。
    deliver(c,ticket,c.me);
    delete ticket.slot;
    ticket.name=offered.item.name;
    ticket.value=offered.value;
    deposit(c,offered,ticket);
    speak(label(c.me)+"以「"+ticket.name+"」换回「"+prior.name+"」，原票照旧。");
    return "";
  }
  if(verb==="haggle"){
    if(q.raised || (purse(c,q.keeper)??0)<=q.amount) return "掌柜合上算盘。“不能再添了。”";
    q.raised=true;
    q.amount=Math.min(purse(c,q.keeper)!,q.amount+Math.ceil(q.amount/10));
    speak(label(q.keeper)+"：“再添到"+q.amount+q.currency+(q.days?"，赎价"+(q.amount+Math.ceil(q.amount*q.days/50))+q.currency:"")+"。就这一口。”");
    return "";
  }
  if((purse(c,q.keeper)??0)<q.amount)return "柜主收回报价，眼下现钱不够。";
  const due=day+q.days;
  const ticket:Ticket={id:"柜存#"+state.serial,city,name:q.name,seller:q.keeper,borrower:c.me,
    currency:q.currency,reserve:q.amount,value:offered.value,starts:q.days?due+1:day+1,sealed:false,mask:false,
    ...(q.days?{due,redeem:q.amount+Math.ceil(q.amount*q.days/50)}:{})};
  pay(c,q.keeper,c.me,q.amount,"典当"+q.name);
  deposit(c,offered,ticket);
  state.tickets.push(ticket);
  delete state.quote;
  speak(label(c.me)+"押下「"+q.name+"」，得"+q.amount+q.currency+(q.days?"，第"+due+"日以前可赎。":"，卖断，明日上拍。"));
  return "";
}
function queue(r:Room,text:string) {
  const {c,day,state,city,wallet}=r;
  const {reserve,pledge}=terms(text);
  if(!r.trade) return "这里没有收托的柜台。";
  if(!Number.isSafeInteger(reserve)||reserve<1||reserve>1000000)return "底价要报整数。";
  const sealed=/暗拍|暗标|密拍/.test(text);
  if(sealed&&!r.dark)return "这封暗标，得送到暗市或情报阁。";
  const {asset,ambiguous}=namedPossession(c,text);
  if(!pledge && ambiguous)return "柜上有同名物件，请从行囊选一件。";
  if(!pledge && !asset)return "请点明自己要寄拍的物件，或写明承诺。";
  if(pledge && (pledge.length>40 || /代签|代替|替他|替她/.test(text) ||
    Object.keys(c.sheets).some(n=>n!==c.me&&pledge.includes(n)&&/奴隶契|服从|献身|听命|一夜/.test(pledge))))
    return "主人推回契纸：“只签你自己的约，四十字以内。”";
  if(!pledge && asset?.worn && !/脱下|解下|取下|卸下/.test(text))return "先解下要寄拍的那件。";
  const name=pledge||asset!.item.name;
  if(pledge && state.contracts.some(x=>x.own&&x.permanent&&x.text===r.publicText(pledge)))return "长契仍在，不可重卖。";
  if(pledge && /奴隶契|一夜|杀手|刺杀/.test(pledge) && !sealed)return "主人合上匣子：“此约只走暗拍。”";
  if(state.tickets.some(t=>t.name===name&&t.seller===c.me))return "这件已经登记。";
  if(!r.keeper)return "柜前无人，改日再来。";
  const audit=pledge?undefined:inspectOrigin(r,asset!.item,"auction");
  if(audit?.refused)return "";
  const t:Ticket={id:"柜存#"+state.serial,city,name,seller:c.me,currency:wallet.currency,reserve,
    value:pledge?(sealed?150:65):Math.max(1,Math.floor(asset!.value*(audit?.priceRate??1))),starts:day+1,sealed,mask:r.label(c.me)!==c.me,promise:!!pledge};
  if(!pledge)deposit(c,asset!,t);
  state.tickets.push(t);
  hear(scene(r),"auction_bid",(audit?.warning||"")+r.label(c.me)+"交来"+(pledge?"承诺":"实物")+"「"+name+"」，第"+t.starts+"日"+(sealed?"暗拍。":"上拍。"),
    r.keeper,{},[c.me,r.keeper]);
  return "";
}
function declare(r:Room,b:AuctionAction,text:string) {
  const {c,state,entry,label}=r;
  const a=state.active;
  const verb=b.semantic || intent(text);
  if(!text)return "主人侧耳等你开口。";
  if(verb==="mask") {
    if(a || state.tickets.some(t=>t.seller===c.me) || faceName(c,c.me)!==c.me) return "先按原来的身份结清这一场。";
    if(!state.masked && !hasMarketMask(c.ext,c.sheets,c.me,c.me))throw Error("请先到黑市巷口买面具。");
    state.masked=!state.masked;
    state.lines=[];
    return "";
  }
  if(verb==="intercept"||verb==="feint"){
    if(!a||!entry||r.voided)return "先等暗拍开场。";
    const table=scene(r);
    const eligible=bidders(r,entry).filter(x=>x.ceiling>=a.reserve && a.seats.includes(x.name));
    const named=eligible.filter(x=>text.includes(label(x.name)));
    if(!b.target && named.length>1)return "几张号牌重了，点一席再说。";
    const seat=b.target ? table.present.find((_,i)=>b.target==="s"+i) : named[0]?.name||eligible[0]?.name;
    return checkSeals(table,a,verb,eligible.some(x=>x.name===seat)?seat:undefined);
  }
  if(["pawn","swap","accept","haggle","redeem"].includes(verb))return counter(r,verb,text);
  if(verb==="submit") return queue(r,text);
  if(verb==="fulfil") {
    const mine=state.contracts.filter(x=>!x.kept && x.own);
    const contract=mine.find(x=>text.includes(x.text)) || (mine.length===1?mine[0]:undefined);
    if(!contract)return "这张约书须由立约人履行。";
    if(contract.permanent){
      hear(scene(r),"auction_win",contract.by+"履行「"+contract.text+"」，长契依然有效。",contract.to,{},[contract.by,contract.to],contract.by);
      return "";
    }
    contract.kept=true;
    const promise=c.ext.promises?.find((p:{id:string})=>p.id===contract.id);
    if(promise)promise.status="kept";
    hear(scene(r),"auction_win",contract.by+"兑现了「"+contract.text+"」。",contract.to,{},[contract.by,contract.to],contract.by);
    return "";
  }
  if(verb==="leave")return "";
  if(/^查看当票/.test(text)){
    const tickets=state.tickets.filter(x=>x.due && x.borrower===c.me);
    return tickets.map(x=>x.name+"，第"+x.due+"日到期，赎价"+x.redeem+x.currency).join(" · ")||"手头尚无当票。";
  }
  const lots=r.catalog.filter(x=>x.seller!==c.me||x.ticket);
  const selected=lots.find(x=>text.includes(x.item.name)) || lots.find(x=>x.key===b.key) || (!b.key?lots[0]:undefined);
  if(verb==="inspect"){
    const x=a?entry:selected;
    if(!x)return "柜上没有这件东西。";
    const risk=suspect(x.item);
    const finding=x.pledge?"立约人亲签，席间作证。":risk?"落款有异，主人请护院查验来路。":
      x.item.craft?"匠印完好，能对上原件。":"主人翻过底面。“"+(x.item.description||"纹路还在，来历要再问问。")+"”";
    if(a){
      a.inspected=true;
      if(risk){a.price=0;a.leader="";}
    }
    const line="验看「"+x.item.name+"」："+finding;
    if(risk) c.ext.worldIntel=noteIntel(readIntel(c.ext.worldIntel),{claim:line,source:label(r.keeper),about:label(x.seller)});
    hear(scene(r),"auction_bid",line,x.seller);
    return "";
  }
  if(verb==="open"||verb==="bid") {
    if(a && verb==="open") return "台上这件还没落槌。";
    if(!a && !selected) return "这一场还没摆上拍品。";
    const active=a||open(r,selected!,selected!.reserve,"。");
    if(verb==="open")return "";
    if(active.seller===c.me)return "主人按住号牌：“寄主不能抬自己的价。”";
    const amount=bidAmount(text,nextPrice(active),active.price);
    compete({...r,entry:a?entry:selected},active,{op:"bid",amount},"。");
    return "";
  }
  if(verb==="pass"||verb==="call"){
    if(!a)return "锤还没举起来。";
    compete(r,a,{op:a.seller===c.me&&!r.voided?"call":"pass"},"。");
    return "";
  }
  const here=scene(r);
  const named=here.present.filter(n=>n!==c.me&&text.includes(label(n))).sort((x,y)=>text.indexOf(label(x))-text.indexOf(label(y)))[0];
  const target=b.target?here.present.find((_,i)=>b.target==="s"+i) : named ||
    (/主人|掌柜|朝奉/.test(text)?r.keeper:/守卫|护院/.test(text)?here.present.find(n=>/守卫|护院/.test(c.sheets[n].role)):
    a?.leader||here.present.find(n=>n!==c.me&&n!==a?.seller&&n!==r.keeper));
  if(!target || target===c.me || !here.present.includes(target))return "那人不在席上。";
  return social(here,verb,text,target);
}

export function auctionStep(c:AuctionContext,b:AuctionAction) {
  const r=room(c);
  const {state}=r;
  const text=typeof b.text==="string"?cleanWord(b.text).slice(0,120):"";
  const words=text?"。“"+text+"”":"。";
  state.serial++;
  if(r.limited)throw Error("请回原席。");
  if(b.op==="declare" || b.op==="mask"){
    const line=declare(r,b,b.op==="mask"?"蒙面":text);
    if(line)state.lines=[...state.lines,line].slice(-10);
  } else if(state.active) {
    compete(r,state.active,b,words);
  } else if(b.op==="open"||b.op==="consign"){
    const entry=r.catalog.find(x=>x.key===b.key);
    const mine=b.op==="consign";
    if(!entry || (mine ? entry.seller!==c.me||entry.ticket : entry.seller===c.me&&!entry.ticket))throw Error("拍品已经撤下。");
    open(r,entry,mine?b.reserve??0:entry.reserve,words);
  } else throw Error("这场已散。");
  c.ext.rainAuction=state;
}

// 主回合和城镇行动均在原事务中调用。按日追结，结完移除票据，重复推进不会再次付款。
export function advanceRainMarket(ctx:CraftContext) {
  const s=normalizeRainAuction(ctx.ext.rainAuction);
  if(!s)return false;
  const day=normalizeClock(ctx.ext.clock).day;
  const due=s.tickets.some(t=>t.due?day>t.due:day>t.starts);
  if(!due && !(s.active?.day && s.active.day<day) && !s.reactions.some(x=>x.day<day))return false;
  const c:AuctionContext={...ctx,session:"market"};
  let changed=false;
  for(const x of s.reactions.filter(x=>x.day<day)){
    if(["佯应","反咬","目击","记恨"].includes(x.stance) && c.sheets[x.person]){
      const n=faceName(c,x.person);
      const patron=Object.keys(c.sheets).find(k=>k!==c.me&&k!==x.person&&/护院|楼主|守卫/.test(c.sheets[k]?.role));
      const line=n+"把昨日席间的风波告诉了"+(patron?faceName(c,patron):"相熟的客人")+"。";
      c.ext.npcEvents=appendEvent(c.ext.npcEvents,{line,who:[n],knownBy:[n,...patron?[faceName(c,patron)]:[]],
        kind:"deed",source:"world",action:"intimidate",target:n,outcome:line,effects:{stateNote:"寻求靠山"},turnId:null,round:c.round});
    }
    if(c.sheets[x.person]?.auctionMood?.day===x.day)delete c.sheets[x.person].auctionMood;
    changed=true;
  }
  s.reactions=s.reactions.filter(x=>x.day>=day);
  for(const t of s.tickets){
    if(t.due && day>t.due){
      delete t.due;
      delete t.redeem;
      const line="当期已过，「"+t.name+"」转入拍卖。";
      c.ext.npcEvents=appendEvent(c.ext.npcEvents,{line,kind:"deed",who:[t.seller],knownBy:[t.seller,s.masked?"蒙面人":c.me],
        source:"world",action:"pawn",target:t.seller,outcome:line,effects:{stateNote:"流当"},turnId:null,round:c.round});
      changed=true;
    }
  }
  c.ext.rainAuction=s;
  let r=room(c,true);
  if(r.state.active?.day && r.state.active.day<day){
    const a=r.state.active;
    r.state.serial++;
    compete(r,a,{op:a.seller===c.me&&!r.voided?"call":"pass"},"。");
    c.ext.rainAuction=r.state;
    changed=true;
  }
  for(const t of s.tickets.filter(t=>day>t.starts&&!t.due)){
    r=room(c,true);
    if(r.state.active)break;
    const x=r.catalog.find(e=>e.ticket?.id===t.id);
    if(!x)continue;
    r.state.serial++;
    const a=open(r,x,x.reserve,"。");
    compete({...r,entry:x},a,{op:x.seller===c.me?"call":"pass"},"。");
    c.ext.rainAuction=r.state;
    changed=true;
  }
  ctx.items=c.items;
  return changed;
}
