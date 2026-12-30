import type { CraftContext } from "./workshop";
import { normalizeClock,clockIndex } from "./world-clock";

export type Receipt = {
  serial:number; at:number; city:string; place:string; item:string; name:string;
  from:string; to:string; price:number; currency:string;
};
export type Road = {
  who:string; city:string; field:string; start:number; item:string; until:number;
  sold?:boolean; tried?:boolean;
};
export type Caravan = { serial:number; trades:Receipt[]; roads:Road[]; last?:number };

const count=(n:unknown):n is number=>typeof n==="number"&&Number.isSafeInteger(n)&&n>=0;
const name=(n:unknown):n is string=>typeof n==="string"&&n.length<=180&&!!n.trim();
export function readCaravan(raw:unknown):Caravan|undefined{
  if(!raw||typeof raw!=="object")return;
  const v=raw as Caravan;
  if(!count(v.serial)||!Array.isArray(v.trades)||!Array.isArray(v.roads))return;
  const ids=new Set<number>();
  const trades=v.trades.slice(-120).filter(t=>{
    if(!t||!count(t.serial)||!count(t.at)||!count(t.price)||ids.has(t.serial)||
      ![t.city,t.place,t.item,t.name,t.from,t.to,t.currency].every(name)||t.from===t.to)return false;
    ids.add(t.serial);return true;
  });
  const seen=new Set<string>();
  const roads=v.roads.slice(-16).filter(r=>{
    if(!r||!count(r.start)||!count(r.until)||![r.who,r.city,r.field,r.item].every(name)||seen.has(r.who))return false;
    seen.add(r.who);return true;
  });
  return {serial:Math.max(v.serial,0,...ids),trades,roads,...(count(v.last)?{last:v.last}:{})};
}
export function ledgerOf(c:CraftContext):Caravan{
  return c.ext.caravan??={serial:0,trades:[],roads:[]};
}
export function recallMerchants(c:CraftContext){
  const net=c.ext.caravan as Caravan|undefined;
  if(!net?.roads.length)return false;
  const now=clockIndex(normalizeClock(c.ext.clock));
  const live=net.roads.filter(r=>{
    const a=c.sheets[r.who];
    if(!a||a.caravanTrip!==r.field)return false;
    if(now<r.until&&!a.dead&&!a.missing&&!a.status?.dead&&!a.imprisoned&&!a.relationState?.imprisoned)return true;
    // 只撤掉本行程打上的离开标记，不恢复其他系统已经改变的身份或位置。
    delete a.caravanTrip;
    if(a.away==="走商")delete a.away;
    return false;
  });
  const changed=live.length!==net.roads.length;
  net.roads=live;
  return changed;
}
