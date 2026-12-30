import {appendEvent} from "./world-memory";
import type {GameItem} from "./types";
import type {GameExtensions} from "./session-extensions";
import {ATTIRE_SLOT_IDS,attireOfSheetGendered,attireSpoil,type AttireSlot} from "./attire";
import {actualItems} from "./wear-memory";
import {bedActor,sexOf} from "./yunxi";
import {CLOUD_SET} from "./pink-layers";

const moves=new Map(Object.entries({
  press:"揉捏",grip:"牵拉",kiss:"亲吻",lick:"舔舐",footjob:"足交",handjob:"手交",titjob:"乳交",oral:"口交",
  vaginal:"前入",behind:"后入",anal:"肛交",fingerRear:"指交",fingerFront:"指交",spank:"拍臀",
}));
type Receipt={id:string;names:string[];op:string};
export type RoomLog={
  revision:number;searches:number;pending:string[];receipts:Receipt[];lost:string[];
};
type Context={
  player:string;name:string;room:string;round:number;ext:GameExtensions;
  sheets:Record<string,Record<string,any>>;items:GameItem[];witness?:string;
};
export type RequestData={
  id?:string;actorId?:string;op:string;revision?:number;slot?:string;item?:string;awake?:boolean;move?:string;choice?:string;
};
const takeSlot=new Set(["outer","armor","top","bottom","intimate","underwear","shoes","hosiery"]);
const usable=(it:GameItem)=>it.quantity>0&&!it.hidden&&!it.equipped&&!it.residentId&&!it.manorTitle&&!it.craft;

export function bedroomCommand(ctx:Context,cmd:RequestData,random=Math.random){
 const {player,name,room,round,witness}=ctx;
 const card=ctx.sheets[name];
 const person=bedActor(name,sexOf(card)!,card);
 if(cmd.actorId!==undefined && cmd.actorId!==person.id)throw Error("人物已变更，请重新入寝");
 const logKey="actor:"+person.id;
 const log:RoomLog=structuredClone(ctx.ext.bedrooms?.[logKey]??{revision:0,searches:0,pending:[],lost:[],receipts:[]});
 const items=ctx.items.map(item=>({...item}));
 const ext={...ctx.ext};
 const sheets={...ctx.sheets};
 const pack=()=>items.filter(it=>it.owner===player||!it.owner||it.owner==="主角").filter(it=>!it.hidden&&it.quantity>0);
 const exposed=()=>items.filter(it=>it.owner===name&&usable(it)&&!Object.values(person.attire).includes(it.name));
 const stock=()=>items.filter(it=>it.owner===room&&it.owner!==player&&it.owner!==name&&usable(it));
 function reply(names:string[]=[]){
   const actor=bedActor(name,sexOf(card)!,sheets[name]);
   return {sheets,items,ext,result:{...actor,items:exposed().map(it=>it.name),revision:log.revision,searches:log.searches,
     lost:log.lost,bag:pack().map(it=>({name:it.name,quantity:it.quantity})),
     house:stock().map(it=>({id:it.name,name:it.name})),names}};
 }
 if(cmd.op==="open")return reply();
 const id=cmd.id;
 if(!id||typeof id!=="string"||id.length>80)throw Error("缺少操作编号");
 const prior=log.receipts.find(x=>x.id===id);
 if(prior){
  if(prior.op!==cmd.op)throw Error("操作编号冲突");
  return reply(prior.names);
 }
 const names:string[]=[];
 function event(line:string,kind:"witness"|"attire"|"deed",knownBy=[player,name]){
  ext.npcEvents=appendEvent(ext.npcEvents,{round,line,kind,who:[player,name],knownBy,
    weight:kind==="attire"?"notable":"minor",action:"bedroom",seed:log.revision});
 }
 function moveItem(item:GameItem){
  if(!item||item.quantity<1||item.residentId||item.manorTitle)throw Error("物品已转移");
  if(item.quantity===1){
   Object.assign(item,{owner:player,equipped:false,hidden:false});
  }else{
   if(item.craft)throw Error("工坊物件数量异常");
   item.quantity--;
   items.push({...item,owner:player,quantity:1,equipped:false});
  }
  names.push(item.name);
 }
 const transfer=["search","house","clothes"].includes(cmd.op);
 if(transfer){
  if(cmd.revision!==log.revision)throw Error("行囊已更新，请重新入寝");
  if(cmd.op==="clothes"){
   const slot=cmd.slot as AttireSlot;
   if(!ATTIRE_SLOT_IDS.includes(slot)||!takeSlot.has(slot)||person.attire[slot]!==cmd.item||!cmd.item||!card.attire?.worn)
    throw Error("实穿衣物已变更");
   const wear=attireOfSheetGendered(card);
   const worn=actualItems(wear,slot).filter(row=>row.name!==CLOUD_SET.hosiery);
   if(!worn.length||[...new Set(worn.map(row=>row.name))].join("、")!==cmd.item)throw Error("衣物已离身");
   for(const row of worn){
    const source=items.find(item=>item.owner===name && item.quantity>0 && (row.itemId.startsWith("wf:")?
      item.craft?.id===row.itemId&&!item.residentId:!item.craft&&item.name===row.name));
    if(source)moveItem(source);
    else if(row.itemId.startsWith("wf:"))throw Error("工坊衣物归属已变更");
    else{
     items.push({...attireSpoil(row.name,player,name,round),name:row.name,owner:player,acquiredRound:round});
     names.push(row.name);
    }
   }
   const ids=new Set(worn.map(x=>x.itemId));
   delete wear.worn[slot];
   delete wear.off[slot];
   if(wear.offIds)delete wear.offIds[slot];
   if(slot==="hosiery")wear.sockLayers=[];
   if(wear.pieces)wear.pieces=wear.pieces.filter(x=>!ids.has(x.itemId));
   if(wear.presets)wear.presets=wear.presets.map(p=>({...p,ids:p.ids.filter(x=>!ids.has(x))})).filter(p=>p.ids.length);
   sheets[name]={...card,attire:wear};
   if(!log.lost.includes(slot))log.lost.push(slot);
   if(worn.some(row=>row.itemId.startsWith("wf:"))&&ext.workshops)ext.workshops={...ext.workshops,revision:ext.workshops.revision+1};
  }else if(cmd.op==="house"){
   const row=stock().find(x=>x.name===cmd.item);
   if(!row)throw Error("屋内物品已被取走");
   moveItem(row);
  }else{
   if(log.searches>=3)throw Error("摸索次数已用完");
   log.searches++;
   const choices=exposed(),dice=random();
   if(choices.length&&dice<.68)moveItem(choices[Math.floor(dice/.68*choices.length)]);
  }
  if(names.length){
    const label=names.join("、");
    event(player+"在"+room+"取走了"+name+"身边的「"+label+"」。","attire",cmd.awake?[player,name]:[player]);
    if(!cmd.awake)log.pending.push(label);
    if(card.revealed?.inventory){
      const inventory=card.revealed.inventory.filter((it:{name:string})=>!names.includes(it.name)||items.some(row=>row.owner===name&&row.name===it.name));
      sheets[name]={...sheets[name],revealed:{...card.revealed,inventory}};
    }
  }
  log.revision++;
 }else if(cmd.op==="wake"){
  if(log.pending.length){
    event(name+"醒来，发现少了「"+log.pending.join("、")+"」。","attire");
    log.pending=[];
  }
 }else if(cmd.op==="move"&&cmd.move&&moves.has(cmd.move)){
  event(player+"与"+name+"在"+room+"一起排演了"+moves.get(cmd.move)+"。","deed");
 }else if(cmd.op==="witness"&&witness&&["stop","continue","exit"].includes(cmd.choice||"")){
  const decision=cmd.choice==="continue"?"放慢了动作":cmd.choice==="exit"?"离开了寝房":"停了下来";
  event(witness+"在身边翻了个身，"+player+"与"+name+decision+"。","witness",[player,name,witness]);
 }else if(cmd.op==="climax"||cmd.op==="release"){
  event(cmd.op==="climax"?name+"在与"+player+"的排演中达到高潮。":player+"在与"+name+"的排演后歇息了片刻。","deed");
 }else throw Error("寝房操作无效");
 log.receipts=[...log.receipts,{id,names,op:cmd.op}].slice(-48);
 ext.bedrooms={...ext.bedrooms,[logKey]:log};
 return reply(names);
}
