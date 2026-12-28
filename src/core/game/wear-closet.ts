import {ATTIRE_SLOT_IDS,WARDROBE_LIBRARY,wearItem,removeSlot,type AttireState,type AttireSlot} from "./attire";
import {STARTER_WARDROBE,normalizeCustomWardrobe} from "./wardrobe";
import {CLOUD_SET,CLOUD_SLOTS} from "./pink-layers";
import {actualItems,pieceId,type WearPiece} from "./wear-memory";
type Sheet=Record<string,unknown>;
export function closetPieces(attire:AttireState,owner:Sheet,player:Sheet,bag:Sheet[]=[]):WearPiece[]{
 const pieces=new Map<string,WearPiece>();
 function add(w:WearPiece){if(!pieces.has(w.itemId))pieces.set(w.itemId,w)}
 for(const w of actualItems(attire))add(w);
 for(const w of attire.pieces??[])add(w);
 for(const slot of ATTIRE_SLOT_IDS){
   const name=attire.off[slot];if(name)add({itemId:attire.offIds?.[slot]||"old:"+slot+":"+name,slot,name});
 }
 const names=new Set(STARTER_WARDROBE);
 for(const sheet of new Set([player,owner])){
   if(Array.isArray(sheet.wardrobeOwned))for(const n of sheet.wardrobeOwned)if(typeof n==="string")names.add(n);
   for(const w of normalizeCustomWardrobe(sheet.customWardrobe))add({name:w.name,slot:w.slot,itemId:"custom:"+w.id});
 }
 const include=(slot:AttireSlot,name:string)=>{
   if(![...pieces.values()].some(x=>x.name===name&&x.slot===slot))add({itemId:"old:"+slot+":"+name,slot,name});
 };
 for(const w of WARDROBE_LIBRARY)if(names.has(w.name))include(w.slot,w.name);
 for(const n of names)if(/面具|蒙面巾|遮面巾|面罩|覆面/.test(n))include("accessory",n);
 if(owner.gender!=="male")for(const slot of CLOUD_SLOTS)include(slot,CLOUD_SET[slot]);
 // 同名堆叠物按稳定的背包编号和件序展开，旧档首件沿用已穿编号。
 const seen=new Map<string,number>();
 for(const row of bag){
   if(row.hidden)continue;
   const name=String(row.name??"").trim();
   const slot=WARDROBE_LIBRARY.find(x=>x.name===name)?.slot??(/面具|蒙面巾|遮面巾|面罩|覆面/.test(name)?"accessory":/袜/.test(name)?"hosiery":/鞋|靴|履/.test(name)?"shoes":undefined);
   if(!slot)continue;
   for(let i=0;i<Math.min(100,Number(row.quantity??1));i++){
     const ordinal=seen.get(name)??0;seen.set(name,ordinal+1);
     if(!ordinal&&[...pieces.values()].some(w=>w.name===name&&w.slot===slot&&!w.itemId.startsWith("bag:")))continue;
     const itemId="bag:"+String(row.instanceId??row.id??name)+":"+(row.instanceId||row.id?i:ordinal);
     add({slot,name,itemId});
   }
 }
 return [...pieces.values()];
}
export function outfit(a:AttireState,catalog:WearPiece[],ids:string[],preset?:string):AttireState{
 if(!Array.isArray(ids)||ids.length>16||new Set(ids).size!==ids.length)throw Error("穿戴清单重复或无效");
 let next=a;
 for(const slot of ATTIRE_SLOT_IDS)next=removeSlot(next,slot);
 delete next.sockLayers;
 const selected:WearPiece[]=[];
 for(const id of ids){
   const w=catalog.find(x=>x.itemId===id);
   if(!w)throw Error("衣物已变更，请重新预览");
   if(next.worn[w.slot]){
     if(w.slot!=="hosiery")throw Error("同一位置只能选一件");
     next.sockLayers=[...next.sockLayers??[],{...w,slot:"hosiery",state:"worn"}];
   }else{
     next=wearItem(next,w.slot,w.name,w.itemId);
     const prev=a.worn[w.slot];
     if(prev&&prev.state!=="off"&&pieceId(prev)===w.itemId)next.worn[w.slot]={...prev,itemId:w.itemId};
   }
   selected.push(w);
 }
 next.pieces=catalog.filter(w=>selected.includes(w)||a.pieces?.some(p=>p.itemId===w.itemId)||actualItems(a).some(p=>p.itemId===w.itemId));
 const name=preset?.trim().slice(0,24);
 if(name)next.presets=[...(a.presets??[]).filter(x=>x.name!==name),{name,ids}].slice(-16);
 return next;
}
export function eligible(person:Sheet,other:boolean,confirmed=false){
 const age=Number.parseInt(String(person.age??""),10);
 const rel=person.relationState as {consent?:boolean}|undefined;
 const st=person.trainingState as {fainted?:boolean}|undefined;
 if(!(age>=18||confirmed&&person.age==null)||st?.fainted||person.consent===false||rel?.consent===false)return false;
 return !other||confirmed||person.consent===true||rel?.consent===true;
}
