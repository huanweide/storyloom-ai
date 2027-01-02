import { normalizeAttire } from "./attire";
import { markDead } from "./character-admission";
import { normalizeEconomy } from "./economy";
import { normalizeRelationState } from "./relation-state";
import { splitTradeUnit, validTradeLot } from "./trade-unit";
import { pay, purse, setPurse } from "./trade-wallet";
import type { CraftContext } from "./workshop";
import type { Context } from "./battle-exchange";

type Row = Record<string,any>;
type Holdings = Pick<Context,"me"|"ext"|"items"|"sheets"|"round">;
const wallet = (c:Holdings) => normalizeEconomy(c.ext.economy).wallet;
function moneyContext(c:Holdings):CraftContext {
  if(!c.items.every(i=>i && typeof i.name==="string"))throw Error("行囊记录不完整。");
  return c as Context & CraftContext;
}

export function knownGoods(c:Holdings, name:string) {
  const currency=wallet(c).currency;
  return c.items.filter(i=>i.owner===name && i.name && !i.hidden && !i.bound && !i.locked &&
    !i.residentId && !i.manorTitle && !i.cityRelic && !i.sceneKey && !i.captiveId &&
    i.category!=="quest" && i.category!=="currency" && i.name!==currency &&
    Number.isSafeInteger(i.quantity) && i.quantity>0 && validTradeLot(c.items as CraftContext["items"],i as CraftContext["items"][number]));
}

export function surrender(c:Holdings, loser:string, winner:string, item:string, amount:number, wholeStack=false) {
  if(amount>0) {
    if (!Number.isSafeInteger(amount) || item) throw Error("请说清要哪一件。");
    pay(moneyContext(c),loser,winner,amount,"战后索要");
    return amount+wallet(c).currency;
  }
  const from=knownGoods(c,loser).find(i=>i.name===item);
  if(!from)throw Error("对方没有拿出这件东西。");
  const ctx=moneyContext(c);
  const row=wholeStack && from.quantity>1 && !from.craft
    ? from as CraftContext["items"][number]
    : splitTradeUnit(ctx.items,from as CraftContext["items"][number],"lot",Math.max(1,c.round));
  if(from===row) {
    const s=c.sheets[loser];
    for(const key of ["equipment","gear","weapons","items","inventory"]) {
      const matches=(v:Row|string)=>typeof v==="string"?v===item:v?.name===item;
      if(Array.isArray(s[key])) {
        const index=s[key].findIndex(matches);
        if(index>=0)s[key].splice(index,1);
      }
      else if(matches(s[key]))delete s[key];
    }
    const worn=s.attire?.worn;
    for(const slot of Object.keys(worn||{}))if(worn[slot]?.name===item)delete worn[slot];
    if(Array.isArray(s.attire?.pieces)) {
      const index=s.attire.pieces.findIndex((piece:Row)=>piece.name===item);
      if(index>=0)s.attire.pieces.splice(index,1);
    }
  }
  Object.assign(row,{owner:winner,from:loser,fromRound:c.round,acquiredRound:c.round,equipped:false});
  delete row.to;
  return "「"+item+"」";
}

function materialize(c:Context, name:string) {
  const s=c.sheets[name];
  const attire=normalizeAttire(s.attire||{worn:{},off:{}});
  const rows:Row[]=[];
  for(const i of c.items){
    if(i.owner!==name || i.residentId)continue;
    const quantity=i.quantity??i.qty??i.count??1;
    if(!Number.isSafeInteger(quantity)||quantity<0)throw Error("遗物数目有出入。");
    if(quantity>0)rows.push({...i,quantity});
  }
  // 新存档以实物为准；旧人物卡的同名装备常同时出现在三栏。
  const mirrored=new Set(rows.map(i=>i.name));
  function add(raw:unknown,category:string) {
    const object:Row=typeof raw==="string"?{name:raw}:raw && typeof raw==="object"?raw:{};
    const label=String(object.name||object.title||"").trim();
    if(!label || mirrored.has(label) || label===wallet(c).currency || object.residentId ||
       object.quantity===0 || object.owner && object.owner!==name) return;
    const quantity=object.quantity??object.qty??object.count??1;
    if(!Number.isSafeInteger(quantity)||quantity<1) return;
    mirrored.add(label);
    rows.push({...object,name:label,owner:name,quantity,category:object.category||category});
  }
  for(const key of ["items","inventory","weapons","equipment","gear"]) {
    const stock=s[key];
    if(!stock)continue;
    const group=Array.isArray(stock)?stock:typeof stock==="object"&&!stock.name&&!stock.title?Object.values(stock):[stock];
    for(const item of group)add(item,key==="items"||key==="inventory"?"other":"equipment");
    s[key]=[];
  }
  for(const part of Object.values(attire.worn))add(part,"clothing");
  for(const part of Object.values(attire.off))add(part,"clothing");
  for(const part of attire.pieces||[])add(part,"clothing");
  for(const part of attire.sockLayers||[])add(part,"clothing");
  s.attire={worn:{},off:{},insertables:[]};
  return rows;
}

/** 死者的实物从原主直接移至场景。战后视图只保存处置状态，不存第二份可领副本。 */
export function dropPossessions(c:Context,name:string,key:string,place:string) {
  const s=c.sheets[name];
  const currency=wallet(c).currency;
  const hasMoney=s.money!=null || s.spiritStones!=null || c.items.some(i=>i.owner===name && i.name===currency);
  const cash=hasMoney?purse(moneyContext(c),name):0;
  if(cash===null)throw Error("钱袋记录有出入。");
  const rows=materialize(c,name).filter(i=>i.name!==currency);
  c.items=c.items.filter(i=>i.owner!==name || i.residentId);
  if(cash>0)rows.push({name:currency,quantity:cash,category:"currency"});
  if(s.spiritStones!=null)s.spiritStones=0;
  s.money=0;
  rows.forEach((row,index)=>{
    const drop={...row,owner:"场景",place,hidden:false,equipped:false,dropKey:key,dropId:String(index+1),
      acquiredRound:c.round,source:row.source||"战场遗物"};
    c.items.push(drop);
  });
  c.sheets[name]={...markDead(s,c.round),alive:false,hp:0,forSale:false,
    status:{...typeof s.status==="object"?s.status:{},hp:0,dead:true},
    relationState:{...normalizeRelationState(s.relationState),dead:true,imprisoned:false},
    corpse:{place,disposition:"ground",round:c.round}};
  c.ext.partyMembers=(c.ext.partyMembers||[]).filter((n:string)=>n!==name);
}

export function lootRows(c:Context,key:string) {
  return c.items.filter(i=>i.owner==="场景" && i.dropKey===key && i.quantity>0);
}

export function takeLoot(c:Context,key:string,ids:string[],winner:string,loser:string) {
  const available=lootRows(c,key);
  // 钱袋会重建货币行，先交割实物，避免后续还握着旧数组里的对象。
  const chosen=available.filter(r=>ids.includes(r.dropId)).sort((a,b)=>
    Number(a.category==="currency")-Number(b.category==="currency"));
  if(!ids.length || chosen.length!==ids.length || new Set(ids).size!==ids.length)throw Error("遗物已变，请重新挑选。");
  for(const row of chosen){
    if(row.category==="currency" && row.name===wallet(c).currency) {
      const current=purse(moneyContext(c),winner);
      if(current===null || !Number.isSafeInteger(current+row.quantity))throw Error("钱袋装不下了。");
      c.items=c.items.filter(i=>i!==row);
      setPurse(moneyContext(c),winner,current+row.quantity,"收取遗物");
    } else {
      Object.assign(row,{owner:winner,from:loser,fromRound:c.round,acquiredRound:c.round});
      delete row.to;
      delete row.dropKey;
      delete row.dropId;
      delete row.place;
    }
  }
  return chosen.map(i=>i.name+"×"+i.quantity).join("、");
}
