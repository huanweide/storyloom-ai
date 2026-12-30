import { normalizeReputeBook, reputeOf, type ReputeBook } from "./reputation";
import type { TrainingState } from "./training-buttons";
import type { DisciplineAction } from "./dungeon-discipline";

export type WorldPhase = "cell" | "street" | "remains" | "moved";
export interface WorldLine {
  discipline?:DisciplineAction[];
  action:string; question:string; reply:string; time:string; place:string;
}
export type WorldRecord = {
  phase:WorldPhase; place:string; turns:WorldLine[]; revision:number;
  seen:string[]; charged:string[]; requests:string[]; session:string;
};
export function recordFor(raw:Partial<WorldRecord>|undefined, session:string, dead=false):WorldRecord {
  const old=raw?.session===session ? raw : undefined;
  return {
    phase:dead ? old?.phase==="moved" ? "moved" : "remains" : old?.phase==="street" ? "street" : "cell",
    place:old?.place || "地牢", turns:old?.turns || [], revision:old?.revision || 0,
    seen:[...(old?.seen || [])], charged:[...(old?.charged || [])], requests:[...(old?.requests || [])], session
  };
}
export const COMA_HP=30;
export function harmFor(id:string,health:number) {
  if (health<=0) return 0;
  if(!["flog","heavy_flog","torture","whip","continue_punishment"].includes(id)) return 0;
  return Math.min(health,health<=COMA_HP ? 3 : id==="heavy_flog"?10:6);
}
export function injury(state:TrainingState,id:string) {
  const loss=harmFor(id,state.health);
  const health=Math.max(0,state.health-loss);
  return {loss,dead:health===0,state:{...state,health,fainted:state.fainted || health<=COMA_HP}};
}
export function wearingMask(attire:unknown) {
  const slot=(attire as {worn?:{accessory?:{name?:string;state?:string}}})?.worn?.accessory;
  return !!(slot && (slot.state==="worn" || slot.state===undefined) && /面具|蒙面巾|遮面巾|面纱|面罩|覆面/.test(slot.name || ""));
}

export function streetConsequences(input:{
  actor:string; target:string; masked:boolean; round:number; charged:string[]; repute?:ReputeBook;
}) {
  const {actor,target,masked,round}=input;
  const book=normalizeReputeBook(input.repute);
  const charged=[...input.charged];
  const deltas:string[]=[];
  for (const who of masked?[target]:[target,actor]) {
    if(charged.includes(who))continue;
    const old=reputeOf(book,who);
    const standing=Math.max(-100,(old.standing??0)-(who===actor?8:5));
    // 具体缘由只经目击和转述传播，不写入所有角色都能读到的评价词。
    book.chars[who]={...old,name:who,standing,lastRound:round};
    charged.push(who);
    deltas.push(who+"名声 "+(standing-(old.standing??0)));
  }
  return {book,charged,deltas,visibleActor:masked?"蒙面人":actor};
}
export function answerText(raw:string) {
  const match=raw.match(/\{[\s\S]*\}/);
  if(!match)return null;
  try {
    const o=JSON.parse(match[0]);
    if(typeof o.reply!=="string" || !o.reply.trim())return null;
    return {reply:o.reply.trim().slice(0,700),moved:o.moved===true,place:typeof o.place==="string"?o.place.trim():"",
      seen:o.seen===true,knows:o.knows!==false,lied:o.lied===true};
  } catch{return null}
}
