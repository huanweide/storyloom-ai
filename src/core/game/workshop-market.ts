import { faceName } from "./tidings-network";
import { forbiddenOrder } from "./palace-law";
import { normalizeClock } from "./world-clock";
import { applyMoneyChanges, normalizeEconomy } from "./economy";
import { workshopLocal, travellingArtisans } from "./workshop-presence";
import { isSelfOwner } from "./trade-bag";
import { readCurrencyAmount, seedNpcStartingCurrency, syncWalletToCurrencyItem } from "./unified-inventory";
import { setCraftWorn } from "./workshop-gear";
import type { Discovery } from "./workshop-research";
import { patterns, produce, type Produced, type Recipe } from "./workshop-patterns";
import type { CraftContext, Shop, WorkshopBook } from "./workshop";

type Receipt = { id:string; name:string; buyer:string; buyerId?:string; price:number; currency:string; day:number };
export type Market = {
  throughDay:number;
  /** 这里仅保存货架上的实物编号。归属、损耗和工艺始终去行囊查。 */
  onShelf:string[];
  receipts:Receipt[];
};

export function balance(c:CraftContext,name:string,currency:string) {
  if (!Object.hasOwn(c.sheets,name) || name!==name.trim()) return null;
  const rows=c.items.filter(it=>String(it.owner??"").trim()===name && it.name===currency);
  if (rows.some(it=>it.owner!==name || it.equipped || it.manorTitle || it.category==="equipment" || it.category==="quest" || it.bound || it.hidden || it.craft || !Number.isSafeInteger(it.quantity) || it.quantity<0)) return null;
  const s=c.sheets[name];
  const raw=s.spiritStones??s.money;
  if (!rows.length && raw!=null && (!Number.isSafeInteger(Number(raw)) || Number(raw)<0)) return null;
  const value=rows.length ? readCurrencyAmount(rows,name,currency) : seedNpcStartingCurrency(s);
  return Number.isSafeInteger(value) && value>=0 ? value : null;
}

export function transferBalance(c:CraftContext,name:string,currency:string,value:number) {
  c.items=syncWalletToCurrencyItem(c.items,name,currency,value,c.round);
  // 零额行原本会被清理；既要防止缺行重领启动金，也要防止下一章从旧卡补回。
  if (!value) c.items.push({name:currency,owner:name,quantity:0,category:"currency",source:"工坊交易结余",acquiredRound:c.round});
  const sheet=c.sheets[name];
  sheet.money=value;
  if (sheet.spiritStones!=null) sheet.spiritStones=value;
}

function nextSerial(c:CraftContext,book:WorkshopBook) {
  // 旧存档计数器可能早于行囊。现存实物和未结订单都不能重号。
  let serial=Number.isSafeInteger(book.serial) ? Math.max(0,book.serial) : 0;
  const consider=(id?:string)=>{
    if (!id || !/^(?:wf|order):\d+$/.test(id)) return;
    const n=Number(id.split(":")[1]);
    if (Number.isSafeInteger(n)) serial=Math.max(serial,n);
  };
  for (const i of c.items) consider(i.craft?.id);
  for (const store of book.shops) {
    for (const order of store.orders) { consider(order.id); consider(order.finished?.craft.id); }
    for (const id of store.market?.onShelf??[]) consider(id);
    for (const receipt of store.market?.receipts??[]) consider(receipt.id);
  }
  return serial;
}

type Offer={ item:Produced; price:number; discovery?:Discovery };
const staple=(shop:Shop)=>patterns.find(r=>r.kind===shop.kind && r.id===(shop.kind==="sword"?"saber":"coat"));

function learned(shop:Shop,day:number) {
  if (shop.research?.maker && shop.research.maker!==shop.keeper) return [];
  const recipes=shop.research?.recipes??[];
  return recipes.filter(r=>r.author===shop.keeper && r.kind===shop.kind && !r.privateTo && /^rd:\d+$/.test(r.id) &&
    r.day<=day && r.days===1 && r.needs.length>=2 && r.needs.length<=3 && Number.isSafeInteger(r.fee) && r.fee>0 &&
    Number.isSafeInteger(r.sold) && r.sold>=0 && r.sold<Number.MAX_SAFE_INTEGER &&
    recipes.filter(other=>other.id===r.id).length===1);
}

// 货架只认掌柜行囊里的原件。看货、玩家购买、居民买货三处按同一标准核对。
function offers(c:CraftContext,shop:Shop,day:number):Offer[] {
  const market=shop.market;
  if (!market) return [];
  const discoveries=learned(shop,day);
  const normal=staple(shop);
  const result:Offer[]=[];
  for (const id of market.onShelf) {
    if (!/^wf:\d+$/.test(id) || market.onShelf.indexOf(id)!==market.onShelf.lastIndexOf(id) ||
        market.receipts.some(row=>row.id===id)) continue;
    const rows=c.items.filter(it=>it.craft?.id===id);
    const item=rows[0], craft=item?.craft;
    if (rows.length!==1 || !craft || craft.id.startsWith("wf:court:") || forbiddenOrder(item.name) || craft.city!==shop.city || craft.maker!==shop.keeper || craft.day>day ||
        item.owner!==shop.keeper || item.quantity!==1 || craft.resale || item.hidden || item.bound || item.damaged ||
        item.equipped || !(craft.durability>0) || c.sheets[shop.keeper]?.attire?.worn?.[craft.slot]?.itemId===id) continue;
    const discovery=discoveries.find(r=>r.id===craft.recipe && r.day<=craft.day);
    const recipe=discovery??normal;
    const price=item.price??0;
    if (!recipe || craft.recipe!==recipe.id || craft.slot!==recipe.slot || item.name!==recipe.name ||
        !Number.isSafeInteger(price) || price<=0 || !Array.isArray(craft.history)) continue;
    result.push({item:item as Produced,price,discovery});
  }
  return result;
}

function shelfDay(c:CraftContext,shop:Shop) {
  return c.ext.clock ? normalizeClock(c.ext.clock).day : (shop.market?.throughDay??shop.day);
}

export function novelShelf(c:CraftContext,shop:Shop):{id:string;name:string;price:number;purpose:string}[] {
  return offers(c,shop,shelfDay(c,shop)).flatMap(({item,price,discovery})=>discovery?
    [{id:item.craft.id,name:item.name,price,purpose:discovery.purpose}]:[]);
}

// 调用方完成钱袋核验后才交割，不另造同名物。只有居民会自动穿到空着的部位。
function handOver(c:CraftContext,shop:Shop,offer:Offer,buyer:string,day:number,currency:string,label=faceName(c,buyer)) {
  const {item,price,discovery}=offer,market=shop.market!;
  const {id,slot}=item.craft;
  const line="第"+day+"日，"+label+"在"+shop.city+"向"+shop.keeper+"购得"+item.name+"〔"+id+"〕，付"+price+currency+"。";
  item.owner=buyer;
  item.from=shop.keeper;
  item.fromRound=c.round;
  item.craft.history.push(line);
  if (buyer!==c.me && !c.sheets[buyer].attire?.worn?.[slot]) {
    c.sheets[buyer]=setCraftWorn(c.sheets[buyer],item,true);
    item.equipped=true;
  }
  if (discovery) discovery.sold++;
  market.onShelf=market.onShelf.filter(n=>n!==id);
  market.receipts=[...market.receipts,{day,id,name:item.name,buyer:label,...(buyer!==label?{buyerId:buyer}:{}),price,currency}].slice(-12);
  return line;
}

export function buyNovel(c:CraftContext,shop:Shop,id:string):string {
  const day=shelfDay(c,shop);
  const offer=offers(c,shop,day).find(o=>o.discovery && o.item.craft.id===id);
  if (!offer) throw Error("这件新作已不在架上，请重新查看铺面");
  if (!workshopLocal(c,shop,shop.keeper,day)) throw Error("掌柜不在，无法购买新作");
  const economy=normalizeEconomy(c.ext.economy),{currency}=economy.wallet;
  const seller=balance(c,shop.keeper,currency);
  if (seller===null || !Number.isSafeInteger(seller+offer.price)) throw Error("掌柜钱袋异常，无法结账");
  const payment=applyMoneyChanges(economy.wallet,[{who:"主角",delta:-offer.price,reason:"买下"+offer.item.name}]);
  if (payment.rejected.length) throw Error("钱袋不足，需 "+offer.price+" "+currency);
  // 主角钱袋为准，兼容旧存档的“主角”“我”和未写物主的货币行，避免回写两份钱。
  const items=c.items.map(i=>{
    if (i.name!==currency || !isSelfOwner(i.owner,[c.me])) return i;
    if (i.craft || i.hidden || i.bound || i.equipped || i.manorTitle || i.category==="equipment" || i.category==="quest") {
      throw Error("主角钱袋记录异常，无法结账");
    }
    return i.owner===c.me ? i : {...i,owner:c.me};
  });
  c.items=syncWalletToCurrencyItem(items,c.me,currency,payment.next.amount,c.round);
  c.ext.economy={...economy,wallet:payment.next};
  const me=c.sheets[c.me];
  if (me?.money!=null) me.money=payment.next.amount;
  if (me?.spiritStones!=null) me.spiritStones=payment.next.amount;
  transferBalance(c,shop.keeper,currency,seller+offer.price);
  return handOver(c,shop,offer,c.me,day,currency);
}

/** 买家凭听闻赶来仍要核对当日货架。与正常日结共用原件和钱袋。 */
export function shelfOffer(c:CraftContext,shop:Shop,id:string,day:number) {
  return offers(c,shop,day).find(o=>o.item.craft.id===id);
}
export function sellToResident(c:CraftContext,shop:Shop,id:string,buyer:string,day:number) {
  const offer=shelfOffer(c,shop,id,day);
  if(!offer||buyer===shop.keeper||!workshopLocal(c,shop,buyer,day)||!workshopLocal(c,shop,shop.keeper,day))return;
  if(c.items.some(i=>i.owner===buyer&&i.craft?.recipe===offer.item.craft.recipe&&!i.damaged))return;
  const {currency}=normalizeEconomy(c.ext.economy).wallet;
  const cash=balance(c,buyer,currency),maker=balance(c,shop.keeper,currency);
  if(cash===null||cash<offer.price||maker===null||!Number.isSafeInteger(maker+offer.price))return;
  transferBalance(c,buyer,currency,cash-offer.price);
  transferBalance(c,shop.keeper,currency,maker+offer.price);
  return handOver(c,shop,offer,buyer,day,currency);
}

function stocked(shop:Shop,r:Recipe) {
  return r.needs.every(n=>Number.isSafeInteger(shop.stock[n]) && shop.stock[n]>=r.needs.filter(k=>k===n).length);
}

// 先选尚未成交的新款，同等销量优先新图。同一款只挂一件，不因旧货压架挡住新品。
function nextProduct(shop:Shop,day:number,shelf:Offer[]) {
  const held=shelf.filter(o=>o.discovery);
  if (held.length>=2) return;
  return learned(shop,day).reverse().sort((a,b)=>a.sold-b.sold)
    .find(r=>!held.some(o=>o.discovery?.id===r.id) && stocked(shop,r));
}

// 一日制一件或卖一件，居民从次日开始买。离场只补算最近 60 天，保留最近 12 张收据。
export function tickMarket(c:CraftContext,book:WorkshopBook,shop:Shop,fromDay:number,throughDay:number):string[] {
  if (!Number.isSafeInteger(fromDay) || !Number.isSafeInteger(throughDay) || fromDay<0 || throughDay<=fromDay) return [];
  const first=Math.max(fromDay,shop.market?.throughDay??0,throughDay-60)+1;
  if (first>throughDay) return [];
  const market:Market=shop.market??={throughDay:fromDay,onShelf:[],receipts:[]};
  market.throughDay=throughDay;
  const maker=shop.keeper, currency=normalizeEconomy(c.ext.economy).wallet.currency;
  const inTransit=travellingArtisans(c);
  if (inTransit.has(maker)) return [];
  const buyers=Object.keys(c.sheets).filter(n=>n!==maker && !isSelfOwner(n,[c.me]) && !inTransit.has(n));
  const resident=(name:string)=>Number(c.sheets[name]?.origin==="town-resident");
  buyers.sort((a,b)=>resident(b)-resident(a) || (a<b?-1:a>b?1:0));
  const news:string[]=[];
  for (let day=first;day<=throughDay;day++) {
    if (!workshopLocal(c,shop,maker,day,inTransit)) continue;
    const shelf=offers(c,shop,day);
    market.onShelf=shelf.map(o=>o.item.craft.id);
    const novel=nextProduct(shop,day,shelf);
    const sold=shelf.sort((a,b)=>Number(!!b.discovery)-Number(!!a.discovery)).some(offer=>{
      const {item,price,discovery}=offer;
      if (item.craft.day>=day || !discovery && novel) return false;
      const seller=balance(c,maker,currency);
      if (seller===null || !Number.isSafeInteger(seller+price)) return false;
      const client=discovery?.client;
      const candidates=client && buyers.includes(client) ? [client,...buyers.filter(n=>n!==client)] : buyers;
      for (const buyer of candidates) {
        if (!workshopLocal(c,shop,buyer,day,inTransit) ||
            c.items.some(it=>it.owner===buyer && it.craft?.recipe===item.craft.recipe && !it.damaged)) continue;
        const budget=balance(c,buyer,currency);
        if (budget===null || budget<price) continue;
        transferBalance(c,buyer,currency,budget-price);
        transferBalance(c,maker,currency,seller+price);
        news.push(handOver(c,shop,offer,buyer,day,currency));
        return true;
      }
      return false;
    });
    if (sold) continue;
    const recipe=novel??(!shelf.length?staple(shop):undefined);
    if (!recipe || !stocked(shop,recipe)) continue;
    const localBook={...book,city:shop.city,serial:nextSerial(c,book)};
    if (localBook.serial>=Number.MAX_SAFE_INTEGER) break;
    const made=produce(c,localBook,recipe,maker,1,day);
    book.serial=localBook.serial;
    for (const n of recipe.needs) shop.stock[n]--;
    made.owner=maker;
    if(novel)made.description=novel.purpose;
    c.items.push(made);
    market.onShelf.push(made.craft.id);
    const purpose=novel?"新样的缘起是「"+novel.purpose+"」。":"";
    news.push("第"+day+"日，"+maker+(novel?"":"用"+recipe.needs.join("、"))+"制成"+made.name+"〔"+made.craft.id+"〕，在"+shop.city+"上架。"+purpose);
  }
  return news.slice(-12);
}

// 旅人到柜前才从真实货架挑选。账本用永久身份作键，交易文案只用显示名。
export function sellToVisitor(c:CraftContext, shop:Shop, buyer:string, label:string, cash:number, owned:Set<string>){
  const day=shelfDay(c,shop),currency=normalizeEconomy(c.ext.economy).wallet.currency;
  if (!shop.market || !Number.isSafeInteger(cash) || cash<0 || buyer===shop.keeper ||
      !workshopLocal(c,shop,shop.keeper,day) || !workshopLocal(c,shop,buyer,day)) return;
  const sale=offers(c,shop,day).filter(o=>o.price<=cash&&!owned.has(o.item.craft.recipe))
    .sort((a,b)=>Number(!!b.discovery)-Number(!!a.discovery)||a.price-b.price)[0];
  const seller=balance(c,shop.keeper,currency);
  if (!sale || seller===null || !Number.isSafeInteger(seller+sale.price)) return;
  transferBalance(c,shop.keeper,currency,seller+sale.price);
  handOver(c,shop,sale,buyer,day,currency,label);
  return {item:sale.item, cash:cash-sale.price, currency};
}
