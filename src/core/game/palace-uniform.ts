import {attireOfSheetGendered,removeSlot,wearItem,type AttireSlot,type AttireState,type AttireWorn} from "./attire";
import type {GameItem} from "./types";
import {setCraftWorn,syncCraftEquipment} from "./workshop-gear";
import {physicalCatalog} from "./wardrobe-physical";

type Sheet=Record<string,any>;
export type UniformKind="eunuch"|"guard";
export const uniformNames={eunuch:"内侍",guard:"亲卫"} as const;
export const uniformKinds=["eunuch","guard"] as const;
type Part={slot:AttireSlot;name:string};
// 冠和袍带分别占配饰、外袍。内衣和袜子不替换，也不参与验衣。
export const uniforms:Record<UniformKind,Part[]>={
  eunuch:[
    {slot:"accessory",name:"内侍乌纱折角帽"},{slot:"outer",name:"绛色团花束带袍"},
    {slot:"top",name:"内侍月白交领衫"},{slot:"bottom",name:"内侍青绸裤"},{slot:"shoes",name:"内侍皂靴"},
  ],
  guard:[
    {slot:"accessory",name:"亲卫缨盔"},{slot:"outer",name:"玄青束带战袍"},
    {slot:"top",name:"亲卫窄袖衫"},{slot:"bottom",name:"亲卫绀青裤"},{slot:"shoes",name:"亲卫快靴"},
    {slot:"armor",name:"金吾鱼鳞甲"},{slot:"held",name:"金吾雁翎刀"},
  ],
};
const visible=uniforms.guard.map(p=>p.slot);
const prefix="wf:court:";
const pattern=(kind:UniformKind,slot:AttireSlot)=>"court/"+kind+"/"+slot;
export function uniformAttire(kind:UniformKind,gender:string):AttireState{
  const a=attireOfSheetGendered({gender});
  for(const slot of visible)delete a.worn[slot];
  for(const {slot,name} of uniforms[kind])a.worn[slot]={name,slot,state:"worn"};
  return a;
}

// 与双坊共享实物穿戴，尚衣局编号单独分段，不占双坊订单流水号。
export function inspectUniform(kind:UniformKind,me:string,sheet:Sheet,items:readonly GameItem[]){
  const a=attireOfSheetGendered(sheet);
  const counts=new Map<string,number>();
  for(const it of items)if(it?.craft)counts.set(it.craft.id,(counts.get(it.craft.id)||0)+1);
  const parts=uniforms[kind].map(({slot,name})=>{
    const worn=sheet.attire?.worn?.[slot] as AttireWorn|undefined;
    const matches=items.filter(it=>{
      const c=it?.craft;
      return c&&typeof c.id==="string"&&c.id.startsWith(prefix+kind+":"+slot+":")&&
        /^\d+-\d+-\d+(?:-\d+)?$/.test(c.id.slice(c.id.lastIndexOf(":")+1))&&counts.get(c.id)===1&&
        it.owner===me&&it.quantity===1&&!it.damaged&&!it.hidden&&Number.isFinite(c.durability)&&c.durability>0&&
        it.name===name&&c.slot===slot&&c.recipe===pattern(kind,slot)&&(c.maker==="尚艺局"||c.maker==="尚衣局");
    });
    const wearing=!!worn&&worn.state==="worn"&&worn.name===name&&worn.slot===slot&&matches.some(i=>i.craft!.id===worn.itemId&&i.equipped!==false);
    return {slot,name,owned:matches.length>0,wearing,id:(matches.find(i=>i.craft!.id===worn?.itemId)||matches[0])?.craft?.id};
  });
  const extra=visible.filter(slot=>!parts.some(p=>p.slot===slot)&&a.worn[slot]&&a.worn[slot]!.state!=="off").map(slot=>a.worn[slot]!.name);
  const missing=parts.filter(p=>!p.owned);
  return {kind,parts,extra,complete:!missing.length,active:!extra.length&&parts.every(p=>p.wearing)};
}
export function issueUniform(kind:UniformKind,me:string,items:readonly GameItem[],day:number,round:number,revision:number){
  const bag=items.slice();
  for(const {slot,name,owned} of inspectUniform(kind,me,{},items).parts){
    if(owned)continue;
    const code=prefix+kind+":"+slot+":"+day+"-"+round+"-"+revision;
    let id=code;
    for(let i=1;bag.some(it=>it?.craft?.id===id);i++)id=code+"-"+i;
    bag.push({name,owner:me,quantity:1,category:slot==="held"?"weapon":slot==="armor"?"armor":slot==="accessory"?"accessory":"clothing",
      source:"尚衣局 · "+uniformNames[kind]+"制式",acquiredRound:round,equipped:false,
      craft:{slot,id,recipe:pattern(kind,slot),maker:"尚衣局",city:"皇城",day,durability:100,history:["尚衣局验过衣样"],work:1}});
  }
  return bag;
}
export function hasWornUniform(person:Sheet|undefined){
  const raw=person?.courtUniform;
  if(raw!=="eunuch"&&raw!=="guard")return false;
  const kind:UniformKind=raw;
  const attire=attireOfSheetGendered(person);
  return uniforms[kind].some(part=>{
    const worn=attire.worn[part.slot];
    return worn?.state==="worn"&&worn.name===part.name;
  });
}
// 只转走此人实际穿着的件。旧角色卡无编号时首次搜取才给原件补编号。
export function takeWorn(name:string,person:Sheet,me:string,items:GameItem[],day:number,round:number,revision:number){
  const kind:UniformKind=person.courtUniform;
  const next=items.slice(),names:string[]=[];
  let attire=attireOfSheetGendered(person);
  const issued=issueUniform(kind,me,[],day,round,revision);
  for(const part of uniforms[kind]){
    const worn=attire.worn[part.slot];
    if(worn?.state!=="worn"||worn.name!==part.name)continue;
    if(worn.itemId){
      const i=next.findIndex(x=>x.owner===name&&x.craft?.id===worn.itemId&&x.name===part.name&&x.equipped!==false);
      if(i<0)continue;
      next[i]={...next[i],owner:me,equipped:false,from:name,fromRound:round};
    }else{
      const piece=issued.find(x=>x.craft?.slot===part.slot)!;
      const code=piece.craft!.id;let suffix=0;
      while(next.some(x=>x.craft?.id===piece.craft!.id))piece.craft!.id=code+"-"+(++suffix);
      next.push({...piece,from:name,fromRound:round,source:"搜身 · "+name});
    }
    attire=removeSlot(attire,part.slot);names.push(part.name);
  }
  if(!names.length)throw Error("此人身上已无可取的值服。");
  return {sheet:{...person,attire,courtUniform:""},items:next,names};
}
export type UniformMemory=Partial<Record<AttireSlot,AttireWorn>>;
export function uniformMemory(raw:Sheet|undefined){
  const previous:UniformMemory={};
  for(const slot of visible){
    const w=raw?.[slot];
    if(w?.slot===slot&&typeof w.name==="string"&&w.name.length<=24&&["loose","half","worn"].includes(w.state))
      previous[slot]={slot,name:w.name,state:w.state,...(typeof w.itemId==="string"?{itemId:w.itemId}:{})};
  }
  return previous;
}
export function wearUniform(kind:UniformKind,me:string,sheet:Sheet,items:GameItem[]){
  const check=inspectUniform(kind,me,sheet,items);
  if(!check.complete)throw Error("缺少制式原件，请先取得尚衣局全套制式衣物。");
  let attire=attireOfSheetGendered(sheet);
  if(attire.insertables.some(i=>i.where!=="mouth"))throw Error("下装被占用，请先处理后再换衣。");
  const previous=uniformMemory(attire.worn);
  for(const slot of visible)if(!check.parts.some(p=>p.slot===slot))attire=removeSlot(attire,slot);
  const catalog=physicalCatalog(attire,sheet,sheet,items,me,me);
  for(const part of check.parts){
    const item=items.find(i=>i.craft?.id===part.id);
    if(!item||!catalog.some(w=>w.slot===part.slot&&w.itemId===part.id))throw Error("衣物归属已变，请重新核对。");
    attire=setCraftWorn({...sheet,attire},item,true).attire;
  }
  const dressed={...sheet,attire};
  return {sheet:dressed,items:syncCraftEquipment(items,{[me]:dressed},me),previous};
}
export function restoreUniform(me:string,sheet:Sheet,items:GameItem[],previous:UniformMemory){
  let attire=attireOfSheetGendered(sheet);
  const catalog=physicalCatalog(attire,sheet,sheet,items,me,me);
  for(const slot of visible){
    const w=previous[slot];
    if(w?.itemId&&(!catalog.some(p=>p.itemId===w.itemId&&p.name===w.name&&p.slot===slot)||
       w.itemId.startsWith("wf:")&&!items.some(i=>i.owner===me&&i.craft?.id===w.itemId)))throw Error("旧装中的"+w.name+"已不可穿，请到衣橱自行换装。");
    if(!w){attire=removeSlot(attire,slot);continue}
    attire=wearItem(attire,slot,w.name,w.itemId);
    attire.worn[slot]={...w};
    if(attire.offIds)delete attire.offIds[slot];
  }
  const dressed={...sheet,attire};
  return {sheet:dressed,items:syncCraftEquipment(items,{[me]:dressed},me)};
}

